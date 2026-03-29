import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "./App";

const api = vi.hoisted(() => ({
  exportSettings: vi.fn(),
  getSettings: vi.fn(),
  importSettings: vi.fn(),
  listChannels: vi.fn(),
  listMessages: vi.fn(),
  openExternal: vi.fn(),
  saveSettings: vi.fn(),
  testConnection: vi.fn(),
}));

vi.mock("./lib/tauri", () => api);

describe("App", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("renders the empty state when the client is not configured", async () => {
    api.getSettings.mockResolvedValue({
      server: "",
      port: 5553,
      domain: "",
      dnsResolver: "",
      dnsResolverPort: 53,
      configured: false,
      hasSecret: false,
    });

    render(<App />);

    expect(await screen.findByText("Choose a feed from the left rail.")).toBeInTheDocument();
    expect(screen.getByText("Configuration needed")).toBeInTheDocument();
  });

  it("loads channels and messages for a configured client", async () => {
    api.getSettings.mockResolvedValue({
      server: "1.1.1.1",
      port: 5553,
      domain: "example.com",
      dnsResolver: "",
      dnsResolverPort: 53,
      configured: true,
      hasSecret: true,
    });
    api.testConnection.mockResolvedValue({ status: "ok" });
    api.listChannels.mockResolvedValue({
      channels: [{ name: "telegram", display: "Telegram News", count: 20 }],
    });
    api.listMessages.mockResolvedValue({
      messages: [
        {
          id: 99,
          html: "<strong>Signal update.</strong> Reader-first client is live.",
          date: "2026-03-28T12:00:00+00:00",
          views: "12K",
          author: "Telegram News",
        },
      ],
    });
    api.openExternal.mockResolvedValue(true);

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Telegram News" })).toBeInTheDocument();
    expect(await screen.findByText("Signal update.")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Signal update."));
    await waitFor(() => {
      expect(api.openExternal).not.toHaveBeenCalled();
    });
  });

  it("keeps messages isolated to the selected channel", async () => {
    api.getSettings.mockResolvedValue({
      server: "1.1.1.1",
      port: 5553,
      domain: "example.com",
      dnsResolver: "",
      dnsResolverPort: 53,
      configured: true,
      hasSecret: true,
    });
    api.testConnection.mockResolvedValue({ status: "ok" });
    api.listChannels.mockResolvedValue({
      channels: [
        { name: "alpha", display: "Alpha Desk", count: 12 },
        { name: "beta", display: "Beta Wire", count: 8 },
      ],
    });
    api.listMessages.mockImplementation(async (channel: string) => ({
      messages:
        channel === "alpha"
          ? [
              {
                id: 41,
                html: "<p>Alpha dispatch.</p>",
                date: "2026-03-28T12:00:00+00:00",
                views: "12K",
                author: "Alpha Desk",
              },
            ]
          : [
              {
                id: 18,
                html: "<p>Beta bulletin.</p>",
                date: "2026-03-28T13:00:00+00:00",
                views: "8K",
                author: "Beta Wire",
              },
            ],
    }));

    render(<App />);

    expect(await screen.findByText("Alpha dispatch.")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Beta Wire"));

    expect(await screen.findByText("Beta bulletin.")).toBeInTheDocument();
    expect(screen.queryByText("Alpha dispatch.")).not.toBeInTheDocument();
    expect(api.listMessages).toHaveBeenCalledWith("alpha", undefined, 12);
    expect(api.listMessages).toHaveBeenCalledWith("beta", undefined, 12);
  });

  it("replaces contaminated cached messages when switching channels", async () => {
    localStorage.setItem(
      "badude.reader.cache.v4",
      JSON.stringify({
        scope: "example.com|1.1.1.1|5553||53",
        activeChannel: "alpha",
        channels: [
          { name: "alpha", display: "Alpha Desk", count: 12 },
          { name: "beta", display: "Beta Wire", count: 8 },
        ],
        channelStore: {
          alpha: {
            messages: [
              {
                id: 41,
                html: "<p>Alpha dispatch.</p>",
                date: "2026-03-28T12:00:00+00:00",
                views: "12K",
                author: "Alpha Desk",
              },
            ],
            hasMore: false,
            loadState: "ready",
          },
          beta: {
            messages: [
              {
                id: 41,
                html: "<p>Alpha dispatch.</p>",
                date: "2026-03-28T12:00:00+00:00",
                views: "12K",
                author: "Alpha Desk",
              },
            ],
            hasMore: false,
            loadState: "ready",
          },
        },
      }),
    );

    api.getSettings.mockResolvedValue({
      server: "1.1.1.1",
      port: 5553,
      domain: "example.com",
      dnsResolver: "",
      dnsResolverPort: 53,
      configured: true,
      hasSecret: true,
    });
    api.testConnection.mockResolvedValue({ status: "ok" });
    api.listChannels.mockResolvedValue({
      channels: [
        { name: "alpha", display: "Alpha Desk", count: 12 },
        { name: "beta", display: "Beta Wire", count: 8 },
      ],
    });
    api.listMessages.mockImplementation(async (channel: string) => ({
      messages:
        channel === "alpha"
          ? [
              {
                id: 41,
                html: "<p>Alpha dispatch.</p>",
                date: "2026-03-28T12:00:00+00:00",
                views: "12K",
                author: "Alpha Desk",
              },
            ]
          : [
              {
                id: 18,
                html: "<p>Beta bulletin.</p>",
                date: "2026-03-28T13:00:00+00:00",
                views: "8K",
                author: "Beta Wire",
              },
            ],
    }));

    render(<App />);

    expect(await screen.findByText("Alpha dispatch.")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Beta Wire"));

    expect(await screen.findByText("Beta bulletin.")).toBeInTheDocument();
    expect(screen.queryByText("Alpha dispatch.")).not.toBeInTheDocument();
    expect(api.listMessages).toHaveBeenLastCalledWith("beta", undefined, 12);
  });
});
