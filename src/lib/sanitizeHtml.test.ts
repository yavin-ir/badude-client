import { sanitizeHtml } from "./sanitizeHtml";

describe("sanitizeHtml", () => {
  it("keeps the supported formatting subset", () => {
    const input = '<strong>Hello</strong> <a href="https://example.com">link</a>';
    const output = sanitizeHtml(input);

    expect(output).toContain("<strong>Hello</strong>");
    expect(output).toContain('href="https://example.com"');
    expect(output).toContain('target="_blank"');
  });

  it("drops script tags and unsafe hrefs", () => {
    const input = '<script>alert(1)</script><a href="javascript:alert(1)">bad</a>';
    const output = sanitizeHtml(input);

    expect(output).not.toContain("script");
    expect(output).not.toContain("javascript:");
    expect(output).toContain("<a>bad</a>");
  });
});
