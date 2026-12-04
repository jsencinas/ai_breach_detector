// Messages between the MAIN-world network hook and the isolated content script,
// sent with window.postMessage.
//
// Trust: the chatbot page shares the MAIN world and can read or forge these
// messages. That is acceptable: the page already has the text, and a page that
// wants to bypass the guard can always do so. The guard protects the user from
// mistakes, not from the site.
import type { Counts, Decision } from "./guard.ts";
import type { RiskLevel } from "../engine/index.ts";

export const CHANNEL = "ai-guard/v1";

export type BridgeMessage =
  // `keys`: normalized values found in the request (the page already has them; nothing leaves the browser).
  | { channel: typeof CHANNEL; kind: "guard-request"; id: string; level: RiskLevel; counts: Counts; keys: string[] }
  | { channel: typeof CHANNEL; kind: "guard-received"; id: string }
  // "pass": let this request through without remembering its values (the composer already judged them).
  | { channel: typeof CHANNEL; kind: "guard-response"; id: string; decision: Decision | "pass" }
  | { channel: typeof CHANNEL; kind: "ack"; keys: string[] };

type Payload = BridgeMessage extends infer M ? (M extends BridgeMessage ? Omit<M, "channel"> : never) : never;

export function post(message: Payload): void {
  window.postMessage({ channel: CHANNEL, ...message }, window.location.origin);
}

export function onBridge(handler: (m: BridgeMessage) => void): void {
  window.addEventListener("message", (e: MessageEvent) => {
    if (e.source !== window) return;
    const m = e.data as Partial<BridgeMessage> | null;
    if (m && typeof m === "object" && m.channel === CHANNEL) handler(m as BridgeMessage);
  });
}
