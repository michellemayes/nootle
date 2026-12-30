use thiserror::Error;

#[derive(Debug, Error)]
pub enum NootleError {
    #[error("Database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("{0}")]
    Other(String),

    /// A step that an agent can't take alone: the person must approve it.
    #[error("{0}")]
    NeedsUser(String),
}

impl serde::Serialize for NootleError {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.to_string())
    }
}

impl From<anyhow::Error> for NootleError {
    fn from(e: anyhow::Error) -> Self {
        Self::Other(format!("{e:#}"))
    }
}

pub type Result<T> = std::result::Result<T, NootleError>;

/// A Tauri command's error. The app receives it as the failure's message,
/// exactly as `to_string()` renders it.
#[derive(Debug)]
pub struct CmdError(String);

impl<E: std::fmt::Display> From<E> for CmdError {
    fn from(e: E) -> Self {
        Self(e.to_string())
    }
}

impl serde::Serialize for CmdError {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        serializer.serialize_str(&self.0)
    }
}
