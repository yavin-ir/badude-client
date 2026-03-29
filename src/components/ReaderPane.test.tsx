import { fireEvent, render, screen } from "@testing-library/react";
import { ReaderPane } from "./ReaderPane";

describe("ReaderPane", () => {
  it("loads older messages when the reader is scrolled near the top", () => {
    const onLoadOlder = vi.fn();

    render(
      <ReaderPane
        activeChannel={{ name: "telegram", display: "Telegram", count: 2 }}
        connectionState="connected"
        hasMore
        isMobileNavOpen={false}
        lastError={null}
        loadState="ready"
        messages={[
          {
            id: 11,
            html: "<p>Latest message.</p>",
            date: "2026-03-29T10:00:00+00:00",
            views: "11K",
            author: "Telegram",
          },
          {
            id: 10,
            html: "<p>Older message.</p>",
            date: "2026-03-29T09:00:00+00:00",
            views: "10K",
            author: "Telegram",
          },
        ]}
        onLoadOlder={onLoadOlder}
        onOpenExternal={vi.fn()}
        onOpenNavigation={vi.fn()}
        onOpenSettings={vi.fn()}

        onRetry={vi.fn()}
      />,
    );

    const readerBody = screen
      .getByText("Latest message.")
      .closest(".reader-body") as HTMLDivElement | null;

    expect(readerBody).not.toBeNull();

    Object.defineProperty(readerBody, "scrollHeight", {
      configurable: true,
      value: 1200,
    });

    fireEvent.scroll(readerBody!, {
      target: {
        scrollTop: 36,
      },
    });

    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it("keeps the active channel as the primary label and shows forwarded authors separately", () => {
    render(
      <ReaderPane
        activeChannel={{ name: "telegram", display: "Telegram News", count: 2 }}
        connectionState="connected"
        hasMore={false}
        isMobileNavOpen={false}
        lastError={null}
        loadState="ready"
        messages={[
          {
            id: 472,
            html: "<p>API update.</p>",
            date: "2026-03-29T09:00:00+00:00",
            views: "1.2M",
            author: "Pavel Durov",
          },
        ]}
        onLoadOlder={vi.fn()}
        onOpenExternal={vi.fn()}
        onOpenNavigation={vi.fn()}
        onOpenSettings={vi.fn()}

        onRetry={vi.fn()}
      />,
    );

    expect(screen.getAllByText("Telegram News").length).toBeGreaterThan(0);
    expect(screen.getAllByText("@telegram").length).toBeGreaterThan(1);
    expect(screen.getByText("Source: Pavel Durov")).toBeInTheDocument();
  });

  it("assigns direction for persian, mixed, and english message bodies", () => {
    const { container } = render(
      <ReaderPane
        activeChannel={{ name: "telegram", display: "Telegram News", count: 3 }}
        connectionState="connected"
        hasMore={false}
        isMobileNavOpen={false}
        lastError={null}
        loadState="ready"
        messages={[
          {
            id: 3,
            html: "<p>Pure English update with API docs.</p>",
            date: "2026-03-29T11:00:00+00:00",
            views: "9K",
            author: "Telegram News",
          },
          {
            id: 2,
            html: "<p>نسخه جدید Telegram منتشر شد with API details.</p>",
            date: "2026-03-29T10:00:00+00:00",
            views: "8K",
            author: "Telegram News",
          },
          {
            id: 1,
            html: "<p>پیام کاملا فارسی برای تست راست به چپ</p>",
            date: "2026-03-29T09:00:00+00:00",
            views: "7K",
            author: "Telegram News",
          },
        ]}
        onLoadOlder={vi.fn()}
        onOpenExternal={vi.fn()}
        onOpenNavigation={vi.fn()}
        onOpenSettings={vi.fn()}

        onRetry={vi.fn()}
      />,
    );

    const englishBody = screen
      .getByText("Pure English update with API docs.")
      .closest(".message-card__body");
    const mixedBody = container.querySelector(
      '.message-card__body[dir="auto"]',
    ) as HTMLDivElement | null;
    const persianBody = screen
      .getByText("پیام کاملا فارسی برای تست راست به چپ")
      .closest(".message-card__body");

    expect(englishBody).toHaveAttribute("dir", "ltr");
    expect(mixedBody).not.toBeNull();
    expect(persianBody).toHaveAttribute("dir", "rtl");
  });
});
