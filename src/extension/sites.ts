// Supported chatbot sites. Single source of truth for host_permissions,
// content-script matches and DOM selectors.
//
// Selectors are best guesses and WILL break when the sites change their UI.
// The network hook (main-world.ts) is the safety net when they do.

export interface Site {
  readonly id: string;
  readonly name: string;
  readonly hosts: readonly string[];
  /** Message composer (textarea or contenteditable), most specific first. */
  readonly composer: readonly string[];
  /** Send button, most specific first. */
  readonly send: readonly string[];
  /** Other hosts the page sends chat messages to (inspected by the network hook). */
  readonly apiHosts?: readonly string[];
}

export const SITES: readonly Site[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    hosts: ["chatgpt.com", "chat.openai.com"],
    // Verified 2026-12-01 (signed out): plain <textarea name="prompt">, submit button labelled "Send message".
    composer: ['textarea[name="prompt"]', "#prompt-textarea", 'div.ProseMirror[contenteditable="true"]'],
    send: ['button[type="submit"][aria-label="Send message"]', 'button[data-testid="send-button"]', "#composer-submit-button"],
  },
  {
    id: "claude",
    name: "Claude",
    hosts: ["claude.ai"],
    composer: ['div.ProseMirror[contenteditable="true"]'],
    send: ['button[aria-label="Send message"]', 'button[aria-label="Send Message"]', 'button[aria-label="Enviar mensaje"]'],
  },
  {
    id: "gemini",
    name: "Gemini",
    hosts: ["gemini.google.com"],
    composer: ['rich-textarea .ql-editor', 'div.ql-editor[contenteditable="true"]'],
    send: ['button[aria-label="Send message"]', 'button[aria-label="Enviar mensaje"]', "button.send-button"],
    // Verified 2026-12-01: chat messages go as XHR to this host, base64 protobuf inside a form field.
    apiHosts: ["geminiweb-pa.clients6.google.com"],
  },
  {
    id: "copilot",
    name: "Copilot",
    // 2026-12-01: copilot.microsoft.com redirects to copilot.com and requires sign-in.
    // Selectors below are unverified on copilot.com.
    hosts: ["copilot.com", "copilot.microsoft.com"],
    composer: ["textarea#userInput"],
    send: ['button[data-testid="submit-button"]', 'button[aria-label="Submit message"]', 'button[aria-label="Enviar mensaje"]'],
  },
];

/** Fallback selectors, tried after the site-specific ones (and alone on unknown hosts). */
export const GENERIC_SITE: Site = {
  id: "generic",
  name: "",
  hosts: [],
  composer: ["textarea", '[contenteditable="true"]'],
  send: ['button[type="submit"]', 'button[aria-label*="send" i]', 'button[aria-label*="enviar" i]'],
};

export function siteFor(hostname: string): Site {
  return SITES.find((s) => s.hosts.includes(hostname)) ?? GENERIC_SITE;
}

/** Match patterns for manifests and the permissions API. */
export function matchPatterns(): string[] {
  return SITES.flatMap((s) => s.hosts.map((h) => `https://${h}/*`));
}
