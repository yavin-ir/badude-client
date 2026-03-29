import type {
  ClientSettings,
  ConnectionState,
  SettingsInput,
  TunnelError,
} from "../lib/types";

interface SettingsDrawerProps {
  connectionState: ConnectionState;
  draft: SettingsInput;
  exportPayload: string;
  importPayload: string;
  isOpen: boolean;
  isSaving: boolean;
  lastError: TunnelError | null;
  persisted: ClientSettings;
  onClose: () => void;
  onDraftChange: (patch: Partial<SettingsInput>) => void;
  onExport: () => void;
  onImportPayloadChange: (value: string) => void;
  onImportSettings: () => void;
  onSave: () => void;
  onTest: () => void;
}

export function SettingsDrawer({
  connectionState,
  draft,
  exportPayload,
  importPayload,
  isOpen,
  isSaving,
  lastError,
  persisted,
  onClose,
  onDraftChange,
  onExport,
  onImportPayloadChange,
  onImportSettings,
  onSave,
  onTest,
}: SettingsDrawerProps) {
  return (
    <aside className={isOpen ? "settings-drawer settings-drawer--open" : "settings-drawer"}>
      <div className="settings-drawer__overlay" onClick={onClose} />
      <div className="settings-drawer__panel">
        <header className="settings-drawer__header">
          <div>
            <p className="eyebrow">Tunnel Controls</p>
            <h3>Reader Settings</h3>
          </div>
          <button
            aria-label="Close settings"
            className="icon-button"
            onClick={onClose}
            type="button"
          >
            &times;
          </button>
        </header>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <p className="eyebrow">Connection</p>
              <h4>{connectionState}</h4>
            </div>
            <span className={`status-pill status-pill--${connectionState}`}>
              {persisted.configured ? "stored" : "empty"}
            </span>
          </div>
          <p className="settings-card__hint">
            Stored profile: {persisted.domain || "No domain saved"} · secret{" "}
            {persisted.hasSecret ? "present" : "missing"}
          </p>
          {lastError ? (
            <p className="settings-card__error">
              {lastError.phase ? `${lastError.phase}: ` : ""}
              {lastError.message}
            </p>
          ) : (
            <p className="settings-card__hint">
              Use Test to validate the tunnel before saving a new profile.
            </p>
          )}
        </section>

        <section className="settings-card">
          <div className="settings-grid">
            <label className="field">
              <span>Server</span>
              <input
                onChange={(event) => onDraftChange({ server: event.target.value })}
                placeholder="1.2.3.4"
                type="text"
                value={draft.server}
              />
            </label>
            <label className="field field--compact">
              <span>Port</span>
              <input
                onChange={(event) =>
                  onDraftChange({ port: Number.parseInt(event.target.value, 10) || 5553 })
                }
                type="number"
                value={draft.port}
              />
            </label>
            <label className="field field--full">
              <span>Domain</span>
              <input
                onChange={(event) => onDraftChange({ domain: event.target.value })}
                placeholder="tunnel.example.com"
                type="text"
                value={draft.domain}
              />
            </label>
            <label className="field field--full">
              <span>Secret</span>
              <input
                onChange={(event) => onDraftChange({ secret: event.target.value })}
                placeholder={
                  persisted.hasSecret ? "Leave blank to keep the saved secret" : "Shared secret"
                }
                type="password"
                value={draft.secret ?? ""}
              />
            </label>
            <label className="field">
              <span>DNS Resolver</span>
              <input
                onChange={(event) => onDraftChange({ dnsResolver: event.target.value })}
                placeholder="Leave empty for direct mode"
                type="text"
                value={draft.dnsResolver}
              />
            </label>
            <label className="field field--compact">
              <span>Resolver Port</span>
              <input
                onChange={(event) =>
                  onDraftChange({
                    dnsResolverPort: Number.parseInt(event.target.value, 10) || 53,
                  })
                }
                type="number"
                value={draft.dnsResolverPort}
              />
            </label>
          </div>
          <div className="settings-actions">
            <button className="secondary-button" onClick={onTest} type="button">
              Test
            </button>
            <button className="primary-button" disabled={isSaving} onClick={onSave} type="button">
              {isSaving ? "Saving…" : "Save profile"}
            </button>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card__header">
            <div>
              <p className="eyebrow">Portability</p>
              <h4>Import / Export</h4>
            </div>
            <button className="secondary-button" onClick={onExport} type="button">
              Export
            </button>
          </div>
          <textarea
            className="settings-textarea"
            onChange={(event) => onImportPayloadChange(event.target.value)}
            placeholder="Paste an exported JSON profile here to import."
            value={importPayload || exportPayload}
          />
          <div className="settings-actions">
            <button className="primary-button" onClick={onImportSettings} type="button">
              Import profile
            </button>
          </div>
        </section>
      </div>
    </aside>
  );
}
