export type ConnectionState =
  | "unconfigured"
  | "connecting"
  | "connected"
  | "degraded"
  | "error";

export type MessageLoadState = "idle" | "loading" | "ready" | "error";

export interface ClientSettings {
  server: string;
  port: number;
  domain: string;
  dnsResolver: string;
  dnsResolverPort: number;
  configured: boolean;
  hasSecret: boolean;
}

export interface SettingsInput {
  server: string;
  port: number;
  domain: string;
  dnsResolver: string;
  dnsResolverPort: number;
  secret?: string;
}

export interface PingResult {
  status: "ok";
}

export interface Channel {
  name: string;
  display: string;
  count: number;
}

export interface ChannelMessage {
  id: number;
  html: string;
  date: string;
  views: string;
  author: string;
}

export interface ChannelsResponse {
  channels: Channel[];
}

export interface MessagesResponse {
  messages: ChannelMessage[];
}

export interface TunnelError {
  code: string;
  message: string;
  phase?: string;
  attempts?: number;
  elapsedMs?: number;
}

export interface ChannelCacheEntry {
  messages: ChannelMessage[];
  hasMore: boolean;
  loadState: MessageLoadState;
  lastLoadedAt?: number;
}

export interface AppCache {
  scope: string;
  activeChannel: string | null;
  channels: Channel[];
  channelStore: Record<string, ChannelCacheEntry>;
}
