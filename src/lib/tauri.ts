import { invoke } from "@tauri-apps/api/core";
import type {
  ChannelsResponse,
  ClientSettings,
  MessagesResponse,
  PingResult,
  SettingsInput,
  TunnelError,
} from "./types";

function normalizeError(error: unknown): TunnelError {
  if (typeof error === "object" && error !== null) {
    const candidate = error as Partial<TunnelError>;
    if (typeof candidate.message === "string" && typeof candidate.code === "string") {
      return {
        code: candidate.code,
        message: candidate.message,
        phase: candidate.phase,
        attempts: candidate.attempts,
        elapsedMs: candidate.elapsedMs,
      };
    }
  }

  return {
    code: "unknown",
    message: error instanceof Error ? error.message : String(error),
  };
}

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw normalizeError(error);
  }
}

export function getSettings() {
  return call<ClientSettings>("get_settings");
}

export function saveSettings(input: SettingsInput) {
  return call<ClientSettings>("save_settings", { input });
}

export function testConnection(input: SettingsInput) {
  return call<PingResult>("test_connection", { input });
}

export function listChannels() {
  return call<ChannelsResponse>("list_channels");
}

export function listMessages(channel: string, before?: number, limit = 12) {
  return call<MessagesResponse>("list_messages", {
    channel,
    before,
    limit,
  });
}

export function exportSettings() {
  return call<string>("export_settings");
}

export function importSettings(payload: string) {
  return call<ClientSettings>("import_settings", { payload });
}

export function openExternal(url: string) {
  return call<boolean>("open_external", { url });
}
