import type { Channel, ConnectionState, TunnelError } from "../lib/types";

interface SidebarProps {
  activeChannel: string | null;
  channels: Channel[];
  connectionState: ConnectionState;
  isRefreshing: boolean;
  lastError: TunnelError | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
  onSelectChannel: (channel: string) => void;
}

function initialsFor(name: string) {
  return (name[0] ?? "?").toUpperCase();
}

export function Sidebar({
  activeChannel,
  channels,
  connectionState,
  isRefreshing,
  lastError,
  mobileOpen,
  onCloseMobile,
  onOpenSettings,
  onRefresh,
  onSelectChannel,
}: SidebarProps) {
  const overlayClass = mobileOpen ? "sidebar-overlay sidebar-overlay--open" : "sidebar-overlay";
  const shellClass = mobileOpen ? "sidebar-shell sidebar-shell--open" : "sidebar-shell";

  return (
    <>
      <button
        aria-label="Close channel navigation"
        className={overlayClass}
        onClick={onCloseMobile}
        type="button"
      />
      <aside className={shellClass}>
        <header className="sidebar-brand">
          <div>
            <p className="eyebrow">DNS Reader</p>
            <h1>Badude</h1>
            <p className="brand-copy">Private channel reading over the tunnel.</p>
          </div>
          <div className="sidebar-actions">
            <button
              aria-label="Refresh channels"
              className="icon-button"
              disabled={isRefreshing}
              onClick={onRefresh}
              type="button"
            >
              &#x21bb;
            </button>
            <button
              aria-label="Open settings"
              className="icon-button"
              onClick={onOpenSettings}
              type="button"
            >
              &#9881;
            </button>
          </div>
        </header>

        <div className="sidebar-health">
          <span className={`health-dot health-dot--${connectionState}`} />
          <span className="sidebar-health__label">
            {connectionState === "connected" && "Tunnel healthy"}
            {connectionState === "connecting" && "Testing tunnel"}
            {connectionState === "degraded" && "Connection degraded"}
            {connectionState === "error" && "Connection failed"}
            {connectionState === "unconfigured" && "Configuration needed"}
          </span>
        </div>

        <nav aria-label="Channels" className="channel-list">
          {channels.length === 0 ? (
            <div className="channel-empty">
              <p>No channels cached yet.</p>
              <p>Save your tunnel settings, then refresh the reader.</p>
            </div>
          ) : (
            channels.map((channel) => {
              const active = channel.name === activeChannel;
              return (
                <button
                  className={active ? "channel-card channel-card--active" : "channel-card"}
                  key={channel.name}
                  onClick={() => {
                    onSelectChannel(channel.name);
                    onCloseMobile();
                  }}
                  type="button"
                >
                  <span className="channel-card__avatar">{initialsFor(channel.display)}</span>
                  <span className="channel-card__copy">
                    <span className="channel-card__title" dir="auto">
                      {channel.display}
                    </span>
                    <span className="channel-card__meta">@{channel.name}</span>
                  </span>
                  <span className="channel-card__count">{channel.count}</span>
                </button>
              );
            })
          )}
        </nav>

        <footer className="sidebar-footer">
          <p>Reader-first layout. Text-first rendering. Mobile-ready shell.</p>
          {lastError ? (
            <p className="sidebar-footer__error">
              {lastError.phase ? `${lastError.phase}: ` : ""}
              {lastError.message}
            </p>
          ) : null}
        </footer>
      </aside>
    </>
  );
}
