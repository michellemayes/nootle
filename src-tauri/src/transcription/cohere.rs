// Cohere Transcribe 2 and 2 Nano (Cohere Labs, Apache-2.0): 14 languages,
// with the spoken language detected automatically.
//
// Pipeline: audio -> mel frontend (CPU, shared with Bark) -> Conformer encoder
//           -> cross-attention caches -> cached Transformer decoder -> text
//
// The bundle layout and decoding loop follow FORMAT.md in the ONNX exports
// on Hugging Face (melser/cohere-transcribe-2.0-onnx); keep them in step.

use super::bark::{segments, Frontend};
use super::{argmax_with_prob, build_session, TranscriptionSegment, N_FFT, N_MELS, SAMPLE_RATE};
use anyhow::{anyhow, bail, Context};
use ndarray::Array2;
use ort::session::Session;
use ort::value::{DynValue, Tensor};
use serde_json::Value;
use std::path::Path;

/// The window and mel matrix are stored in that order in `frontend.f32`.
const WINDOW_LEN: usize = 400;
const MODE: &str = "clean";
const LANGUAGE: &str = "auto";

pub(super) struct Cohere {
    frontend: Frontend,
    encoder: Session,
    cache_init: Session,
    decoder: Session,
    /// Decoder self-attention caches as (input name, output name).
    self_caches: Vec<(String, String)>,
    /// Cross-attention caches as (cache_init output name, decoder input name).
    cross_caches: Vec<(String, String)>,
    heads: usize,
    head_dim: usize,
    prompt: Vec<i64>,
    eos: usize,
    max_length: usize,
    tokens: Tokens,
}

impl Cohere {
    pub(super) fn load(dir: &Path) -> anyhow::Result<Self> {
        let manifest = read_json(&dir.join("manifest.json"))?;
        let io = read_json(&dir.join("model_io.json"))?;

        let frontend = std::fs::read(dir.join("frontend.f32")).context("Missing frontend.f32")?;
        let mut floats: Vec<f32> = frontend
            .as_chunks::<4>()
            .0
            .iter()
            .map(|&b| f32::from_le_bytes(b))
            .collect();
        let n_freq = N_FFT / 2 + 1;
        if floats.len() != WINDOW_LEN + N_MELS * n_freq {
            bail!("frontend.f32 holds {} values", floats.len());
        }
        let frontend = Frontend::new(Array2::from_shape_vec(
            (N_MELS, n_freq),
            floats.split_off(WINDOW_LEN),
        )?)?;

        let prompt = manifest["prompts"][LANGUAGE][MODE]
            .as_array()
            .ok_or_else(|| anyhow!("manifest.json has no {LANGUAGE}/{MODE} prompt"))?
            .iter()
            .map(|id| id.as_i64().ok_or_else(|| anyhow!("Bad prompt token {id}")))
            .collect::<anyhow::Result<_>>()?;
        let number = |key: &str| {
            manifest[key]
                .as_u64()
                .map(|n| n as usize)
                .ok_or_else(|| anyhow!("manifest.json has no {key}"))
        };

        let names = |graph: &str, side: &str| -> Vec<String> {
            io[graph][side]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|t| t["name"].as_str().map(str::to_string))
                .collect()
        };
        let decoder_inputs = names("decoder", "inputs");
        let decoder_outputs = names("decoder", "outputs");
        let self_caches: Vec<_> = decoder_inputs
            .iter()
            .filter(|n| n.contains("self_attention_cache"))
            .map(|input| {
                let key = strip_io_prefix(input);
                decoder_outputs
                    .iter()
                    .find(|o| strip_io_prefix(o) == key)
                    .map(|o| (input.clone(), o.clone()))
                    .ok_or_else(|| anyhow!("Decoder has no output for {input}"))
            })
            .collect::<anyhow::Result<_>>()?;
        let cross_caches: Vec<_> = names("cache_init", "outputs")
            .into_iter()
            .map(|output| {
                let key = strip_io_prefix(&output).to_string();
                decoder_inputs
                    .iter()
                    .find(|i| strip_io_prefix(i) == key)
                    .map(|i| (output.clone(), i.clone()))
                    .ok_or_else(|| anyhow!("Decoder has no input for {output}"))
            })
            .collect::<anyhow::Result<_>>()?;
        let shape = io["decoder"]["inputs"]
            .as_array()
            .and_then(|inputs| {
                inputs
                    .iter()
                    .find(|t| t["name"] == self_caches[0].0.as_str())
            })
            .map(|t| t["shape"].clone())
            .ok_or_else(|| anyhow!("model_io.json has no self-attention cache shape"))?;
        let dim = |i: usize| {
            let d = &shape[i];
            d.as_u64()
                .or_else(|| d.as_str().and_then(|s| s.parse().ok()))
                .map(|n| n as usize)
                .ok_or_else(|| anyhow!("Self-attention cache dimension {i} is {d}"))
        };

        // Core ML can't load graphs with external weights, so these run on CPU.
        let session =
            |graph: &str| build_session(&dir.join(graph).join("model.onnx"), graph, false);
        let model = Self {
            frontend,
            encoder: session("encoder")?,
            cache_init: session("cache_init")?,
            decoder: session("decoder")?,
            heads: dim(1)?,
            head_dim: dim(3)?,
            self_caches,
            cross_caches,
            prompt,
            eos: number("eos_token_id")?,
            max_length: number("max_length")?,
            tokens: Tokens::load(&dir.join("tokenizer.json"))?,
        };
        tracing::info!(
            source = manifest["source"]["repository"].as_str().unwrap_or("?"),
            "Transcription engine loaded: Cohere Transcribe 2"
        );
        Ok(model)
    }

    /// Transcribe a chunk of audio (16kHz mono f32 samples).
    pub(super) fn transcribe(
        &mut self,
        audio: &[f32],
        offset_ms: u64,
    ) -> anyhow::Result<Vec<TranscriptionSegment>> {
        let mut out = Vec::new();
        let mut start = 0;
        for piece in segments(audio) {
            let (ids, probs) = self.decode(piece)?;
            let at = offset_ms + samples_to_ms(start);
            out.extend(timed_sentences(
                &self.tokens.text(&ids),
                mean(&probs),
                at,
                at + samples_to_ms(piece.len()),
            ));
            start += piece.len();
        }
        Ok(out)
    }

    /// Greedy decoding of one piece: the tokens chosen and their probabilities.
    fn decode(&mut self, audio: &[f32]) -> anyhow::Result<(Vec<usize>, Vec<f32>)> {
        let (feats, valid) = self.frontend.features(audio);
        let frames = feats.nrows();
        let mask: Vec<bool> = (0..frames).map(|i| i < valid).collect();
        let features =
            Tensor::from_array(([1, frames, N_MELS], feats.into_raw_vec_and_offset().0))?;
        let mask = Tensor::from_array(([1, frames], mask))?;

        let mut encoded = self.encoder.run(ort::inputs![
            "input_features" => features,
            "input.attention_mask" => mask,
        ])?;
        let hidden = encoded
            .remove("last_hidden_state")
            .ok_or_else(|| anyhow!("Encoder returned no hidden state"))?;
        let enc_mask = encoded
            .remove("output.attention_mask")
            .ok_or_else(|| anyhow!("Encoder returned no attention mask"))?;
        drop(encoded);

        let mut init = self.cache_init.run(ort::inputs![
            "encoder_outputs.last_hidden_state" => &hidden,
            "encoder_outputs.attention_mask" => &enc_mask,
        ])?;
        let cross: Vec<DynValue> = self
            .cross_caches
            .iter()
            .map(|(out, _)| {
                init.remove(out)
                    .ok_or_else(|| anyhow!("cache_init returned no {out}"))
            })
            .collect::<anyhow::Result<_>>()?;
        drop(init);
        drop(hidden);

        // Empty self-attention caches: ort only builds zero-length tensors
        // through an allocator.
        let allocator = ort::memory::Allocator::default();
        let mut caches: Vec<DynValue> = self
            .self_caches
            .iter()
            .map(|_| {
                Tensor::<f32>::new(&allocator, [1, self.heads, 0, self.head_dim])
                    .map(Tensor::into_dyn)
            })
            .collect::<Result<_, _>>()?;

        let mut ids = Vec::new();
        let mut probs = Vec::new();
        let mut next = self.prompt[0];
        for step in 0..self.max_length {
            let token = Tensor::from_array(([1usize, 1], vec![next]))?;
            let mut inputs: Vec<(&str, ort::session::SessionInputValue)> = vec![
                ("decoder_input_ids", token.into()),
                ("encoder_outputs.attention_mask", (&enc_mask).into()),
            ];
            for ((name, _), cache) in self.self_caches.iter().zip(caches.drain(..)) {
                inputs.push((name, cache.into()));
            }
            for ((_, name), cache) in self.cross_caches.iter().zip(&cross) {
                inputs.push((name, cache.into()));
            }
            let mut outputs = self.decoder.run(inputs)?;
            for (_, name) in &self.self_caches {
                caches.push(
                    outputs
                        .remove(name)
                        .ok_or_else(|| anyhow!("Decoder returned no {name}"))?,
                );
            }

            if let Some(&forced) = self.prompt.get(step + 1) {
                next = forced;
                continue;
            }
            let (_, logits) = outputs["logits"]
                .try_extract_tensor::<f32>()
                .context("Failed to extract decoder logits")?;
            let (best, prob) = argmax_with_prob(logits).ok_or_else(|| anyhow!("Empty logits"))?;
            if best == self.eos {
                break;
            }
            ids.push(best);
            probs.push(prob);
            next = best as i64;
        }
        Ok((ids, probs))
    }
}

/// Cache names differ only by an `input.`/`output.` prefix between graphs.
fn strip_io_prefix(name: &str) -> &str {
    name.strip_prefix("input.")
        .or_else(|| name.strip_prefix("output."))
        .unwrap_or(name)
}

fn read_json(path: &Path) -> anyhow::Result<Value> {
    let text =
        std::fs::read_to_string(path).with_context(|| format!("Missing {}", path.display()))?;
    serde_json::from_str(&text).with_context(|| format!("Bad JSON in {}", path.display()))
}

fn samples_to_ms(samples: usize) -> u64 {
    (samples as u64 * 1000) / SAMPLE_RATE as u64
}

fn mean(values: &[f32]) -> f32 {
    values.iter().sum::<f32>() / values.len().max(1) as f32
}

/// The model gives no timings, so each sentence is timed by its share of the
/// characters in the piece.
fn timed_sentences(
    text: &str,
    confidence: f32,
    start_ms: u64,
    end_ms: u64,
) -> Vec<TranscriptionSegment> {
    let mut sentences: Vec<String> = Vec::new();
    let mut current = String::new();
    for c in text.chars() {
        if c.is_whitespace() && current.ends_with(['.', '?', '!']) {
            sentences.push(std::mem::take(&mut current));
            continue;
        }
        current.push(c);
        if matches!(c, '。' | '？' | '！') {
            sentences.push(std::mem::take(&mut current));
        }
    }
    sentences.push(current);
    sentences.retain(|s| !s.trim().is_empty());

    let total = sentences
        .iter()
        .map(|s| s.chars().count())
        .sum::<usize>()
        .max(1) as u64;
    let span = end_ms.saturating_sub(start_ms);
    let mut chars = 0;
    sentences
        .into_iter()
        .map(|s| {
            let from = start_ms + span * chars / total;
            chars += s.chars().count() as u64;
            TranscriptionSegment {
                text: s.trim().to_string(),
                start_ms: from,
                end_ms: start_ms + span * chars / total,
                confidence,
            }
        })
        .collect()
}

/// Decoding for the SentencePiece-style BPE in `tokenizer.json`: `▁` marks
/// a space and `<0xNN>` pieces are raw UTF-8 bytes.
struct Tokens {
    pieces: Vec<String>,
    special: Vec<bool>,
}

impl Tokens {
    fn load(path: &Path) -> anyhow::Result<Self> {
        let json = read_json(path)?;
        let vocab = json["model"]["vocab"]
            .as_object()
            .ok_or_else(|| anyhow!("tokenizer.json has no vocab"))?;
        let mut pieces = vec![String::new(); vocab.len()];
        let mut special = vec![false; vocab.len()];
        for (piece, id) in vocab {
            let id = id
                .as_u64()
                .ok_or_else(|| anyhow!("Bad token id for {piece}"))? as usize;
            if id >= pieces.len() {
                pieces.resize(id + 1, String::new());
                special.resize(id + 1, false);
            }
            pieces[id] = piece.clone();
        }
        for added in json["added_tokens"].as_array().into_iter().flatten() {
            if let (Some(id), true) = (added["id"].as_u64(), added["special"] == true) {
                if let Some(s) = special.get_mut(id as usize) {
                    *s = true;
                }
            }
        }
        Ok(Self { pieces, special })
    }

    fn text(&self, ids: &[usize]) -> String {
        let mut bytes = Vec::new();
        for &id in ids {
            if self.special.get(id).copied().unwrap_or(true) {
                continue;
            }
            let piece = &self.pieces[id];
            match byte_piece(piece) {
                Some(b) => bytes.push(b),
                None => bytes.extend(piece.replace('\u{2581}', " ").bytes()),
            }
        }
        let text = String::from_utf8_lossy(&bytes);
        text.strip_prefix(' ')
            .unwrap_or(&text)
            .trim_end()
            .to_string()
    }
}

fn byte_piece(piece: &str) -> Option<u8> {
    let hex = piece.strip_prefix("<0x")?.strip_suffix('>')?;
    u8::from_str_radix(hex, 16).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tokens(pieces: &[&str]) -> Tokens {
        Tokens {
            pieces: pieces.iter().map(|p| p.to_string()).collect(),
            special: pieces.iter().map(|p| p.starts_with("<|")).collect(),
        }
    }

    #[test]
    fn decodes_spaces_bytes_and_skips_specials() {
        let t = tokens(&[
            "<|endoftext|>",
            "\u{2581}Hello",
            ",",
            "\u{2581}w",
            "orld",
            "<0xE4>",
            "<0xBD>",
            "<0xA0>",
        ]);
        assert_eq!(t.text(&[0, 1, 2, 3, 4]), "Hello, world");
        assert_eq!(t.text(&[5, 6, 7]), "你");
    }

    #[test]
    fn splits_sentences_and_shares_out_the_time() {
        let s = timed_sentences("One two. Three four five six!", 0.9, 1000, 4000);
        let texts: Vec<_> = s.iter().map(|s| s.text.as_str()).collect();
        assert_eq!(texts, ["One two.", "Three four five six!"]);
        assert_eq!(s[0].start_ms, 1000);
        assert_eq!(s[1].end_ms, 4000);
        assert!(s[0].end_ms < s[1].end_ms && s[0].end_ms == s[1].start_ms);
    }

    #[test]
    fn splits_cjk_sentences() {
        let s = timed_sentences("你好。再见！", 1.0, 0, 600);
        assert_eq!(s.len(), 2);
        assert_eq!(s[1].text, "再见！");
    }

    #[test]
    fn empty_text_has_no_sentences() {
        assert!(timed_sentences("  ", 1.0, 0, 100).is_empty());
    }

    #[test]
    fn cache_names_match_across_graphs() {
        assert_eq!(
            strip_io_prefix("input.cache.self_attention_cache.layers.0.keys"),
            strip_io_prefix("output.cache.self_attention_cache.layers.0.keys")
        );
        assert_eq!(
            strip_io_prefix("cache.cross_attention_cache.layers.1.values"),
            strip_io_prefix("input.cache.cross_attention_cache.layers.1.values")
        );
    }

    /// End to end on a real download:
    /// `COHERE_DIR=<folder> COHERE_WAV=<16 kHz mono wav> cargo test cohere_on_disk -- --ignored`
    #[test]
    #[ignore]
    fn cohere_on_disk() {
        let dir = std::env::var("COHERE_DIR").unwrap();
        let wav = std::fs::read(std::env::var("COHERE_WAV").unwrap()).unwrap();
        let audio: Vec<f32> = wav[44..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&b| i16::from_le_bytes(b) as f32 / 32768.0)
            .collect();
        let mut model = Cohere::load(Path::new(&dir)).unwrap();
        let t = std::time::Instant::now();
        let segments = model.transcribe(&audio, 0).unwrap();
        eprintln!("{:?} in {:?}", segments, t.elapsed());
        assert!(!segments.is_empty());
    }
}
