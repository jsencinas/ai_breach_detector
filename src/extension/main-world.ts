// Network hook (MAIN world, document_start): the safety net behind the DOM layer.
// Wraps fetch, XMLHttpRequest and WebSocket so that a request to the chatbot's own
// host that still carries unapproved personal data is held until the user decides.
//
// - Requests with nothing to flag go through synchronously and untouched.
// - The decision UI lives in the isolated content script (bridge.ts).
// - Fail-open: if the content script doesn't answer within 1.5 s (e.g. the
//   extension was reloaded), the request is sent unchanged, so the chatbot keeps working.
import { AckSet, type Decision } from "./guard.ts";
import { inspect, isInspectable, type Body, type Inspection } from "./network-guard.ts";
import { onBridge, post } from "./bridge.ts";
import { siteFor } from "./sites.ts";

const apiHosts = siteFor(location.hostname).apiHosts ?? [];

const ack = new AckSet();
const waiting = new Map<string, { received: boolean; resolve: (d: Decision | "pass") => void }>();

onBridge((m) => {
  if (m.kind === "ack") ack.add(m.keys);
  else if (m.kind === "guard-received") {
    const w = waiting.get(m.id);
    if (w) w.received = true;
  } else if (m.kind === "guard-response") {
    waiting.get(m.id)?.resolve(m.decision);
    waiting.delete(m.id);
  }
});

type Outcome = { action: "pass" } | { action: "block" } | { action: "replace"; body: Body };

function decide(insp: Inspection): Promise<Outcome> {
  const id = crypto.randomUUID();
  return new Promise<Decision | "pass">((resolve) => {
    waiting.set(id, { received: false, resolve });
    post({ kind: "guard-request", id, level: insp.risk.level, counts: insp.counts, keys: [...insp.keys] });
    setTimeout(() => {
      if (waiting.get(id)?.received === false) {
        waiting.delete(id);
        console.warn("[AI Guard] No answer from the extension; request sent unchanged.");
        resolve("send");
      }
    }, 1500);
  }).then((d): Outcome => {
    if (d === "cancel") return { action: "block" };
    if (d === "pass") return { action: "pass" }; // not an approval: the values aren't remembered
    if (d === "send") {
      ack.add(insp.keys);
      return { action: "pass" };
    }
    return { action: "replace", body: insp.mask() };
  });
}

const inspectable = (method: string, url: string | URL): boolean => {
  try {
    return isInspectable(method, new URL(url, location.href), location.hostname, apiHosts);
  } catch {
    return false;
  }
};

// ---- fetch -------------------------------------------------------------------

const nativeFetch = window.fetch;

async function guardedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const isRequest = input instanceof Request;
  const method = init?.method ?? (isRequest ? input.method : "GET");
  const url = isRequest ? input.url : input instanceof URL ? input : String(input);
  if (!inspectable(method, url)) return nativeFetch.call(window, input, init);

  let body: unknown = init?.body;
  const headers = new Headers(init?.headers ?? (isRequest ? input.headers : undefined));
  let fromRequest = false;
  if (body == null && isRequest && !input.bodyUsed && input.body) {
    body = await input.clone().text();
    fromRequest = true;
  }
  const insp = inspect(body, headers.get("content-type"), ack);
  if (!insp) return nativeFetch.call(window, input, init);

  const outcome = await decide(insp);
  if (outcome.action === "pass") return nativeFetch.call(window, input, init);
  if (outcome.action === "block") throw new TypeError("Blocked by AI Guard");
  return fromRequest
    ? nativeFetch.call(window, new Request(input as Request, { body: outcome.body }))
    : nativeFetch.call(window, input, { ...init, body: outcome.body });
}

window.fetch = function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return guardedFetch(input, init);
};

// ---- XMLHttpRequest ----------------------------------------------------------

const xhrMeta = new WeakMap<XMLHttpRequest, { method: string; url: string; contentType: string | null }>();
const xhr = XMLHttpRequest.prototype;
const nativeOpen = xhr.open as (this: XMLHttpRequest, ...args: unknown[]) => void;
const nativeSetHeader = xhr.setRequestHeader;
const nativeSend = xhr.send;

xhr.open = function open(this: XMLHttpRequest, ...args: unknown[]): void {
  xhrMeta.set(this, { method: String(args[0]), url: String(args[1]), contentType: null });
  nativeOpen.apply(this, args);
} as typeof xhr.open;

xhr.setRequestHeader = function setRequestHeader(this: XMLHttpRequest, name: string, value: string): void {
  const meta = xhrMeta.get(this);
  if (meta && name.toLowerCase() === "content-type") meta.contentType = value;
  nativeSetHeader.call(this, name, value);
};

xhr.send = function send(this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null): void {
  const meta = xhrMeta.get(this);
  const insp = meta && inspectable(meta.method, meta.url) ? inspect(body, meta.contentType, ack) : null;
  if (!insp) return nativeSend.call(this, body);
  void decide(insp).then((o) => {
    if (o.action === "pass") nativeSend.call(this, body);
    else if (o.action === "replace") nativeSend.call(this, o.body);
    else {
      this.dispatchEvent(new ProgressEvent("error"));
      this.dispatchEvent(new ProgressEvent("loadend"));
    }
  });
};

// ---- WebSocket (some chat UIs send messages over a socket) -------------------

const nativeWsSend = WebSocket.prototype.send;

WebSocket.prototype.send = function send(this: WebSocket, data: Parameters<WebSocket["send"]>[0]): void {
  const insp = typeof data === "string" && inspectable("POST", this.url.replace(/^ws/, "http")) ? inspect(data, null, ack) : null;
  if (!insp) return nativeWsSend.call(this, data);
  // Held messages may be overtaken by later ones; acceptable for a rare, user-visible event.
  void decide(insp).then((o) => {
    if (o.action === "pass") nativeWsSend.call(this, data);
    else if (o.action === "replace") nativeWsSend.call(this, String(o.body));
  });
};
