use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use rand::RngCore;
use sha2::{Digest, Sha256};
use thiserror::Error;

pub const NONCE_LEN: usize = 12;
pub const TAG_LEN: usize = 16;
pub const REQ_ID_LEN: usize = 4;
pub const CHUNK_HEADER_LEN: usize = 2;
#[allow(dead_code)]
pub const MAX_TXT_RDATA: usize = 1000;
pub const MAX_LABEL_LEN: usize = 63;

#[derive(Debug, Error)]
pub enum ProtocolError {
    #[error("ciphertext too short")]
    CiphertextTooShort,
    #[error("failed to encrypt or decrypt payload")]
    CipherOperation,
}

pub fn derive_key(secret: &str) -> [u8; 32] {
    let digest = Sha256::digest(secret.as_bytes());
    let mut output = [0_u8; 32];
    output.copy_from_slice(&digest);
    output
}

pub fn encrypt(key: &[u8; 32], plaintext: &[u8]) -> Result<Vec<u8>, ProtocolError> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| ProtocolError::CipherOperation)?;
    let mut nonce = [0_u8; NONCE_LEN];
    rand::rngs::OsRng.fill_bytes(&mut nonce);
    let nonce_ref = Nonce::from_slice(&nonce);
    let ciphertext = cipher
        .encrypt(nonce_ref, plaintext)
        .map_err(|_| ProtocolError::CipherOperation)?;

    let mut output = Vec::with_capacity(NONCE_LEN + ciphertext.len());
    output.extend_from_slice(&nonce);
    output.extend_from_slice(&ciphertext);
    Ok(output)
}

pub fn decrypt(key: &[u8; 32], data: &[u8]) -> Result<Vec<u8>, ProtocolError> {
    if data.len() < NONCE_LEN + TAG_LEN {
        return Err(ProtocolError::CiphertextTooShort);
    }

    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| ProtocolError::CipherOperation)?;
    let nonce = Nonce::from_slice(&data[..NONCE_LEN]);
    cipher
        .decrypt(nonce, &data[NONCE_LEN..])
        .map_err(|_| ProtocolError::CipherOperation)
}

#[cfg(test)]
mod tests {
    use super::{decrypt, derive_key, encrypt};

    #[test]
    fn encrypt_and_decrypt_round_trip() {
      let key = derive_key("secret");
      let payload = br#"{"a":"p"}"#;
      let encrypted = encrypt(&key, payload).expect("encrypt");
      let decrypted = decrypt(&key, &encrypted).expect("decrypt");
      assert_eq!(decrypted, payload);
    }
}
