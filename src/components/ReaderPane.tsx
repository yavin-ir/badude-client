import { useLayoutEffect, useMemo, useRef } from "react";
import { formatDividerLabel, formatHeaderTimestamp } from "../lib/date";
import { sanitizeHtml } from "../lib/sanitizeHtml";
import type {
  Channel,
  ChannelMessage,
  ConnectionState,
  MessageLoadState,
  TunnelError,
} from "../lib/types";

interface ReaderPaneProps {
  activeChannel: Channel | null;
  connectionState: ConnectionState;
  hasMore: boolean;
  isMobileNavOpen: boolean;
  lastError: TunnelError | null;
  loadState: MessageLoadState;
  messages: ChannelMessage[];
  onLoadOlder: () => void;
  onOpenExternal: (url: string) => void;
  onOpenNavigation: () => void;
  onOpenSettings: () => void;
  onRetry: () => void;
}

function formatViews(views: string) {
  return views ? `${views} views` : "No view data";
}

function normalizedLabel(value: string) {
  return value
    .trim()
    .replace(/^@/, "")
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

function stripMarkup(input: string) {
  return input
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .trim();
}

function resolveMessageDirection(input: string): "ltr" | "rtl" | "auto" {
  const plainText = stripMarkup(input);
  const rtlCount =
    plainText.match(/[\u0590-\u05ff\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/g)
      ?.length ?? 0;
  const ltrCount = plainText.match(/[A-Za-z]/g)?.length ?? 0;

  if (rtlCount > 0 && ltrCount === 0) {
    return "rtl";
  }

  if (ltrCount > 0 && rtlCount === 0) {
    return "ltr";
  }

  if (rtlCount === 0 && ltrCount === 0) {
    return "auto";
  }

  return "auto";
}

function isSameChannelAuthor(author: string, channel: Channel) {
  const normalizedAuthor = normalizedLabel(author);
  return (
    normalizedAuthor === normalizedLabel(channel.display) ||
    normalizedAuthor === normalizedLabel(channel.name)
  );
}

export function ReaderPane({
  activeChannel,
  connectionState,
  hasMore,
  isMobileNavOpen,
  lastError,
  loadState,
  messages,
  onLoadOlder,
  onOpenExternal,
  onOpenNavigation,
  onOpenSettings,
  onRetry,
}: ReaderPaneProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const initializedChannelsRef = useRef<Set<string>>(new Set());
  const pendingOlderLoadRef = useRef<{
    channel: string;
    scrollHeight: number;
    scrollTop: number;
  } | null>(null);

  const previousChannelRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    const scrollElement = scrollRef.current;
    if (!scrollElement) {
      return;
    }

    if (!activeChannel) {
      scrollElement.scrollTop = 0;
      pendingOlderLoadRef.current = null;
      previousChannelRef.current = null;
      return;
    }

    const channelChanged = previousChannelRef.current !== activeChannel.name;

    if (pendingOlderLoadRef.current?.channel !== activeChannel.name) {
      pendingOlderLoadRef.current = null;
    }

    if (channelChanged) {
      previousChannelRef.current = activeChannel.name;
      if (messages.length > 0) {
        scrollElement.scrollTop = scrollElement.scrollHeight;
      } else {
        scrollElement.scrollTop = 0;
      }
      return;
    }

    if (
      messages.length > 0 &&
      loadState === "ready" &&
      !initializedChannelsRef.current.has(activeChannel.name)
    ) {
      scrollElement.scrollTop = scrollElement.scrollHeight;
      initializedChannelsRef.current.add(activeChannel.name);
    }
  }, [activeChannel?.name, loadState, messages.length]);

  useLayoutEffect(() => {
    const scrollElement = scrollRef.current;
    const pendingOlderLoad = pendingOlderLoadRef.current;
    if (
      !scrollElement ||
      !activeChannel ||
      !pendingOlderLoad ||
      pendingOlderLoad.channel !== activeChannel.name ||
      loadState === "loading"
    ) {
      return;
    }

    const heightDelta = scrollElement.scrollHeight - pendingOlderLoad.scrollHeight;
    scrollElement.scrollTop = pendingOlderLoad.scrollTop + heightDelta;
    pendingOlderLoadRef.current = null;
  }, [activeChannel?.name, loadState, messages.length]);

  const groupedMessages = useMemo(() => {
    const groups: Array<
      {
        label: string;
        messages: Array<
          ChannelMessage & {
            direction: "ltr" | "rtl" | "auto";
            safeHtml: string;
          }
        >;
      }
    > = [];

    for (const message of [...messages].reverse()) {
      const safeHtml = sanitizeHtml(message.html);
      const preparedMessage = {
        ...message,
        safeHtml,
        direction: resolveMessageDirection(safeHtml),
      };
      const label = formatDividerLabel(message.date);
      const lastGroup = groups[groups.length - 1];
      if (!lastGroup || lastGroup.label !== label) {
        groups.push({ label, messages: [preparedMessage] });
      } else {
        lastGroup.messages.push(preparedMessage);
      }
    }

    return groups;
  }, [messages]);

  return (
    <section className="reader-shell">
      <header className="reader-header">
        <div className="reader-header__actions reader-header__actions--mobile">
          <button
            aria-label="Open channel navigation"
            className="icon-button"
            onClick={onOpenNavigation}
            type="button"
          >
            &#9776;
          </button>
        </div>
        <div className="reader-header__copy">
          <p className="eyebrow">Reader Feed</p>
          <h2 dir="auto">{activeChannel?.display ?? "Select a channel"}</h2>
          <p className="reader-header__meta">
            {activeChannel ? `@${activeChannel.name}` : "No channel selected"}
          </p>
        </div>
        <div className="reader-header__actions">
          <span className={`status-pill status-pill--${connectionState}`}>
            {connectionState}
          </span>
          <button
            aria-label="Open tunnel settings"
            className="icon-button"
            onClick={onOpenSettings}
            type="button"
          >
            &#9881;
          </button>
        </div>
      </header>

      <div
        className={isMobileNavOpen ? "reader-body reader-body--nav-open" : "reader-body"}
        onScroll={(event) => {
          if (!activeChannel) {
            return;
          }

          const scrollElement = event.currentTarget;

          if (
            hasMore &&
            loadState !== "loading" &&
            scrollElement.scrollTop <= 180 &&
            !pendingOlderLoadRef.current
          ) {
            pendingOlderLoadRef.current = {
              channel: activeChannel.name,
              scrollHeight: scrollElement.scrollHeight,
              scrollTop: scrollElement.scrollTop,
            };
            onLoadOlder();
          }
        }}
        ref={scrollRef}
      >
        {!activeChannel ? (
          <div className="empty-panel">
            <p className="eyebrow">No Channel Selected</p>
            <h3>Choose a feed from the left rail.</h3>
            <p>
              The new reader is built for long-form channel posts, slower tunnel
              connections, and better context around each message.
            </p>
          </div>
        ) : (
          <div className="reader-column">
            {hasMore || loadState === "loading" ? (
              <div className="reader-history">
                <div className="reader-history__status">
                  {loadState === "loading"
                    ? "Loading earlier messages…"
                    : "Scroll upward for older messages"}
                </div>
              </div>
            ) : null}

            {groupedMessages.length === 0 && loadState === "loading" ? (
              <div className="skeleton-stack" aria-hidden="true">
                <div className="message-skeleton-card message-skeleton-card--hero">
                  <div className="message-skeleton-card__topline">
                    <div className="message-skeleton-card__meta">
                      <span className="message-skeleton-pill message-skeleton-pill--channel" />
                      <span className="message-skeleton-pill message-skeleton-pill--handle" />
                      <span className="message-skeleton-pill message-skeleton-pill--source" />
                    </div>
                    <div className="message-skeleton-card__side">
                      <span className="message-skeleton-pill message-skeleton-pill--metrics" />
                      <span className="message-skeleton-pill message-skeleton-pill--id" />
                    </div>
                  </div>
                  <span className="message-skeleton-pill message-skeleton-pill--time" />
                  <div className="message-skeleton-card__body">
                    <span className="message-skeleton-line message-skeleton-line--wide" />
                    <span className="message-skeleton-line message-skeleton-line--medium" />
                    <span className="message-skeleton-line message-skeleton-line--narrow" />
                  </div>
                </div>
                <div className="message-skeleton-card">
                  <div className="message-skeleton-card__topline">
                    <div className="message-skeleton-card__meta">
                      <span className="message-skeleton-pill message-skeleton-pill--channel" />
                      <span className="message-skeleton-pill message-skeleton-pill--handle" />
                      <span className="message-skeleton-pill message-skeleton-pill--time" />
                    </div>
                    <div className="message-skeleton-card__side">
                      <span className="message-skeleton-pill message-skeleton-pill--metrics" />
                      <span className="message-skeleton-pill message-skeleton-pill--id" />
                    </div>
                  </div>
                  <div className="message-skeleton-card__body">
                    <span className="message-skeleton-line message-skeleton-line--medium" />
                    <span className="message-skeleton-line message-skeleton-line--full" />
                    <span className="message-skeleton-line message-skeleton-line--short" />
                  </div>
                </div>
                <div className="message-skeleton-card message-skeleton-card--compact">
                  <div className="message-skeleton-card__topline">
                    <div className="message-skeleton-card__meta">
                      <span className="message-skeleton-pill message-skeleton-pill--channel" />
                      <span className="message-skeleton-pill message-skeleton-pill--handle" />
                      <span className="message-skeleton-pill message-skeleton-pill--time" />
                    </div>
                    <div className="message-skeleton-card__side">
                      <span className="message-skeleton-pill message-skeleton-pill--metrics" />
                      <span className="message-skeleton-pill message-skeleton-pill--id" />
                    </div>
                  </div>
                  <div className="message-skeleton-card__body">
                    <span className="message-skeleton-line message-skeleton-line--full" />
                    <span className="message-skeleton-line message-skeleton-line--compact" />
                  </div>
                </div>
              </div>
            ) : null}

            {groupedMessages.map((group) => (
              <section className="message-group" key={`${activeChannel.name}-${group.label}`}>
                <div className="group-divider">
                  <span>{group.label}</span>
                </div>
                {group.messages.map((message) => (
                  <article className="message-card" key={message.id}>
                    <div className="message-card__topline">
                      <div>
                        <div className="message-card__heading">
                          <div className="message-card__origin">
                            <p className="message-card__channel" dir="auto">
                              {activeChannel.display}
                            </p>
                            <p className="message-card__channel-handle">@{activeChannel.name}</p>
                          </div>
                          {message.author &&
                          !isSameChannelAuthor(message.author, activeChannel) ? (
                            <span className="message-card__source" dir="auto">
                              Source: {message.author}
                            </span>
                          ) : null}
                        </div>
                        <p className="message-card__time">
                          {formatHeaderTimestamp(message.date)}
                        </p>
                      </div>
                      <div className="message-card__metrics">
                        <span>{formatViews(message.views)}</span>
                        <span>#{message.id}</span>
                      </div>
                    </div>
                    <div
                      className={`message-card__body message-card__body--${message.direction}`}
                      dir={message.direction}
                      dangerouslySetInnerHTML={{
                        __html: message.safeHtml,
                      }}
                      onClick={(event) => {
                        const target = event.target as HTMLElement | null;
                        const link = target?.closest("a");
                        const href = link?.getAttribute("href");
                        if (href) {
                          event.preventDefault();
                          onOpenExternal(href);
                        }
                      }}
                    />
                  </article>
                ))}
              </section>
            ))}

            {loadState === "error" ? (
              <div className="reader-alert reader-alert--error">
                <div>
                  <p>Message load failed.</p>
                  <p>{lastError?.message ?? "The tunnel did not return a readable response."}</p>
                </div>
                <button className="secondary-button" onClick={onRetry} type="button">
                  Retry
                </button>
              </div>
            ) : null}

            {!hasMore && messages.length > 0 ? (
              <div className="reader-tail">
                <div className="reader-tail__status">You reached the oldest cached entries.</div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
