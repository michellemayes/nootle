/// RMS threshold for mic activity.
const DUCK_THRESHOLD: f32 = 0.01;
/// System audio is reduced to 30% while the mic is active.
const DUCK_RATIO: f32 = 0.3;

/// Mix system audio and mic audio with RMS-based ducking.
/// When mic RMS exceeds threshold, reduce system audio volume.
#[derive(Default)]
pub struct AudioMixer;

impl AudioMixer {
    pub fn new() -> Self {
        Self
    }

    /// Mix system and mic samples. Both buffers should be the same length.
    /// Returns mixed output.
    pub fn mix(&self, system: &[f32], mic: &[f32]) -> Vec<f32> {
        let duck = if rms(mic) > DUCK_THRESHOLD {
            DUCK_RATIO
        } else {
            1.0
        };
        system
            .iter()
            .zip(mic)
            .map(|(&s, &m)| (s * duck + m).clamp(-1.0, 1.0))
            .collect()
    }
}

/// Root-mean-square level of `samples` (0 when empty).
pub fn rms(samples: &[f32]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum: f32 = samples.iter().map(|s| s * s).sum();
    (sum / samples.len() as f32).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mix_with_silence() {
        let mixer = AudioMixer::new();
        let system = vec![0.5; 100];
        let mic = vec![0.0; 100];
        let mixed = mixer.mix(&system, &mic);
        // No ducking when mic is silent
        assert!((mixed[0] - 0.5).abs() < 0.01);
    }

    #[test]
    fn test_mix_with_ducking() {
        let mixer = AudioMixer::new();
        let system = vec![0.5; 100];
        let mic = vec![0.1; 100]; // above threshold
        let mixed = mixer.mix(&system, &mic);
        // System should be ducked to 0.3x
        let expected = 0.5 * 0.3 + 0.1;
        assert!((mixed[0] - expected).abs() < 0.01);
    }

    #[test]
    fn test_clipping_prevention() {
        let mixer = AudioMixer::new();
        let system = vec![0.9; 100];
        let mic = vec![0.9; 100];
        let mixed = mixer.mix(&system, &mic);
        assert!(mixed.iter().all(|&s| (-1.0..=1.0).contains(&s)));
    }
}
