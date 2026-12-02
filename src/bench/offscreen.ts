// Offscreen document (Chrome/Edge inference host): runs one benchmark per message.
import { runBench, type RunConfig } from "./runner.ts";

declare const chrome: {
  runtime: {
    getURL(p: string): string;
    onMessage: { addListener(cb: (m: { target?: string; config?: RunConfig }, s: unknown, reply: (r: unknown) => void) => boolean | void): void };
  };
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.target !== "bench-offscreen" || !msg.config) return;
  runBench(chrome.runtime.getURL("/"), msg.config, "offscreen")
    .then(reply)
    .catch((e: unknown) => reply({ config: msg.config, error: String((e as Error)?.stack ?? e) }));
  return true; // async reply
});
