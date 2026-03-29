use std::{
    net::{SocketAddr, ToSocketAddrs, UdpSocket},
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use thiserror::Error;

use crate::{
    dns_codec,
    protocol,
    settings::StoredSettings,
};

const DEFAULT_TIMEOUT_SECONDS: u64 = 5;
const MAX_RETRIES: u32 = 3;
const REQUEST_ATTEMPTS: u32 = 3;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub code: String,
    pub message: String,
    pub phase: Option<String>,
    pub attempts: Option<u32>,
    pub elapsed_ms: Option<u64>,
}

#[derive(Debug, Deserialize)]
pub struct PingResponse {
    pub p: String,
}

#[derive(Debug, Deserialize)]
pub struct ChannelsWireResponse {
    #[serde(default)]
    pub ch: Vec<ChannelWire>,
}

#[derive(Debug, Deserialize)]
pub struct ChannelWire {
    pub n: String,
    #[serde(default)]
    pub c: u32,
    #[serde(default)]
    pub d: String,
}

#[derive(Debug, Deserialize)]
pub struct MessagesWireResponse {
    #[serde(default)]
    pub ms: Vec<MessageWire>,
}

#[derive(Debug, Deserialize)]
pub struct MessageWire {
    pub i: u64,
    #[serde(default)]
    pub t: String,
    #[serde(default)]
    pub d: String,
    #[serde(default)]
    pub v: String,
    #[serde(default)]
    pub a: String,
}

#[derive(Debug, Error)]
pub enum ClientError {
    #[error("{0}")]
    Validation(String),
    #[error("{phase}: {message}")]
    Phase { phase: &'static str, message: String },
    #[error("server returned an error: {0}")]
    Server(String),
}

impl ApiError {
    pub fn from_settings(error: impl ToString) -> Self {
        Self {
            code: "settings".into(),
            message: error.to_string(),
            phase: Some("settings".into()),
            attempts: None,
            elapsed_ms: None,
        }
    }

    pub fn from_client(error: ClientError, attempts: u32, started: Instant) -> Self {
        let elapsed_ms = started.elapsed().as_millis() as u64;
        match error {
            ClientError::Validation(message) => Self {
                code: "validation".into(),
                message,
                phase: Some("validation".into()),
                attempts: Some(attempts),
                elapsed_ms: Some(elapsed_ms),
            },
            ClientError::Phase { phase, message } => Self {
                code: phase.into(),
                message,
                phase: Some(phase.into()),
                attempts: Some(attempts),
                elapsed_ms: Some(elapsed_ms),
            },
            ClientError::Server(message) => Self {
                code: "server".into(),
                message,
                phase: Some("server".into()),
                attempts: Some(attempts),
                elapsed_ms: Some(elapsed_ms),
            },
        }
    }
}

pub struct DnsTunnelClient {
    server: String,
    port: u16,
    domain: String,
    key: [u8; 32],
    dns_resolver: String,
    dns_resolver_port: u16,
    timeout: Duration,
}

impl DnsTunnelClient {
    pub fn from_settings(settings: &StoredSettings) -> Result<Self, ClientError> {
        if settings.domain.trim().is_empty() {
            return Err(ClientError::Validation("A tunnel domain is required.".into()));
        }

        if settings.secret.trim().is_empty() {
            return Err(ClientError::Validation("A shared secret is required.".into()));
        }

        if settings.server.trim().is_empty() && settings.dns_resolver.trim().is_empty() {
            return Err(ClientError::Validation(
                "Provide a server or a DNS resolver.".into(),
            ));
        }

        let timeout = if settings.dns_resolver.trim().is_empty() {
            Duration::from_secs(DEFAULT_TIMEOUT_SECONDS)
        } else {
            Duration::from_secs(DEFAULT_TIMEOUT_SECONDS * 2)
        };

        Ok(Self {
            server: settings.server.clone(),
            port: settings.port,
            domain: settings.domain.trim_end_matches('.').to_string(),
            key: protocol::derive_key(&settings.secret),
            dns_resolver: settings.dns_resolver.clone(),
            dns_resolver_port: settings.dns_resolver_port,
            timeout,
        })
    }

    fn target(&self) -> Result<SocketAddr, ClientError> {
        let source = if self.dns_resolver.trim().is_empty() {
            format!("{}:{}", self.server, self.port)
        } else {
            format!("{}:{}", self.dns_resolver, self.dns_resolver_port)
        };

        source
            .to_socket_addrs()
            .map_err(|error| ClientError::Phase {
                phase: "resolve",
                message: error.to_string(),
            })?
            .next()
            .ok_or_else(|| ClientError::Phase {
                phase: "resolve",
                message: "No target address resolved.".into(),
            })
    }

    fn send_recv(&self, query_wire: &[u8]) -> Result<Vec<u8>, ClientError> {
        let socket = UdpSocket::bind("0.0.0.0:0").map_err(|error| ClientError::Phase {
            phase: "socket",
            message: error.to_string(),
        })?;
        socket
            .set_read_timeout(Some(self.timeout))
            .map_err(|error| ClientError::Phase {
                phase: "socket",
                message: error.to_string(),
            })?;

        socket
            .send_to(query_wire, self.target()?)
            .map_err(|error| ClientError::Phase {
                phase: "send",
                message: error.to_string(),
            })?;

        let mut buffer = vec![0_u8; 65_535];
        let (size, _) = socket.recv_from(&mut buffer).map_err(|error| ClientError::Phase {
            phase: "receive",
            message: error.to_string(),
        })?;
        buffer.truncate(size);
        Ok(buffer)
    }

    fn send_recv_validated(&self, query_wire: &[u8]) -> Result<Vec<u8>, ClientError> {
        let mut last_error = None;

        for _ in 0..MAX_RETRIES {
            match self.send_recv(query_wire) {
                Ok(response) => {
                    if let Ok(parsed) = dns_codec::parse_dns_response(&response) {
                        if parsed.rcode == 2 || parsed.rcode == 5 {
                            last_error = Some(ClientError::Phase {
                                phase: "dns",
                                message: format!("Resolver returned rcode {}.", parsed.rcode),
                            });
                            continue;
                        }
                    }
                    return Ok(response);
                }
                Err(error) => {
                    last_error = Some(error);
                }
            }
        }

        Err(last_error.unwrap_or_else(|| ClientError::Phase {
            phase: "dns",
            message: "DNS roundtrip failed.".into(),
        }))
    }

    fn do_request(&self, action: &Value) -> Result<Value, ClientError> {
        let plaintext = serde_json::to_vec(action).map_err(|error| ClientError::Phase {
            phase: "serialize",
            message: error.to_string(),
        })?;
        let encrypted = protocol::encrypt(&self.key, &plaintext).map_err(|error| ClientError::Phase {
            phase: "encrypt",
            message: error.to_string(),
        })?;

        let qname = dns_codec::encode_query_name(&encrypted, &self.domain);
        let query_wire = dns_codec::build_dns_query(&qname).map_err(|error| ClientError::Phase {
            phase: "encode",
            message: error.to_string(),
        })?;

        let response_wire = self.send_recv_validated(&query_wire)?;
        let parsed = dns_codec::parse_dns_response(&response_wire).map_err(|error| ClientError::Phase {
            phase: "decode",
            message: error.to_string(),
        })?;

        let first_chunk = parsed
            .txt_parts
            .first()
            .ok_or_else(|| ClientError::Phase {
                phase: "decode",
                message: "DNS response did not include TXT records.".into(),
            })?;

        if first_chunk.len() < protocol::CHUNK_HEADER_LEN + protocol::REQ_ID_LEN {
            return Err(ClientError::Phase {
                phase: "decode",
                message: "DNS response chunk is too short.".into(),
            });
        }

        let chunk_count = first_chunk[0];
        let chunk_index = first_chunk[1];
        let req_id = first_chunk[2..2 + protocol::REQ_ID_LEN].to_vec();
        let mut chunks = std::collections::BTreeMap::from([(
            chunk_index,
            first_chunk[2 + protocol::REQ_ID_LEN..].to_vec(),
        )]);

        for index in 0..chunk_count {
            if chunks.contains_key(&index) {
                continue;
            }

            let poll_name = dns_codec::encode_poll_query_name(&req_id, index, &self.domain);
            let poll_wire = dns_codec::build_dns_query(&poll_name).map_err(|error| ClientError::Phase {
                phase: "encode",
                message: error.to_string(),
            })?;
            let poll_response = self.send_recv_validated(&poll_wire)?;
            let poll_parsed = dns_codec::parse_dns_response(&poll_response).map_err(|error| ClientError::Phase {
                phase: "poll",
                message: error.to_string(),
            })?;
            let Some(part) = poll_parsed.txt_parts.first() else {
                return Err(ClientError::Phase {
                    phase: "poll",
                    message: format!("Chunk {} missing from poll response.", index),
                });
            };

            if part.len() < protocol::CHUNK_HEADER_LEN + protocol::REQ_ID_LEN {
                return Err(ClientError::Phase {
                    phase: "poll",
                    message: format!("Chunk {} is malformed.", index),
                });
            }

            chunks.insert(index, part[2 + protocol::REQ_ID_LEN..].to_vec());
        }

        let mut encrypted_payload = Vec::new();
        for index in 0..chunk_count {
            let Some(part) = chunks.get(&index) else {
                return Err(ClientError::Phase {
                    phase: "poll",
                    message: format!("Chunk {} was not collected.", index),
                });
            };
            encrypted_payload.extend_from_slice(part);
        }

        let decrypted = protocol::decrypt(&self.key, &encrypted_payload).map_err(|error| ClientError::Phase {
            phase: "decrypt",
            message: error.to_string(),
        })?;

        let value: Value = serde_json::from_slice(&decrypted).map_err(|error| ClientError::Phase {
            phase: "parse",
            message: error.to_string(),
        })?;

        if let Some(error) = value.get("error").and_then(Value::as_str) {
            return Err(ClientError::Server(error.to_string()));
        }

        Ok(value)
    }

    pub fn request(&self, action: Value) -> Result<Value, ApiError> {
        let started = Instant::now();
        let mut last_error = None;

        for attempt in 1..=REQUEST_ATTEMPTS {
            match self.do_request(&action) {
                Ok(value) => return Ok(value),
                Err(error) => last_error = Some(ApiError::from_client(error, attempt, started)),
            }
        }

        Err(last_error.unwrap_or_else(|| ApiError {
            code: "unknown".into(),
            message: "The tunnel request failed.".into(),
            phase: Some("request".into()),
            attempts: Some(REQUEST_ATTEMPTS),
            elapsed_ms: Some(started.elapsed().as_millis() as u64),
        }))
    }
}

pub fn ping(client: &DnsTunnelClient) -> Result<(), ApiError> {
    let response: PingResponse = serde_json::from_value(client.request(json!({ "a": "p" }))?)
        .map_err(|error| ApiError {
            code: "parse".into(),
            message: error.to_string(),
            phase: Some("parse".into()),
            attempts: Some(1),
            elapsed_ms: None,
        })?;

    if response.p == "ok" {
        return Ok(());
    }

    Err(ApiError {
        code: "server".into(),
        message: "Unexpected ping response from the server.".into(),
        phase: Some("server".into()),
        attempts: Some(1),
        elapsed_ms: None,
    })
}
