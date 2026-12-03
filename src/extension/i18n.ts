// UI strings via the WebExtension i18n API (_locales/<lang>/messages.json).
// Spanish is the default locale and the fallback outside an extension context.
import { ext } from "./api.ts";
import es from "./_locales/es/messages.json" with { type: "json" };

export type MessageKey = keyof typeof es;

interface Entry {
  message: string;
  placeholders?: Record<string, { content: string }>;
}

/** Fallback substitution, same rules as chrome.i18n: $NAME$ -> placeholder content "$n" -> subs[n-1]. */
function substitute(entry: Entry, subs: readonly string[]): string {
  return entry.message.replace(/\$([A-Za-z0-9_]+)\$/g, (m, name: string) => {
    const content = entry.placeholders?.[name.toLowerCase()]?.content ?? "";
    const n = /^\$(\d)$/.exec(content)?.[1];
    return n ? (subs[Number(n) - 1] ?? "") : m;
  });
}

export function t(key: MessageKey, ...subs: string[]): string {
  return ext?.i18n.getMessage(key, subs) || substitute(es[key] as Entry, subs);
}

export function uiLanguage(): string {
  return ext?.i18n.getUILanguage() ?? "es";
}

export const isSpanish = (): boolean => uiLanguage().startsWith("es");

/** How a data type reads after a count: "RFC", "CLABE"... unchanged; cards are words ("1 tarjeta", "2 cards"). */
export function typeLabel(type: import("../engine/index.ts").DataType, n: number): string {
  return type === "CARD" ? t(n === 1 ? "typeCardOne" : "typeCardMany") : type;
}
