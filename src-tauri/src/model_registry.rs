use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum ModelCategory {
    Transcription,
    Diarization,
    Embedding,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelFile {
    /// Name the file is saved as locally (e.g. "encoder.onnx")
    pub local_name: &'static str,
    /// HuggingFace download URL
    pub url: &'static str,
    /// Expected file size in bytes (used for progress calculation)
    pub size_bytes: u64,
    /// SHA-256 hex digest the download must match.
    pub sha256: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelVariant {
    pub id: &'static str,
    /// Short name, e.g. for which variant is in use.
    pub name: &'static str,
    pub label: &'static str,
    pub files: &'static [ModelFile],
    pub total_size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModelDefinition {
    pub id: &'static str,
    pub name: &'static str,
    pub description: &'static str,
    pub category: ModelCategory,
    /// Subdirectory name under ~/Library/Application Support/Nootle/models/
    pub dir_name: &'static str,
    pub variants: &'static [ModelVariant],
}

// ── Parakeet TDT 0.6B v3 (Transcription) ──────────────────────────────
// SHA-256 hashes sourced from HuggingFace LFS oid metadata.

const SILERO_VAD: ModelFile = ModelFile {
    local_name: crate::vad::MODEL_FILE,
    url: "https://huggingface.co/onnx-community/silero-vad/resolve/main/onnx/model.onnx",
    size_bytes: 2_243_022,
    sha256: "a4a068cd6cf1ea8355b84327595838ca748ec29a25bc91fc82e6c299ccdc5808",
};

const PARAKEET_INT8_FILES: &[ModelFile] = &[
    ModelFile {
        local_name: "encoder.onnx",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/encoder-model.int8.onnx",
        size_bytes: 652_000_000,
        sha256: "6139d2fa7e1b086097b277c7149725edbab89cc7c7ae64b23c741be4055aff09",
    },
    ModelFile {
        local_name: "decoder.onnx",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/decoder_joint-model.int8.onnx",
        size_bytes: 18_200_000,
        sha256: "eea7483ee3d1a30375daedc8ed83e3960c91b098812127a0d99d1c8977667a70",
    },
    ModelFile {
        local_name: "vocab.txt",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/vocab.txt",
        size_bytes: 94_000,
        sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
    },
    ModelFile {
        local_name: "nemo128.onnx",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/nemo128.onnx",
        size_bytes: 140_000,
        sha256: "a9fde1486ebfcc08f328d75ad4610c67835fea58c73ba57e3209a6f6cf019e9f",
    },
    // Silero VAD (MIT): splits audio at pauses so whole sentences are
    // transcribed together. Part of transcription, not a separate download.
    SILERO_VAD,
];

const PARAKEET_FULL_FILES: &[ModelFile] = &[
    ModelFile {
        local_name: "encoder.onnx",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/encoder-model.onnx",
        size_bytes: 41_800_000,
        sha256: "98a74b21b4cc0017c1e7030319a4a96f4a9506e50f0708f3a516d02a77c96bb1",
    },
    ModelFile {
        // Must keep the upstream name: encoder.onnx references its external
        // weights by this filename, and the encoder fails to load otherwise.
        local_name: "encoder-model.onnx.data",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/encoder-model.onnx.data",
        size_bytes: 2_440_000_000,
        sha256: "9a22d372c51455c34f13405da2520baefb7125bd16981397561423ed32d24f36",
    },
    ModelFile {
        local_name: "decoder.onnx",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/decoder_joint-model.onnx",
        size_bytes: 72_500_000,
        sha256: "e978ddf6688527182c10fde2eb4b83068421648985ef23f7a86be732be8706c1",
    },
    ModelFile {
        local_name: "vocab.txt",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/vocab.txt",
        size_bytes: 94_000,
        sha256: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d",
    },
    ModelFile {
        local_name: "nemo128.onnx",
        url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/nemo128.onnx",
        size_bytes: 140_000,
        sha256: "a9fde1486ebfcc08f328d75ad4610c67835fea58c73ba57e3209a6f6cf019e9f",
    },
    // Silero VAD (MIT): splits audio at pauses so whole sentences are
    // transcribed together. Part of transcription, not a separate download.
    SILERO_VAD,
];

// ── Underdog Bark 3.0 Plus (Transcription) ────────────────────────────
// Conway Research's post-trained, compressed Parakeet TDT 0.6B v3
// (CC-BY-4.0), as its Core ML package for the Neural Engine. English only.
// The paths under bark/ are what transcription/bark.rs loads.

pub(crate) const BARK_FILES: &[ModelFile] = &[
    ModelFile {
        local_name: "bark/BarkEncoder.mlpackage/Manifest.json",
        url: "https://huggingface.co/ConwayResearch/Underdog-Bark-3.0-Plus/resolve/main/coreml/ane/BarkEncoder.mlpackage/Manifest.json",
        size_bytes: 617,
        sha256: "ab559f86066abca46cd92a80941b6140770247b12bcc594955416981706d76a1",
    },
    ModelFile {
        local_name: "bark/BarkEncoder.mlpackage/Data/com.apple.CoreML/model.mlmodel",
        url: "https://huggingface.co/ConwayResearch/Underdog-Bark-3.0-Plus/resolve/main/coreml/ane/BarkEncoder.mlpackage/Data/com.apple.CoreML/model.mlmodel",
        size_bytes: 1_784_701,
        sha256: "bfc5b4e6fde8cd06722ae37bee6bea044f9c4e3bbb25c9945a48edc3e5df0ec1",
    },
    ModelFile {
        local_name: "bark/BarkEncoder.mlpackage/Data/com.apple.CoreML/weights/weight.bin",
        url: "https://huggingface.co/ConwayResearch/Underdog-Bark-3.0-Plus/resolve/main/coreml/ane/BarkEncoder.mlpackage/Data/com.apple.CoreML/weights/weight.bin",
        size_bytes: 192_940_480,
        sha256: "6b2c1c9ca7fdd8d18abee2452b54a978dcb1c31d0460bded396d9e61e3e9a59f",
    },
    ModelFile {
        local_name: "bark/decoder.npz",
        url: "https://huggingface.co/ConwayResearch/Underdog-Bark-3.0-Plus/resolve/main/coreml/ane/decoder.npz",
        size_bytes: 11_168_286,
        sha256: "1ce79071f54c3dcec9aa9bb1d488486766f1fdbb3fd988b776da3f4da8024665",
    },
    ModelFile {
        local_name: "bark/vocab.json",
        url: "https://huggingface.co/ConwayResearch/Underdog-Bark-3.0-Plus/resolve/main/coreml/ane/vocab.json",
        size_bytes: 115_878,
        sha256: "eee86951e9f74921342fdc60ba26711eb70f7188e8784d98d2aecfc525b72270",
    },
    SILERO_VAD,
];

// ── Cohere Transcribe 2 and 2 Nano (Transcription) ────────────────────
// Cohere Labs' speech models (Apache-2.0), 14 languages, as ONNX exports with
// 8-bit (2B) and 4-bit (Nano) weights. transcription/cohere.rs loads them.

pub(crate) const COHERE_NANO_FILES: &[ModelFile] = &[
    ModelFile {
        local_name: "cohere-nano/encoder/model.onnx",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/encoder/model.onnx",
        size_bytes: 525_638,
        sha256: "843be8dcae072d316b6f6bbe3fe2f11ecf5c61db4d467d23479d3a155478d364",
    },
    ModelFile {
        local_name: "cohere-nano/encoder/model.onnx.data",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/encoder/model.onnx.data",
        size_bytes: 369_399_808,
        sha256: "8447360f0ff3d0996b83f4864ff0e4a01649c5e06225a7fa4a8b222d72f22870",
    },
    ModelFile {
        local_name: "cohere-nano/cache_init/model.onnx",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/cache_init/model.onnx",
        size_bytes: 13_286,
        sha256: "32736cb129c7929aa5b2e37ae864981eff86832c7e66c1f39ed1c873d48e0f15",
    },
    ModelFile {
        local_name: "cohere-nano/cache_init/model.onnx.data",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/cache_init/model.onnx.data",
        size_bytes: 5_734_400,
        sha256: "d9b3bc0ec71c2166733d0c6bf0bd11cdbf305ea2d50c0f1c997e2ae6b8d1a438",
    },
    ModelFile {
        local_name: "cohere-nano/decoder/model.onnx",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/decoder/model.onnx",
        size_bytes: 81_613,
        sha256: "217598cecc5bd27cfea934d73c6985d8e603d95500629db2e4116bbcd30f8ca4",
    },
    ModelFile {
        local_name: "cohere-nano/decoder/model.onnx.data",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/decoder/model.onnx.data",
        size_bytes: 103_862_272,
        sha256: "d920308c540eda9bbd5b704ceb0abfc4bc89c8621c86903418baf24c3a786369",
    },
    ModelFile {
        local_name: "cohere-nano/frontend.f32",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/frontend.f32",
        size_bytes: 133_184,
        sha256: "9146ac7cbdcc9daa9d28e4ef7ee9959b44a6990a30e8af2698ead4ab49176f9f",
    },
    ModelFile {
        local_name: "cohere-nano/tokenizer.json",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/tokenizer.json",
        size_bytes: 1_816_684,
        sha256: "e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5",
    },
    ModelFile {
        local_name: "cohere-nano/manifest.json",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/manifest.json",
        size_bytes: 19_392,
        sha256: "fe3f063d2258a27134566fab12b2c003671ca0dec66fd292781956a0c2a1b14e",
    },
    ModelFile {
        local_name: "cohere-nano/model_io.json",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-nano-onnx/resolve/main/model_io.json",
        size_bytes: 8_117,
        sha256: "9394aca18a4cc520fc36f7feb8c3a27c352b9f7c7851c529d1eab0626b8486a4",
    },
    SILERO_VAD,
];

pub(crate) const COHERE_FILES: &[ModelFile] = &[
    ModelFile {
        local_name: "cohere/encoder/model.onnx",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/encoder/model.onnx",
        size_bytes: 1_065_270,
        sha256: "a57550f7e7a0477ea0f6997fb02ec14b28cdfa7a8c5bb377db4587060807f5c5",
    },
    ModelFile {
        local_name: "cohere/encoder/model.onnx.data",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/encoder/model.onnx.data",
        size_bytes: 2_904_467_456,
        sha256: "2fa15e327440a8a666400bac555c781dfb2efebc726bcb829f4ce5015a67da00",
    },
    ModelFile {
        local_name: "cohere/cache_init/model.onnx",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/cache_init/model.onnx",
        size_bytes: 24_600,
        sha256: "e22061ce13340265b49dc4e97152aa1cb32ee3e0e4af92b3c7b41795f769cd0b",
    },
    ModelFile {
        local_name: "cohere/cache_init/model.onnx.data",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/cache_init/model.onnx.data",
        size_bytes: 20_348_928,
        sha256: "f08190a766a5448017f3ee40e89ef5b19d229a97bd73180fba00d954d574572c",
    },
    ModelFile {
        local_name: "cohere/decoder/model.onnx",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/decoder/model.onnx",
        size_bytes: 140_118,
        sha256: "382ea80d1cca7bbea1a14d61cceb22fe46fa5d15ceb86c481cac7b24964d7112",
    },
    ModelFile {
        local_name: "cohere/decoder/model.onnx.data",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/decoder/model.onnx.data",
        size_bytes: 536_973_312,
        sha256: "d1a03d71a842e4bbc0ca5cf168f7b78107853c99c6478adc2b99bd775022425d",
    },
    ModelFile {
        local_name: "cohere/frontend.f32",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/frontend.f32",
        size_bytes: 133_184,
        sha256: "9146ac7cbdcc9daa9d28e4ef7ee9959b44a6990a30e8af2698ead4ab49176f9f",
    },
    ModelFile {
        local_name: "cohere/tokenizer.json",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/tokenizer.json",
        size_bytes: 1_816_684,
        sha256: "e1d0e811976d86979b8d4320d26b52c626b45588b1d9bb39846613bdb054fee5",
    },
    ModelFile {
        local_name: "cohere/manifest.json",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/manifest.json",
        size_bytes: 19_312,
        sha256: "22be544ba9790a8795d54dcccd0f3b306b324ccf57e0ffbc5af2e2b85b63c3f1",
    },
    ModelFile {
        local_name: "cohere/model_io.json",
        url: "https://huggingface.co/melser/cohere-transcribe-2.0-onnx/resolve/main/model_io.json",
        size_bytes: 14_437,
        sha256: "458a7196964851996a0ad0966f57b2ad281c44857f9dad8d20378f6aef2ce546",
    },
    SILERO_VAD,
];

const TRANSCRIPTION_VARIANTS: &[ModelVariant] = &[
    ModelVariant {
        id: "int8",
        name: "Parakeet, quantized",
        label: "Parakeet, quantized (≈670 MB) — faster download, slightly less accurate",
        files: PARAKEET_INT8_FILES,
        total_size_bytes: 672_677_022,
    },
    ModelVariant {
        id: "full",
        name: "Parakeet, full precision",
        label: "Parakeet, full precision (≈2.5 GB) — large download",
        files: PARAKEET_FULL_FILES,
        total_size_bytes: 2_556_777_022,
    },
    ModelVariant {
        id: crate::transcription::BARK_VARIANT,
        name: "Underdog Bark 3.0 Plus",
        label: "Underdog Bark 3.0 Plus (≈210 MB) — smallest, English only, macOS 15+",
        files: BARK_FILES,
        total_size_bytes: 208_252_984,
    },
    ModelVariant {
        id: crate::transcription::COHERE_NANO_VARIANT,
        name: "Cohere Transcribe 2 Nano",
        label: "Cohere Transcribe 2 Nano (≈480 MB) — 14 languages, fast",
        files: COHERE_NANO_FILES,
        total_size_bytes: 483_837_416,
    },
    ModelVariant {
        id: crate::transcription::COHERE_VARIANT,
        name: "Cohere Transcribe 2",
        label: "Cohere Transcribe 2 (≈3.5 GB) — 14 languages, most accurate",
        files: COHERE_FILES,
        total_size_bytes: 3_467_246_323,
    },
];

// ── Diarization (Segmentation + Embedding) ─────────────────────────────

const DIARIZATION_FILES: &[ModelFile] = &[
    ModelFile {
        local_name: "segmentation.onnx",
        url: "https://huggingface.co/onnx-community/pyannote-segmentation-3.0/resolve/main/onnx/model.onnx",
        size_bytes: 6_000_000,
        sha256: "057ee564753071c0b09b5b611648b50ac188d50846bff5f01e9f7bbf1591ea25",
    },
    ModelFile {
        local_name: "embedding.onnx",
        url: "https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM/resolve/main/voxceleb_resnet34_LM.onnx",
        size_bytes: 26_500_000,
        sha256: "7bb2f06e9df17cdf1ef14ee8a15ab08ed28e8d0ef5054ee135741560df2ec068",
    },
];

const DIARIZATION_VARIANTS: &[ModelVariant] = &[ModelVariant {
    id: "default",
    name: "Speaker identification",
    label: "Speaker Identification (≈32 MB)",
    files: DIARIZATION_FILES,
    total_size_bytes: 32_500_000,
}];

// ── Embedding (all-MiniLM-L6-v2) ───────────────────────────────────

const EMBEDDING_FILES: &[ModelFile] = &[
    ModelFile {
        local_name: "model.onnx",
        url: "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/main/onnx/model.onnx",
        size_bytes: 86_000_000,
        sha256: "6fd5d72fe4589f189f8ebc006442dbb529bb7ce38f8082112682524616046452",
    },
    ModelFile {
        local_name: "vocab.txt",
        url: "https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/resolve/main/vocab.txt",
        size_bytes: 232_000,
        sha256: "07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3",
    },
];

const EMBEDDING_VARIANTS: &[ModelVariant] = &[ModelVariant {
    id: "default",
    name: "Sentence embeddings",
    label: "Sentence Embeddings (≈86 MB)",
    files: EMBEDDING_FILES,
    total_size_bytes: 86_232_000,
}];

// ── Full Registry ──────────────────────────────────────────────────────

pub const MODEL_REGISTRY: &[ModelDefinition] = &[
    ModelDefinition {
        // The id and folder keep Parakeet's name so existing installs keep working.
        id: "parakeet-tdt-0.6b-v3",
        name: "Transcription",
        description: "Speech-to-text: NVIDIA Parakeet TDT 0.6B v3, Conway Research's smaller Underdog Bark (CC-BY-4.0), or Cohere Transcribe 2 (Apache-2.0)",
        category: ModelCategory::Transcription,
        dir_name: "parakeet-tdt-0.6b-v3",
        variants: TRANSCRIPTION_VARIANTS,
    },
    ModelDefinition {
        id: "diarization",
        name: "Speaker Diarization",
        description: "Identifies who is speaking (pyannote segmentation + WeSpeaker LM embedding)",
        category: ModelCategory::Diarization,
        dir_name: "diarization",
        variants: DIARIZATION_VARIANTS,
    },
    ModelDefinition {
        id: "embedding-minilm",
        name: "Sentence Embeddings",
        description: "all-MiniLM-L6-v2 for semantic search across transcripts",
        category: ModelCategory::Embedding,
        dir_name: "embedding-minilm",
        variants: EMBEDDING_VARIANTS,
    },
];

/// Look up a model definition by ID.
pub fn get_model(id: &str) -> Option<&'static ModelDefinition> {
    MODEL_REGISTRY.iter().find(|m| m.id == id)
}

/// Look up a specific variant within a model.
pub fn get_variant(
    model_id: &str,
    variant_id: &str,
) -> Option<(&'static ModelDefinition, &'static ModelVariant)> {
    let model = get_model(model_id)?;
    let variant = model.variants.iter().find(|v| v.id == variant_id)?;
    Some((model, variant))
}

/// The folder every model's folder is in.
pub fn models_root() -> std::path::PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("Nootle")
        .join("models")
}

/// Get the local directory path for a model.
pub fn model_dir(model: &ModelDefinition) -> std::path::PathBuf {
    models_root().join(model.dir_name)
}

/// Check if all files for a variant are present in a given directory.
fn is_variant_in_dir(dir: &std::path::Path, variant: &ModelVariant) -> bool {
    variant
        .files
        .iter()
        .filter(|f| !OPTIONAL_FILES.contains(&f.local_name))
        .all(|f| dir.join(f.local_name).exists())
}

/// Files a variant runs without: some installs predate them, and the speech
/// detector is fetched for those at launch.
const OPTIONAL_FILES: &[&str] = &[crate::vad::MODEL_FILE, "nemo128.onnx"];

/// Files earlier releases saved under a different name, as (old, new).
const LEGACY_RENAMES: &[(&str, &str)] = &[("encoder.onnx.data", "encoder-model.onnx.data")];

/// Rename files downloaded by earlier releases so existing installs keep
/// working without re-downloading. Best-effort; run once at startup.
pub fn migrate_legacy_files() {
    for model in MODEL_REGISTRY {
        migrate_legacy_files_in(&model_dir(model));
    }
}

fn migrate_legacy_files_in(dir: &std::path::Path) {
    for (old, new) in LEGACY_RENAMES {
        let (old, new) = (dir.join(old), dir.join(new));
        if old.exists() && !new.exists() {
            if let Err(e) = std::fs::rename(&old, &new) {
                tracing::warn!(
                    "Failed to rename {} -> {}: {e}",
                    old.display(),
                    new.display()
                );
            }
        }
    }
}

/// The variant in use, if any.
pub fn downloaded_variant(model: &ModelDefinition) -> Option<&'static ModelVariant> {
    let dir = model_dir(model);
    in_use(&dir, &installed_variants_in(&dir, model))
}

/// The file in a model's folder naming the variant picked to run.
pub const CHOSEN_FILE: &str = "chosen-variant";

/// The variant picked to run in `dir`, if one was.
pub fn chosen_variant(dir: &std::path::Path) -> Option<String> {
    let id = std::fs::read_to_string(dir.join(CHOSEN_FILE)).ok()?;
    Some(id.trim().to_string()).filter(|id| !id.is_empty())
}

/// Picks which downloaded variant runs.
pub fn choose_variant(model: &ModelDefinition, variant: &ModelVariant) -> Result<(), String> {
    let dir = model_dir(model);
    if !installed_variants_in(&dir, model)
        .iter()
        .any(|v| v.id == variant.id)
    {
        return Err(format!("{} isn't downloaded", variant.name));
    }
    std::fs::write(dir.join(CHOSEN_FILE), variant.id).map_err(|e| e.to_string())
}

/// Of the variants on disk, the one transcription loads: the chosen one,
/// otherwise Bark, otherwise the first (installs from before choosing).
pub fn in_use(
    dir: &std::path::Path,
    installed: &[&'static ModelVariant],
) -> Option<&'static ModelVariant> {
    let chosen = chosen_variant(dir);
    installed
        .iter()
        .find(|v| chosen.as_deref() == Some(v.id))
        .or_else(|| {
            installed
                .iter()
                .find(|v| v.id == crate::transcription::BARK_VARIANT)
        })
        .or(installed.first())
        .copied()
}

/// Every variant on disk.
pub fn installed_variants(model: &ModelDefinition) -> Vec<&'static ModelVariant> {
    installed_variants_in(&model_dir(model), model)
}

/// Variants can share file names (Parakeet's quantized files are a subset of
/// its full-precision ones), so a variant whose files are all part of a more
/// complete one on disk is that one.
pub(crate) fn installed_variants_in(
    dir: &std::path::Path,
    model: &ModelDefinition,
) -> Vec<&'static ModelVariant> {
    let present: Vec<_> = model
        .variants
        .iter()
        .filter(|v| is_variant_in_dir(dir, v))
        .collect();
    present
        .iter()
        .filter(|v| {
            !present.iter().any(|w| {
                w.files.len() > v.files.len()
                    && v.files
                        .iter()
                        .all(|f| w.files.iter().any(|g| g.local_name == f.local_name))
            })
        })
        .copied()
        .collect()
}

/// Whether two variants save different files under the same name, so only
/// one of them can be on disk at a time.
pub fn variants_conflict(a: &ModelVariant, b: &ModelVariant) -> bool {
    a.id != b.id
        && a.files.iter().any(|f| {
            b.files
                .iter()
                .any(|g| g.local_name == f.local_name && g.sha256 != f.sha256)
        })
}

/// The entries directly inside the model folder that a variant's files live
/// under, e.g. "bark" for "bark/vocab.json".
pub fn top_level_entries(variant: &ModelVariant) -> impl Iterator<Item = &'static str> {
    variant
        .files
        .iter()
        .map(|f| f.local_name.split('/').next().unwrap_or(f.local_name))
}

/// Whether this Mac can run a variant.
pub fn is_variant_supported(variant: &ModelVariant) -> bool {
    variant.id != crate::transcription::BARK_VARIANT || crate::transcription::bark_supported()
}

/// Puts a variant's files (empty) in `dir`.
#[cfg(test)]
pub(crate) fn install(dir: &std::path::Path, variant: &ModelVariant) {
    for file in variant.files {
        let path = dir.join(file.local_name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"").unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_has_three_models() {
        assert_eq!(MODEL_REGISTRY.len(), 3);
    }

    #[test]
    fn every_file_is_pinned_by_hash() {
        for model in MODEL_REGISTRY {
            for variant in model.variants {
                for file in variant.files {
                    assert_eq!(file.sha256.len(), 64, "{} is unpinned", file.local_name);
                }
            }
        }
    }

    #[test]
    fn external_data_keeps_the_name_the_graph_references() {
        let (_, variant) = get_variant("parakeet-tdt-0.6b-v3", "full").unwrap();
        let data = variant
            .files
            .iter()
            .find(|f| f.url.ends_with(".onnx.data"))
            .expect("fp32 variant must ship an external data file");
        assert_eq!(data.local_name, "encoder-model.onnx.data");
    }

    #[test]
    fn legacy_encoder_data_is_renamed() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("encoder.onnx.data"), b"weights").unwrap();
        migrate_legacy_files_in(dir.path());
        assert!(!dir.path().join("encoder.onnx.data").exists());
        assert!(dir.path().join("encoder-model.onnx.data").exists());
    }

    #[test]
    fn transcription_variants() {
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        let ids: Vec<_> = model.variants.iter().map(|v| v.id).collect();
        assert_eq!(ids, ["int8", "full", "bark", "cohere-nano", "cohere"]);
    }

    #[test]
    fn variant_totals_match_their_files() {
        for variant in get_model("parakeet-tdt-0.6b-v3")
            .unwrap()
            .variants
            .iter()
            .skip(2)
        {
            let sum: u64 = variant.files.iter().map(|f| f.size_bytes).sum();
            assert_eq!(sum, variant.total_size_bytes, "{}", variant.id);
        }
    }

    #[test]
    fn bark_and_cohere_live_in_their_own_folders() {
        for id in ["bark", "cohere", "cohere-nano"] {
            let (_, variant) = get_variant("parakeet-tdt-0.6b-v3", id).unwrap();
            let mut tops: Vec<_> = top_level_entries(variant).collect();
            tops.dedup();
            assert_eq!(tops, [id, crate::vad::MODEL_FILE]);
        }
    }

    #[test]
    fn all_variants_can_be_installed_together() {
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        for a in model.variants.iter().filter(|v| v.id != "full") {
            for b in model.variants.iter().filter(|v| v.id != "full") {
                assert!(!variants_conflict(a, b), "{} / {}", a.id, b.id);
            }
        }
    }

    #[test]
    fn chosen_variant_wins_then_fallback_order() {
        let dir = tempfile::tempdir().unwrap();
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        for id in ["int8", "bark", "cohere-nano"] {
            install(dir.path(), get_variant(model.id, id).unwrap().1);
        }
        let installed = installed_variants_in(dir.path(), model);
        assert_eq!(in_use(dir.path(), &installed).unwrap().id, "bark");
        std::fs::write(dir.path().join(CHOSEN_FILE), "cohere-nano\n").unwrap();
        assert_eq!(in_use(dir.path(), &installed).unwrap().id, "cohere-nano");
        std::fs::write(dir.path().join(CHOSEN_FILE), "cohere").unwrap();
        assert_eq!(in_use(dir.path(), &installed).unwrap().id, "bark");
    }

    #[test]
    fn variants_are_installed_without_their_optional_files() {
        let dir = tempfile::tempdir().unwrap();
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        for f in ["encoder.onnx", "decoder.onnx", "vocab.txt"] {
            std::fs::write(dir.path().join(f), b"").unwrap();
        }
        let ids: Vec<_> = installed_variants_in(dir.path(), model)
            .iter()
            .map(|v| v.id)
            .collect();
        assert_eq!(ids, ["int8"]);
    }

    #[test]
    fn full_precision_is_not_mistaken_for_quantized() {
        let dir = tempfile::tempdir().unwrap();
        let (model, full) = get_variant("parakeet-tdt-0.6b-v3", "full").unwrap();
        for file in full.files {
            std::fs::write(dir.path().join(file.local_name), b"").unwrap();
        }
        let installed = installed_variants_in(dir.path(), model);
        assert_eq!(installed.len(), 1);
        assert_eq!(installed[0].id, "full");
    }

    #[test]
    fn bark_and_parakeet_can_both_be_installed() {
        let dir = tempfile::tempdir().unwrap();
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        for id in ["int8", "bark"] {
            install(dir.path(), get_variant(model.id, id).unwrap().1);
        }
        let ids: Vec<_> = installed_variants_in(dir.path(), model)
            .iter()
            .map(|v| v.id)
            .collect();
        assert_eq!(ids, ["int8", "bark"]);
    }

    #[test]
    fn quantized_and_full_conflict_but_bark_does_not() {
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        let [int8, full, bark] = [&model.variants[0], &model.variants[1], &model.variants[2]];
        assert!(variants_conflict(int8, full));
        assert!(!variants_conflict(int8, bark));
        assert!(!variants_conflict(full, bark));
    }

    #[test]
    fn diarization_has_one_variant() {
        let model = get_model("diarization").unwrap();
        assert_eq!(model.variants.len(), 1);
        assert_eq!(model.variants[0].id, "default");
    }

    #[test]
    fn embedding_model_exists() {
        let model = get_model("embedding-minilm").unwrap();
        assert_eq!(model.variants.len(), 1);
        assert_eq!(model.category, ModelCategory::Embedding);
    }

    #[test]
    fn get_variant_works() {
        let (model, variant) = get_variant("parakeet-tdt-0.6b-v3", "int8").unwrap();
        assert_eq!(model.id, "parakeet-tdt-0.6b-v3");
        assert_eq!(variant.id, "int8");
        assert_eq!(variant.files.len(), 5);
    }

    #[test]
    fn get_variant_returns_none_for_bad_id() {
        assert!(get_variant("nonexistent", "int8").is_none());
        assert!(get_variant("parakeet-tdt-0.6b-v3", "nonexistent").is_none());
    }

    #[test]
    fn model_dir_contains_nootle() {
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        let dir = model_dir(model);
        assert!(dir.to_str().unwrap().contains("Nootle"));
        assert!(dir.to_str().unwrap().contains("parakeet-tdt-0.6b-v3"));
    }

    #[test]
    fn variant_not_downloaded_in_empty_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let model = get_model("parakeet-tdt-0.6b-v3").unwrap();
        let variant = &model.variants[0];
        assert!(!is_variant_in_dir(tmp.path(), variant));
    }

    #[test]
    fn all_urls_are_huggingface_resolve() {
        for model in MODEL_REGISTRY {
            for variant in model.variants {
                for file in variant.files {
                    assert!(
                        file.url.starts_with("https://huggingface.co/"),
                        "URL should be HuggingFace: {}",
                        file.url
                    );
                    assert!(
                        file.url.contains("/resolve/main/"),
                        "URL should use /resolve/main/ for direct download: {}",
                        file.url
                    );
                }
            }
        }
    }
}
