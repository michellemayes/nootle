use super::SAMPLE_RATE as TARGET_RATE;
use super::{
    rms, AudioLevels, AudioMixer, AudioWriter, MicCapture, StreamResampler, SystemAudioCapture,
};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

/// Validate that the microphone device is available and can be accessed.
/// System audio is optional and not validated here.
pub fn validate_audio_devices() -> anyhow::Result<()> {
    let _mic = MicCapture::new()?;
    Ok(())
}

const POLL_MS: u64 = 50;
/// Send a chunk to the transcription pipeline every ~2 seconds.
const SEND_SAMPLES: usize = TARGET_RATE as usize * 2;

/// ~2 s of 16 kHz audio for the transcription pipeline. The mic and system
/// streams ride along with the mix so speakers can be told apart by source.
pub struct AudioChunk {
    /// What gets transcribed (and written to the WAV): mic + system.
    pub mixed: Vec<f32>,
    pub mic: Vec<f32>,
    /// Empty when system audio isn't being captured.
    pub system: Vec<f32>,
}

impl AudioChunk {
    /// Split off the first `n` samples of every stream.
    fn take_front(&mut self, n: usize) -> AudioChunk {
        let take = |v: &mut Vec<f32>| v.drain(..n.min(v.len())).collect();
        AudioChunk {
            mixed: take(&mut self.mixed),
            mic: take(&mut self.mic),
            system: take(&mut self.system),
        }
    }
}

/// How often the WAV headers are brought up to date, bounding what a crash
/// can lose.
const FLUSH_SAMPLES: usize = TARGET_RATE as usize * 5;

/// Runs on a dedicated std::thread. Reads audio from hardware, resamples to
/// 16 kHz, mixes mic + system audio, writes the mix (for playback) and, when
/// system audio is captured, the two sources as a stereo stems file (for the
/// post-meeting pass), and feeds chunks to the transcription pipeline via
/// `audio_tx`.
///
/// NOTE: The caller is responsible for providing an `audio_path` that is not
/// concurrently written to. Currently `RecordingSession` creates the path but
/// does not open the file — only this function writes to it.
pub fn run_audio_capture(
    audio_tx: tokio::sync::mpsc::Sender<AudioChunk>,
    is_active: Arc<AtomicBool>,
    is_paused: Arc<AtomicBool>,
    levels: Arc<AudioLevels>,
    audio_path: std::path::PathBuf,
) -> anyhow::Result<()> {
    // --- Microphone (required) ---
    let mut mic = MicCapture::new()?;
    mic.start()?;

    // --- System audio (optional) ---
    let mut sys_audio: Option<SystemAudioCapture> = match SystemAudioCapture::new() {
        Ok(s) => {
            if let Err(e) = s.start() {
                tracing::warn!("Failed to start system audio: {e}");
                None
            } else {
                Some(s)
            }
        }
        Err(e) => {
            tracing::warn!("System audio not available: {e}");
            None
        }
    };
    let mut mic_resampler = StreamResampler::new(mic.sample_rate, TARGET_RATE);
    let mut sys_resampler = sys_audio
        .as_ref()
        .map(|s| StreamResampler::new(s.sample_rate, TARGET_RATE));

    let mixer = AudioMixer::new();
    let mut writer = AudioWriter::new(&audio_path, TARGET_RATE)?;
    let stems_path = super::writer::stems_path(&audio_path);
    let mut stems = sys_audio
        .as_ref()
        .map(|_| AudioWriter::stereo(&stems_path, TARGET_RATE))
        .transpose()?;

    let mut accumulator = AudioChunk {
        mixed: Vec::with_capacity(SEND_SAMPLES),
        mic: Vec::with_capacity(SEND_SAMPLES),
        system: Vec::new(),
    };

    let result = capture_loop(
        &is_active,
        &is_paused,
        &levels,
        &mut mic,
        &mut mic_resampler,
        &mut sys_audio,
        sys_resampler.as_mut(),
        &mixer,
        &mut writer,
        stems.as_mut(),
        &mut accumulator,
        &audio_tx,
    );

    // Cleanup always runs regardless of how the loop exited
    let _ = mic.stop();
    if let Some(ref sys) = sys_audio {
        let _ = sys.stop();
    }
    writer.finalize()?;
    if let Some(stems) = stems {
        stems.finalize()?;
    }

    tracing::info!("Audio capture loop finished");
    result
}

#[allow(clippy::too_many_arguments)]
fn capture_loop(
    is_active: &AtomicBool,
    is_paused: &AtomicBool,
    levels: &AudioLevels,
    mic: &mut MicCapture,
    mic_resampler: &mut StreamResampler,
    sys_audio: &mut Option<SystemAudioCapture>,
    mut sys_resampler: Option<&mut StreamResampler>,
    mixer: &AudioMixer,
    writer: &mut AudioWriter,
    mut stems: Option<&mut AudioWriter>,
    accumulator: &mut AudioChunk,
    audio_tx: &tokio::sync::mpsc::Sender<AudioChunk>,
) -> anyhow::Result<()> {
    // Speakers are told apart by comparing the two streams over the same
    // moments, so drop whatever the mic captured while system audio was
    // still being set up.
    mic.read_all();
    if let Some(sys) = sys_audio.as_mut() {
        sys.read_all();
    }
    // 16 kHz audio not yet paired with the other stream.
    let (mut mic_pending, mut sys_pending) = (Vec::new(), Vec::new());
    let mut unflushed = 0usize;
    let mut silent_tap = SilentTapWatch::default();

    while is_active.load(Ordering::Acquire) {
        // Drain everything buffered. Each pass takes a little longer than
        // POLL_MS, so reading a fixed POLL_MS of audio would fall further
        // behind every pass, then drop audio once the ring buffers filled.
        let mic_samples = mic.read_all();
        let sys_samples = sys_audio
            .as_mut()
            .map(SystemAudioCapture::read_all)
            .unwrap_or_default();

        // Paused: the reads above keep the device buffers drained, so
        // resuming picks up live audio rather than a backlog.
        if is_paused.load(Ordering::Acquire) {
            levels.set(0.0, sys_audio.as_ref().map(|_| 0.0));
            mic_pending.clear();
            sys_pending.clear();
            std::thread::sleep(std::time::Duration::from_millis(POLL_MS));
            continue;
        }

        levels.set(
            rms(&mic_samples),
            sys_audio.as_ref().map(|_| rms(&sys_samples)),
        );

        // Resample both to 16 kHz
        mic_resampler.process(&mic_samples, &mut mic_pending);
        if let Some(r) = sys_resampler.as_deref_mut() {
            r.process(&sys_samples, &mut sys_pending);
        }

        // Mix (or pass through mic-only), keeping both sources aligned.
        let (mic_16k, sys_16k, mixed) = if sys_audio.is_some() {
            let (mic_16k, sys_16k) = take_aligned(&mut mic_pending, &mut sys_pending);
            let mixed = mixer.mix(&sys_16k, &mic_16k);
            (mic_16k, sys_16k, mixed)
        } else {
            let mic_16k = std::mem::take(&mut mic_pending);
            (mic_16k.clone(), Vec::new(), mic_16k)
        };

        if sys_audio.is_some() && silent_tap.observe(&mic_16k, &sys_16k) {
            tracing::warn!(
                "System audio has been all zeros through {}s of mic speech; \
                 macOS is likely withholding call audio (check System Audio Recording permission)",
                SILENT_TAP_SPEECH_SAMPLES / TARGET_RATE as usize
            );
        }

        if !mixed.is_empty() {
            writer.write_samples(&mixed)?;
            if let Some(stems) = stems.as_deref_mut() {
                stems.write_stereo(&mic_16k, &sys_16k)?;
            }
            unflushed += mixed.len();
            if unflushed >= FLUSH_SAMPLES {
                writer.flush()?;
                if let Some(stems) = stems.as_deref_mut() {
                    stems.flush()?;
                }
                unflushed = 0;
            }
            accumulator.mixed.extend_from_slice(&mixed);
            accumulator.mic.extend_from_slice(&mic_16k);
            accumulator.system.extend_from_slice(&sys_16k);
        }

        // Send consistent-sized chunks to transcription pipeline
        while accumulator.mixed.len() >= SEND_SAMPLES {
            let chunk = accumulator.take_front(SEND_SAMPLES);
            if audio_tx.blocking_send(chunk).is_err() {
                return Ok(()); // receiver dropped
            }
        }

        std::thread::sleep(std::time::Duration::from_millis(POLL_MS));
    }

    // Flush remaining samples
    if !accumulator.mixed.is_empty() {
        let chunk = accumulator.take_front(accumulator.mixed.len());
        let _ = audio_tx.blocking_send(chunk);
    }

    Ok(())
}

/// Mic speech heard while system audio stays exactly zero before a silent tap
/// is reported. Real call audio is never exact digital zero for this long once
/// someone has been talking, but a tap macOS won't feed is.
const SILENT_TAP_SPEECH_SAMPLES: usize = TARGET_RATE as usize * 20;
const SPEECH_RMS: f32 = 0.01;

/// Notices a system audio tap that runs but only ever delivers zeros, which
/// is how macOS answers a tap it hasn't been given permission to hear.
#[derive(Default)]
struct SilentTapWatch {
    speech_samples: usize,
    done: bool,
}

impl SilentTapWatch {
    /// True once, when the tap is judged silent.
    fn observe(&mut self, mic: &[f32], sys: &[f32]) -> bool {
        if self.done {
            return false;
        }
        if sys.iter().any(|&s| s != 0.0) {
            self.done = true;
            return false;
        }
        if rms(mic) > SPEECH_RMS {
            self.speech_samples += mic.len();
        }
        self.done = self.speech_samples >= SILENT_TAP_SPEECH_SAMPLES;
        self.done
    }
}

/// How far one stream may run ahead of the other before the lagging one is
/// taken to have stalled and its gap filled with silence, so neither stream
/// is ever held back for long.
const MAX_SKEW_SAMPLES: usize = TARGET_RATE as usize / 5;

/// Take equal lengths of mic and system audio covering the same moments.
/// Each device delivers in its own burst sizes, so the stream that is ahead
/// keeps its surplus for the next poll instead of the other being padded
/// with silence every poll, which would stretch both out of step.
fn take_aligned(mic: &mut Vec<f32>, sys: &mut Vec<f32>) -> (Vec<f32>, Vec<f32>) {
    let (lo, hi) = (mic.len().min(sys.len()), mic.len().max(sys.len()));
    let n = if hi - lo > MAX_SKEW_SAMPLES { hi } else { lo };
    let take = |v: &mut Vec<f32>| {
        let mut out: Vec<f32> = v.drain(..n.min(v.len())).collect();
        out.resize(n, 0.0);
        out
    };
    (take(mic), take(sys))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silent_tap_is_reported_once_after_enough_speech() {
        let mut watch = SilentTapWatch::default();
        let speech = vec![0.1; TARGET_RATE as usize];
        let zeros = vec![0.0; TARGET_RATE as usize];
        let fired: Vec<bool> = (0..30).map(|_| watch.observe(&speech, &zeros)).collect();
        assert_eq!(fired.iter().filter(|&&f| f).count(), 1);
        assert!(fired[19] && !fired[18]);
    }

    #[test]
    fn silent_tap_ignores_quiet_rooms_and_live_taps() {
        let zeros = vec![0.0; TARGET_RATE as usize];
        let mut quiet = SilentTapWatch::default();
        assert!((0..60).all(|_| !quiet.observe(&zeros, &zeros)));

        let mut live = SilentTapWatch::default();
        let speech = vec![0.1; TARGET_RATE as usize];
        let mut sys = zeros.clone();
        sys[5] = 0.001;
        assert!(!live.observe(&speech, &sys));
        assert!((0..60).all(|_| !live.observe(&speech, &zeros)));
    }

    #[test]
    fn take_aligned_holds_back_the_stream_that_is_ahead() {
        let mut mic = vec![1.0; 800];
        let mut sys = vec![2.0; 640];
        let (m, s) = take_aligned(&mut mic, &mut sys);
        assert_eq!((m.len(), s.len()), (640, 640));
        assert!(s.iter().all(|&x| x == 2.0));
        assert_eq!((mic.len(), sys.len()), (160, 0));
    }

    #[test]
    fn take_aligned_fills_a_stalled_stream_with_silence() {
        let mut mic = vec![1.0; MAX_SKEW_SAMPLES + 500];
        let mut sys = vec![2.0; 100];
        let (m, s) = take_aligned(&mut mic, &mut sys);
        assert_eq!(m.len(), MAX_SKEW_SAMPLES + 500);
        assert_eq!(s.len(), m.len());
        assert_eq!(s[99], 2.0);
        assert_eq!(s[100], 0.0);
        assert!(mic.is_empty() && sys.is_empty());
    }
}
