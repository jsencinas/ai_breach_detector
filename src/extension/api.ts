// Minimal typing for the WebExtension APIs we use. Firefox exposes promise-based
// `browser.*`; Chrome/Edge expose `chrome.*` (promise-based in MV3). Add members
// here only when they're used, and check they exist in both browsers.

export interface ExtensionApi {
  i18n: {
    getMessage(name: string, substitutions?: string | string[]): string;
    getUILanguage(): string;
  };
  runtime?: {
    getURL(path: string): string;
  };
  storage?: {
    local: {
      get(keys?: string | string[] | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    };
    onChanged: {
      addListener(cb: (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, area: string) => void): void;
    };
  };
  permissions?: {
    contains(p: { origins: string[] }): Promise<boolean>;
    request(p: { origins: string[] }): Promise<boolean>;
  };
}

const g = globalThis as { browser?: ExtensionApi; chrome?: Partial<ExtensionApi> };

/** `undefined` outside an extension context (e.g. the local test fixture). */
export const ext: ExtensionApi | undefined = g.browser ?? (g.chrome?.i18n ? (g.chrome as ExtensionApi) : undefined);
