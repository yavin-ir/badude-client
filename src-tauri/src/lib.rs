mod dns_codec;
mod protocol;
mod settings;
mod transport;

use serde::Serialize;
use serde_json::json;
use settings::{ClientSettings, SettingsInput, StoredSettings};
use transport::{ApiError, ChannelWire, DnsTunnelClient, MessageWire};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PingResult {
    status: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChannelSummary {
    name: String,
    display: String,
    count: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ChannelsResponse {
    channels: Vec<ChannelSummary>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MessageSummary {
    id: u64,
    html: String,
    date: String,
    views: String,
    author: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MessagesResponse {
    messages: Vec<MessageSummary>,
}

async fn run_blocking<F, T>(job: F) -> Result<T, ApiError>
where
    F: FnOnce() -> Result<T, ApiError> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|error| ApiError {
            code: "runtime".into(),
            message: error.to_string(),
            phase: Some("runtime".into()),
            attempts: None,
            elapsed_ms: None,
        })?
}

fn client_from_saved(app: &tauri::AppHandle) -> Result<DnsTunnelClient, ApiError> {
    let stored = settings::load_settings(app).map_err(ApiError::from_settings)?;
    let client = DnsTunnelClient::from_settings(&stored)
        .map_err(|error| ApiError::from_client(error, 1, std::time::Instant::now()))?;
    Ok(client)
}

fn runtime_settings(app: &tauri::AppHandle, input: SettingsInput) -> Result<StoredSettings, ApiError> {
    let saved = settings::load_settings(app).map_err(ApiError::from_settings)?;
    Ok(saved.merged(input))
}

fn summarize_channel(channel: ChannelWire) -> ChannelSummary {
    let display = if channel.d.trim().is_empty() {
        channel.n.clone()
    } else {
        channel.d
    };

    ChannelSummary {
        name: channel.n,
        display,
        count: channel.c,
    }
}

fn summarize_message(message: MessageWire) -> MessageSummary {
    MessageSummary {
        id: message.i,
        html: message.t,
        date: message.d,
        views: message.v,
        author: message.a,
    }
}

#[tauri::command]
async fn get_settings(app: tauri::AppHandle) -> Result<ClientSettings, ApiError> {
    run_blocking(move || {
        let settings = settings::load_settings(&app).map_err(ApiError::from_settings)?;
        Ok(settings.to_client())
    })
    .await
}

#[tauri::command]
async fn save_settings(
    app: tauri::AppHandle,
    input: SettingsInput,
) -> Result<ClientSettings, ApiError> {
    run_blocking(move || {
        let settings = settings::save_settings(&app, input).map_err(ApiError::from_settings)?;
        Ok(settings.to_client())
    })
    .await
}

#[tauri::command]
async fn test_connection(
    app: tauri::AppHandle,
    input: SettingsInput,
) -> Result<PingResult, ApiError> {
    run_blocking(move || {
        let merged = runtime_settings(&app, input)?;
        let client = DnsTunnelClient::from_settings(&merged)
            .map_err(|error| ApiError::from_client(error, 1, std::time::Instant::now()))?;
        transport::ping(&client)?;
        Ok(PingResult { status: "ok" })
    })
    .await
}

#[tauri::command]
async fn list_channels(app: tauri::AppHandle) -> Result<ChannelsResponse, ApiError> {
    run_blocking(move || {
        let client = client_from_saved(&app)?;
        let response = client.request(json!({ "a": "ch" }))?;
        let wire: transport::ChannelsWireResponse =
            serde_json::from_value(response).map_err(|error| ApiError {
                code: "parse".into(),
                message: error.to_string(),
                phase: Some("parse".into()),
                attempts: Some(1),
                elapsed_ms: None,
            })?;

        Ok(ChannelsResponse {
            channels: wire.ch.into_iter().map(summarize_channel).collect(),
        })
    })
    .await
}

#[tauri::command]
async fn list_messages(
    app: tauri::AppHandle,
    channel: String,
    before: Option<u64>,
    limit: Option<u32>,
) -> Result<MessagesResponse, ApiError> {
    run_blocking(move || {
        let client = client_from_saved(&app)?;
        let mut payload = json!({
            "a": "ms",
            "c": channel,
            "l": limit.unwrap_or(12).min(50),
        });

        if let Some(before) = before {
            payload["b"] = json!(before);
        }

        let response = client.request(payload)?;
        let wire: transport::MessagesWireResponse =
            serde_json::from_value(response).map_err(|error| ApiError {
                code: "parse".into(),
                message: error.to_string(),
                phase: Some("parse".into()),
                attempts: Some(1),
                elapsed_ms: None,
            })?;

        Ok(MessagesResponse {
            messages: wire.ms.into_iter().map(summarize_message).collect(),
        })
    })
    .await
}

#[tauri::command]
async fn export_settings(app: tauri::AppHandle) -> Result<String, ApiError> {
    run_blocking(move || settings::export_settings(&app).map_err(ApiError::from_settings)).await
}

#[tauri::command]
async fn import_settings(
    app: tauri::AppHandle,
    payload: String,
) -> Result<ClientSettings, ApiError> {
    run_blocking(move || {
        let settings = settings::import_settings(&app, &payload).map_err(ApiError::from_settings)?;
        Ok(settings.to_client())
    })
    .await
}

#[tauri::command]
async fn open_external(url: String) -> Result<bool, ApiError> {
    run_blocking(move || {
        if !(url.starts_with("http://") || url.starts_with("https://") || url.starts_with("tg://"))
        {
            return Err(ApiError {
                code: "validation".into(),
                message: "Unsupported link scheme.".into(),
                phase: Some("open".into()),
                attempts: Some(1),
                elapsed_ms: None,
            });
        }

        open::that(url).map_err(|error| ApiError {
            code: "open".into(),
            message: error.to_string(),
            phase: Some("open".into()),
            attempts: Some(1),
            elapsed_ms: None,
        })?;

        Ok(true)
    })
    .await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            test_connection,
            list_channels,
            list_messages,
            export_settings,
            import_settings,
            open_external,
        ])
        .run(tauri::generate_context!())
        .expect("error while running badude client");
}
