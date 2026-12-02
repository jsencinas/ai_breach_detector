// UI strings via the WebExtension i18n API (_locales/<lang>/messages.json).
// Spanish is the default locale and the fallback outside an extension context.
import { ext } from "./api.ts";
import es from "./_locales/es/messages.json" with { type: "json" };

export type MessageKey = keyof typeof es;

export function t(key: MessageKey): string {
  return ext?.i18n.getMessage(key) || es[key].message;
}

export function uiLanguage(): string {
  return ext?.i18n.getUILanguage() ?? "es";
}
