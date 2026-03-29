import { useEffect, useMemo, useRef, useState } from "react";
import { ReaderPane } from "./components/ReaderPane";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { Sidebar } from "./components/Sidebar";
import {
  exportSettings,
  getSettings,
  importSettings,
  listChannels,
  listMessages,
  openExternal,
  saveSettings,
  testConnection,
} from "./lib/tauri";
import type {
  AppCache,
  Channel,
  ChannelCacheEntry,
  ChannelMessage,
  ClientSettings,
  ConnectionState,
  SettingsInput,
  TunnelError,
} from "./lib/types";

const CACHE_KEY = "badude.reader.cache.v4";

const EMPTY_SETTINGS: ClientSettings = {
  server: "",
  port: 5553,
  domain: "",
  dnsResolver: "",
  dnsResolverPort: 53,
  configured: false,
  hasSecret: false,
};

function draftFromSettings(settings: ClientSettings): SettingsInput {
  return {
    server: settings.server,
    port: settings.port,
    domain: settings.domain,
    dnsResolver: settings.dnsResolver,
    dnsResolverPort: settings.dnsResolverPort,
    secret: "",
  };
}

function cacheScope(settings: ClientSettings) {
  if (!settings.configured) {
    return null;
  }

  return [
    settings.domain.trim(),
    settings.server.trim(),
    settings.port,
    settings.dnsResolver.trim(),
    settings.dnsResolverPort,
  ].join("|");
}

function readCache(scope: string): AppCache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<AppCache>;
    if (parsed.scope !== scope) {
      return null;
    }
    if (!Array.isArray(parsed.channels) || typeof parsed.channelStore !== "object") {
      return null;
    }
    return parsed as AppCache;
  } catch {
    return null;
  }
}

function emptyEntry(): ChannelCacheEntry {
  return {
    messages: [],
    hasMore: true,
    loadState: "idle",
  };
}

function mergeMessages(existing: ChannelMessage[], incoming: ChannelMessage[]) {
  const next = new Map<number, ChannelMessage>();
  for (const message of existing) {
    next.set(message.id, message);
  }
  for (const message of incoming) {
    next.set(message.id, message);
  }
  return Array.from(next.values()).sort((left, right) => right.id - left.id);
}

function isDraftConfigured(input: SettingsInput) {
  return Boolean(input.domain.trim() && (input.server.trim() || input.dnsResolver.trim()));
}

function pruneChannelStore(
  store: Record<string, ChannelCacheEntry>,
  channels: Channel[],
) {
  const allowed = new Set(channels.map((channel) => channel.name));
  return Object.fromEntries(
    Object.entries(store).filter(([channel]) => allowed.has(channel)),
  );
}

export default function App() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [channelStore, setChannelStore] = useState<Record<string, ChannelCacheEntry>>({});
  const [activeChannel, setActiveChannel] = useState<string | null>(null);
  const [settings, setSettings] = useState<ClientSettings>(EMPTY_SETTINGS);
  const [draft, setDraft] = useState<SettingsInput>(draftFromSettings(EMPTY_SETTINGS));
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [lastError, setLastError] = useState<TunnelError | null>(null);
  const [refreshingChannels, setRefreshingChannels] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sessionHealthy, setSessionHealthy] = useState(false);
  const [exportPayload, setExportPayload] = useState("");
  const [importPayload, setImportPayload] = useState("");
  const messageTokens = useRef<Record<string, number>>({});
  const cacheScopeValue = useMemo(() => cacheScope(settings), [settings]);

  const activeChannelData = useMemo(
    () => channels.find((channel) => channel.name === activeChannel) ?? null,
    [channels, activeChannel],
  );

  const activeEntry = activeChannel ? channelStore[activeChannel] ?? emptyEntry() : emptyEntry();

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      try {
        const nextSettings = await getSettings();
        if (cancelled) {
          return;
        }
        setSettings(nextSettings);
        setDraft(draftFromSettings(nextSettings));
        const nextScope = cacheScope(nextSettings);
        const cached = nextScope ? readCache(nextScope) : null;

        if (cached) {
          setChannels(cached.channels);
          setChannelStore(pruneChannelStore(cached.channelStore, cached.channels));
          setActiveChannel(cached.activeChannel);
        } else {
          setChannels([]);
          setChannelStore({});
          setActiveChannel(null);
        }

        if (!nextSettings.configured) {
          setConnectionState("unconfigured");
          return;
        }
        await refreshTunnel(nextSettings, cached?.activeChannel ?? null);
      } catch (error) {
        if (cancelled) {
          return;
        }
        const normalized = error as TunnelError;
        setConnectionState("error");
        setLastError(normalized);
      }
    }

    void boot();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!cacheScopeValue) {
      localStorage.removeItem(CACHE_KEY);
      return;
    }

    const cache: AppCache = {
      scope: cacheScopeValue,
      activeChannel,
      channels,
      channelStore,
    };

    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  }, [activeChannel, cacheScopeValue, channelStore, channels]);

  async function refreshTunnel(
    nextSettings = settings,
    preferredChannel: string | null = activeChannel,
    options: {
      forceMessages?: boolean;
    } = {},
  ) {
    if (!nextSettings.configured) {
      setConnectionState("unconfigured");
      setSessionHealthy(false);
      return;
    }

    setConnectionState("connecting");
    setLastError(null);

    try {
      await testConnection(draftFromSettings(nextSettings));
      setSessionHealthy(true);
      setConnectionState("connected");
      await refreshChannelList(preferredChannel, options);
    } catch (error) {
      const normalized = error as TunnelError;
      setLastError(normalized);
      setConnectionState(sessionHealthy ? "degraded" : "error");
    }
  }

  async function refreshChannelList(
    preferredChannel: string | null = activeChannel,
    options: {
      forceMessages?: boolean;
    } = {},
  ) {
    setRefreshingChannels(true);

    try {
      const response = await listChannels();
      const nextStore = pruneChannelStore(channelStore, response.channels);
      setChannels(response.channels);
      setChannelStore(nextStore);
      const fallback = response.channels[0]?.name ?? null;
      const nextChannel = response.channels.some((channel) => channel.name === preferredChannel)
        ? preferredChannel
        : fallback;

      if (nextChannel) {
        setActiveChannel(nextChannel);
        const cachedMessages = nextStore[nextChannel]?.messages.length ?? 0;
        if (options.forceMessages || cachedMessages === 0) {
          await loadMessages(nextChannel, { reset: true });
        }
      }

      setConnectionState("connected");
      setLastError(null);
    } catch (error) {
      const normalized = error as TunnelError;
      setLastError(normalized);
      setConnectionState(sessionHealthy ? "degraded" : "error");
    } finally {
      setRefreshingChannels(false);
    }
  }

  async function loadMessages(
    channel: string,
    options: {
      before?: number;
      reset?: boolean;
    } = {},
  ) {
    const requestId = (messageTokens.current[channel] ?? 0) + 1;
    messageTokens.current[channel] = requestId;

    setChannelStore((previous) => ({
      ...previous,
      [channel]: {
        ...(previous[channel] ?? emptyEntry()),
        messages: options.reset ? [] : (previous[channel] ?? emptyEntry()).messages,
        hasMore: options.reset ? true : (previous[channel] ?? emptyEntry()).hasMore,
        loadState: "loading",
      },
    }));

    try {
      const response = await listMessages(channel, options.before, 12);
      if (requestId !== messageTokens.current[channel]) {
        return;
      }

      setChannelStore((previous) => {
        const existing = previous[channel] ?? emptyEntry();
        const merged = options.reset
          ? response.messages
          : mergeMessages(existing.messages, response.messages);

        return {
          ...previous,
          [channel]: {
            ...existing,
            messages: merged,
            hasMore: response.messages.length > 0,
            loadState: "ready",
            lastLoadedAt: Date.now(),
          },
        };
      });

      setConnectionState("connected");
      setLastError(null);
      setSessionHealthy(true);
    } catch (error) {
      const normalized = error as TunnelError;
      setLastError(normalized);
      setChannelStore((previous) => ({
        ...previous,
        [channel]: {
          ...(previous[channel] ?? emptyEntry()),
          loadState: "error",
        },
      }));
      setConnectionState(sessionHealthy ? "degraded" : "error");
    }
  }

  async function handleSelectChannel(channel: string) {
    setMobileNavOpen(false);
    setActiveChannel(channel);

    const cached = channelStore[channel];
    if (cached && cached.messages.length > 0) {
      return;
    }

    await loadMessages(channel, { reset: true });
  }

  async function handleSaveSettings() {
    if (!isDraftConfigured(draft)) {
      setConnectionState("unconfigured");
      setLastError({
        code: "validation",
        message: "Domain and server or DNS resolver are required.",
        phase: "settings",
      });
      return;
    }

    setSettingsBusy(true);
    try {
      const persisted = await saveSettings(draft);
      setSettings(persisted);
      setDraft(draftFromSettings(persisted));
      setSettingsOpen(false);
      await refreshTunnel(persisted, activeChannel, { forceMessages: true });
    } catch (error) {
      setLastError(error as TunnelError);
      setConnectionState("error");
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleTestSettings() {
    if (!isDraftConfigured(draft)) {
      setLastError({
        code: "validation",
        message: "Domain and server or DNS resolver are required.",
        phase: "settings",
      });
      setConnectionState("unconfigured");
      return;
    }

    setConnectionState("connecting");
    try {
      await testConnection(draft);
      setConnectionState("connected");
      setLastError(null);
    } catch (error) {
      setLastError(error as TunnelError);
      setConnectionState(sessionHealthy ? "degraded" : "error");
    }
  }

  async function handleExportSettings() {
    try {
      const payload = await exportSettings();
      setExportPayload(payload);
      setImportPayload("");
    } catch (error) {
      setLastError(error as TunnelError);
    }
  }

  async function handleImportSettings() {
    if (!importPayload.trim()) {
      setLastError({
        code: "validation",
        message: "Paste an exported JSON payload before importing.",
        phase: "settings",
      });
      return;
    }

    setSettingsBusy(true);
    try {
      const imported = await importSettings(importPayload);
      setSettings(imported);
      setDraft(draftFromSettings(imported));
      setImportPayload("");
      setExportPayload("");
      await refreshTunnel(imported, activeChannel, { forceMessages: true });
    } catch (error) {
      setLastError(error as TunnelError);
      setConnectionState("error");
    } finally {
      setSettingsBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <Sidebar
        activeChannel={activeChannel}
        channels={channels}
        connectionState={connectionState}
        isRefreshing={refreshingChannels}
        lastError={lastError}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onOpenSettings={() => setSettingsOpen(true)}
        onRefresh={() => {
          void refreshTunnel(settings, activeChannel, { forceMessages: true });
        }}
        onSelectChannel={(channel) => {
          void handleSelectChannel(channel);
        }}
      />

      <main className="content-shell">
        <ReaderPane
          activeChannel={activeChannelData}
          connectionState={connectionState}
          hasMore={activeEntry.hasMore}
          isMobileNavOpen={mobileNavOpen}
          lastError={lastError}
          loadState={activeEntry.loadState}
          messages={activeEntry.messages}
          onLoadOlder={() => {
            if (!activeChannel || activeEntry.loadState === "loading" || !activeEntry.hasMore) {
              return;
            }
            const oldestId =
              activeEntry.messages.length > 0
                ? activeEntry.messages[activeEntry.messages.length - 1]?.id
                : undefined;
            if (!oldestId) {
              return;
            }
            void loadMessages(activeChannel, { before: oldestId });
          }}
          onOpenExternal={(url) => {
            void openExternal(url);
          }}
          onOpenNavigation={() => setMobileNavOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onRetry={() => {
            if (activeChannel) {
              void loadMessages(activeChannel, { reset: true });
            }
          }}
        />
      </main>

      <SettingsDrawer
        connectionState={connectionState}
        draft={draft}
        exportPayload={exportPayload}
        importPayload={importPayload}
        isOpen={settingsOpen}
        isSaving={settingsBusy}
        lastError={lastError}
        onClose={() => setSettingsOpen(false)}
        onDraftChange={(patch) => setDraft((previous) => ({ ...previous, ...patch }))}
        onExport={() => {
          void handleExportSettings();
        }}
        onImportPayloadChange={setImportPayload}
        onImportSettings={() => {
          void handleImportSettings();
        }}
        onSave={() => {
          void handleSaveSettings();
        }}
        onTest={() => {
          void handleTestSettings();
        }}
        persisted={settings}
      />
    </div>
  );
}
