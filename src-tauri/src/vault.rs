//! Seals the credentials Nootle stores (API keys, integration tokens, the
//! account and connector keys) so the database file alone doesn't give them
//! away. The sealing key lives in the macOS Keychain, which only hands it to
//! Nootle; another program that copies the database gets ciphertext.

use crate::error::{NootleError, Result};
use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use base64::engine::general_purpose::STANDARD_NO_PAD as BASE64;
use base64::Engine;

/// Marks a sealed value. No API key, token or JSON document starts with it.
const PREFIX: &str = "nootle-sealed:1:";
const NONCE_LEN: usize = 12;

pub type SealingKey = [u8; 32];

pub fn is_sealed(stored: &str) -> bool {
    stored.starts_with(PREFIX)
}

pub fn new_key() -> SealingKey {
    Aes256Gcm::generate_key(OsRng).into()
}

pub struct Vault(Aes256Gcm);

impl Vault {
    pub fn new(key: &SealingKey) -> Self {
        Self(Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key)))
    }

    pub fn seal(&self, plain: &str) -> Result<String> {
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let sealed = self
            .0
            .encrypt(&nonce, plain.as_bytes())
            .map_err(|_| NootleError::Other("Couldn't protect the key".into()))?;
        Ok(format!(
            "{PREFIX}{}",
            BASE64.encode([nonce.as_slice(), &sealed].concat())
        ))
    }

    /// The value behind `stored`, which passes through when it was never sealed.
    pub fn open(&self, stored: &str) -> Result<String> {
        let Some(encoded) = stored.strip_prefix(PREFIX) else {
            return Ok(stored.to_string());
        };
        let wrong_key = || NootleError::Other(WRONG_KEY.into());
        let bytes = BASE64.decode(encoded).map_err(|_| wrong_key())?;
        if bytes.len() < NONCE_LEN {
            return Err(wrong_key());
        }
        let (nonce, sealed) = bytes.split_at(NONCE_LEN);
        let plain = self
            .0
            .decrypt(Nonce::from_slice(nonce), sealed)
            .map_err(|_| wrong_key())?;
        String::from_utf8(plain).map_err(|_| wrong_key())
    }
}

const WRONG_KEY: &str =
    "This key was protected with a Keychain entry that has changed. Enter the key again in Settings.";

/// Where the sealing key is kept.
pub trait KeyStore: Send + Sync {
    fn load(&self) -> Result<Option<SealingKey>>;
    fn save(&self, key: &SealingKey) -> Result<()>;
}

/// The login Keychain on macOS; nowhere on other systems, where protection can't be turned on.
pub fn system_keys() -> Box<dyn KeyStore> {
    #[cfg(target_os = "macos")]
    return Box::new(keychain::Keychain::default());
    #[cfg(not(target_os = "macos"))]
    Box::new(Unsupported)
}

#[cfg(not(target_os = "macos"))]
struct Unsupported;

#[cfg(not(target_os = "macos"))]
impl KeyStore for Unsupported {
    fn load(&self) -> Result<Option<SealingKey>> {
        Ok(None)
    }
    fn save(&self, _: &SealingKey) -> Result<()> {
        Err(NootleError::Other(
            "Key protection needs the macOS Keychain".into(),
        ))
    }
}

/// Keeps the key in memory, for tests.
#[derive(Default)]
pub struct MemoryKeys(std::sync::Mutex<Option<SealingKey>>);

impl KeyStore for MemoryKeys {
    fn load(&self) -> Result<Option<SealingKey>> {
        Ok(*self.0.lock().unwrap())
    }
    fn save(&self, key: &SealingKey) -> Result<()> {
        *self.0.lock().unwrap() = Some(*key);
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod keychain {
    use super::{KeyStore, SealingKey};
    use crate::error::{NootleError, Result};
    use security_framework::passwords::{get_generic_password, set_generic_password};

    const ERR_SEC_ITEM_NOT_FOUND: i32 = -25300;

    pub struct Keychain {
        pub service: String,
    }

    impl Default for Keychain {
        fn default() -> Self {
            Self {
                service: "Nootle".into(),
            }
        }
    }

    const ACCOUNT: &str = "Saved keys";

    fn unavailable(e: security_framework::base::Error) -> NootleError {
        NootleError::Other(format!("Nootle couldn't use the Keychain: {e}"))
    }

    impl KeyStore for Keychain {
        fn load(&self) -> Result<Option<SealingKey>> {
            match get_generic_password(&self.service, ACCOUNT) {
                Ok(bytes) => SealingKey::try_from(bytes).map(Some).map_err(|_| {
                    NootleError::Other("Nootle's Keychain entry isn't a key it made".into())
                }),
                Err(e) if e.code() == ERR_SEC_ITEM_NOT_FOUND => Ok(None),
                Err(e) => Err(unavailable(e)),
            }
        }

        fn save(&self, key: &SealingKey) -> Result<()> {
            set_generic_password(&self.service, ACCOUNT, key).map_err(unavailable)
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use security_framework::passwords::delete_generic_password;

        #[test]
        fn the_keychain_keeps_the_key_between_reads() {
            let keys = Keychain {
                service: format!("Nootle test {}", uuid::Uuid::new_v4()),
            };
            assert_eq!(keys.load().unwrap(), None);
            let key = crate::vault::new_key();
            keys.save(&key).unwrap();
            let loaded = keys.load();
            delete_generic_password(&keys.service, ACCOUNT).unwrap();
            assert_eq!(loaded.unwrap(), Some(key));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sealed_value_opens_only_with_its_key() {
        let vault = Vault::new(&new_key());
        let sealed = vault.seal("sk-live-123").unwrap();
        assert!(is_sealed(&sealed));
        assert!(!sealed.contains("sk-live-123"));
        assert_ne!(sealed, vault.seal("sk-live-123").unwrap());
        assert_eq!(vault.open(&sealed).unwrap(), "sk-live-123");
        assert!(Vault::new(&new_key()).open(&sealed).is_err());
    }

    #[test]
    fn a_value_saved_before_protection_reads_as_it_is() {
        let vault = Vault::new(&new_key());
        assert_eq!(vault.open("sk-live-123").unwrap(), "sk-live-123");
        assert_eq!(vault.open("").unwrap(), "");
    }
}
