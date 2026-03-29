use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use tauri::Manager;
use thiserror::Error;

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct StoredSettings {
    #[serde(default)]
    pub server: String,
    #[serde(default = "default_dns_port")]
    pub port: u16,
    #[serde(default)]
    pub domain: String,
    #[serde(default)]
    pub secret: String,
    #[serde(default)]
    pub dns_resolver: String,
    #[serde(default = "default_dns_port")]
    pub dns_resolver_port: u16,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsInput {
    #[serde(default)]
    pub server: String,
    #[serde(default = "default_tunnel_port")]
    pub port: u16,
    #[serde(default)]
    pub domain: String,
    #[serde(default)]
    pub secret: String,
    #[serde(default)]
    pub dns_resolver: String,
    #[serde(default = "default_dns_port")]
    pub dns_resolver_port: u16,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientSettings {
    pub server: String,
    pub port: u16,
    pub domain: String,
    pub dns_resolver: String,
    pub dns_resolver_port: u16,
    pub configured: bool,
    pub has_secret: bool,
}

#[derive(Debug, Error)]
pub enum SettingsError {
    #[error("could not resolve a settings path")]
    PathUnavailable,
    #[error("failed to access settings file: {0}")]
    Io(String),
    #[error("invalid settings JSON: {0}")]
    InvalidJson(String),
}

const fn default_tunnel_port() -> u16 {
    5553
}

const fn default_dns_port() -> u16 {
    53
}

impl StoredSettings {
    pub fn configured(&self) -> bool {
        !self.domain.trim().is_empty()
            && (!self.server.trim().is_empty() || !self.dns_resolver.trim().is_empty())
            && !self.secret.trim().is_empty()
    }

    pub fn to_client(&self) -> ClientSettings {
        ClientSettings {
            server: self.server.clone(),
            port: self.port,
            domain: self.domain.clone(),
            dns_resolver: self.dns_resolver.clone(),
            dns_resolver_port: self.dns_resolver_port,
            configured: self.configured(),
            has_secret: !self.secret.trim().is_empty(),
        }
    }

    pub fn merged(self, incoming: SettingsInput) -> Self {
        Self {
            server: incoming.server.trim().to_string(),
            port: if incoming.port == 0 {
                default_tunnel_port()
            } else {
                incoming.port
            },
            domain: incoming.domain.trim().to_string(),
            secret: if incoming.secret.trim().is_empty() {
                self.secret
            } else {
                incoming.secret
            },
            dns_resolver: incoming.dns_resolver.trim().to_string(),
            dns_resolver_port: if incoming.dns_resolver_port == 0 {
                default_dns_port()
            } else {
                incoming.dns_resolver_port
            },
        }
    }
}

fn ensure_parent(path: &Path) -> Result<(), SettingsError> {
    let parent = path.parent().ok_or(SettingsError::PathUnavailable)?;
    fs::create_dir_all(parent).map_err(|error| SettingsError::Io(error.to_string()))
}

pub fn settings_path(_app: &tauri::AppHandle) -> Result<PathBuf, SettingsError> {
    #[cfg(target_os = "android")]
    {
        let mut base = _app
            .path()
            .app_config_dir()
            .map_err(|_| SettingsError::PathUnavailable)?;
        base.push("settings.json");
        Ok(base)
    }

    #[cfg(not(target_os = "android"))]
    {
        let mut home = dirs::home_dir().ok_or(SettingsError::PathUnavailable)?;
        home.push(".badude");
        home.push("settings.json");
        Ok(home)
    }
}

pub fn load_settings(app: &tauri::AppHandle) -> Result<StoredSettings, SettingsError> {
    let path = settings_path(app)?;
    match fs::read_to_string(path) {
        Ok(raw) => serde_json::from_str(&raw).map_err(|error| SettingsError::InvalidJson(error.to_string())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(StoredSettings::default()),
        Err(error) => Err(SettingsError::Io(error.to_string())),
    }
}

pub fn save_settings(app: &tauri::AppHandle, input: SettingsInput) -> Result<StoredSettings, SettingsError> {
    let current = load_settings(app)?;
    let next = current.merged(input);
    let path = settings_path(app)?;
    ensure_parent(&path)?;
    let payload =
        serde_json::to_string_pretty(&next).map_err(|error| SettingsError::InvalidJson(error.to_string()))?;
    fs::write(path, payload).map_err(|error| SettingsError::Io(error.to_string()))?;
    Ok(next)
}

pub fn export_settings(app: &tauri::AppHandle) -> Result<String, SettingsError> {
    let settings = load_settings(app)?;
    serde_json::to_string_pretty(&settings).map_err(|error| SettingsError::InvalidJson(error.to_string()))
}

pub fn import_settings(app: &tauri::AppHandle, payload: &str) -> Result<StoredSettings, SettingsError> {
    let settings: StoredSettings =
        serde_json::from_str(payload).map_err(|error| SettingsError::InvalidJson(error.to_string()))?;
    let path = settings_path(app)?;
    ensure_parent(&path)?;
    let serialized =
        serde_json::to_string_pretty(&settings).map_err(|error| SettingsError::InvalidJson(error.to_string()))?;
    fs::write(path, serialized).map_err(|error| SettingsError::Io(error.to_string()))?;
    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::{default_dns_port, default_tunnel_port, SettingsInput, StoredSettings};

    #[test]
    fn blank_secret_keeps_existing_secret() {
        let current = StoredSettings {
            server: "1.1.1.1".into(),
            port: default_tunnel_port(),
            domain: "example.com".into(),
            secret: "keep".into(),
            dns_resolver: String::new(),
            dns_resolver_port: default_dns_port(),
        };

        let next = current.merged(SettingsInput {
            server: "8.8.8.8".into(),
            port: default_tunnel_port(),
            domain: "example.com".into(),
            secret: String::new(),
            dns_resolver: String::new(),
            dns_resolver_port: default_dns_port(),
        });

        assert_eq!(next.secret, "keep");
        assert_eq!(next.server, "8.8.8.8");
    }
}
