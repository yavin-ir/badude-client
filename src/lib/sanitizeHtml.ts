const SAFE_TAGS = new Set([
  "A",
  "B",
  "BR",
  "CODE",
  "DEL",
  "EM",
  "I",
  "PRE",
  "S",
  "STRONG",
  "U",
]);

const SAFE_PROTOCOLS = ["http://", "https://", "tg://"];

function sanitizeNode(node: Node, document: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return document.createTextNode(node.textContent ?? "");
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const element = node as HTMLElement;
  if (!SAFE_TAGS.has(element.tagName)) {
    const fragment = document.createDocumentFragment();
    for (const child of Array.from(element.childNodes)) {
      const sanitized = sanitizeNode(child, document);
      if (sanitized) {
        fragment.appendChild(sanitized);
      }
    }
    return fragment;
  }

  const next = document.createElement(element.tagName.toLowerCase());
  if (element.tagName === "A") {
    const href = element.getAttribute("href") ?? "";
    if (SAFE_PROTOCOLS.some((prefix) => href.startsWith(prefix))) {
      next.setAttribute("href", href);
      next.setAttribute("rel", "noopener noreferrer");
      next.setAttribute("target", "_blank");
    }
  }

  for (const child of Array.from(element.childNodes)) {
    const sanitized = sanitizeNode(child, document);
    if (sanitized) {
      next.appendChild(sanitized);
    }
  }

  return next;
}

export function sanitizeHtml(input: string): string {
  if (!input) {
    return "";
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<body>${input}</body>`, "text/html");
  const clean = parsed.implementation.createHTMLDocument("");
  const fragment = clean.createDocumentFragment();

  for (const child of Array.from(parsed.body.childNodes)) {
    const sanitized = sanitizeNode(child, clean);
    if (sanitized) {
      fragment.appendChild(sanitized);
    }
  }

  const container = clean.createElement("div");
  container.appendChild(fragment);
  return container.innerHTML;
}
