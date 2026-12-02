// Toolbar popup: where the guard is active, and a way to (re)grant site access.
// Firefox may leave MV3 host permissions ungranted, and Chrome users can withhold
// them; both are fixed through permissions.request from this user gesture.
import { ext } from "../api.ts";
import { t, uiLanguage, type MessageKey } from "../i18n.ts";
import { SITES } from "../sites.ts";
import { getSettings } from "../store.ts";

const patternsFor = (hosts: readonly string[]): string[] => hosts.map((h) => `https://${h}/*`);

async function hasAccess(hosts: readonly string[]): Promise<boolean> {
  return (await ext?.permissions?.contains({ origins: patternsFor(hosts) })) ?? true;
}

async function render(): Promise<void> {
  document.documentElement.lang = uiLanguage().startsWith("es") ? "es" : "en";
  for (const node of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    node.textContent = t(node.dataset["i18n"] as MessageKey);
  }
  document.title = t("extName");

  const list = document.getElementById("sites")!;
  list.replaceChildren();
  let missing = false;
  for (const site of SITES) {
    const ok = await hasAccess(site.hosts);
    missing ||= !ok;
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = site.name;
    const state = document.createElement("span");
    state.className = ok ? "state" : "state off";
    state.textContent = t(ok ? "popupSiteOn" : "popupSiteOff");
    li.append(name, state);
    list.append(li);
  }
  document.getElementById("missing")!.hidden = !missing;
  const { mode } = await getSettings();
  document.getElementById("mode")!.textContent = t("popupMode", t(mode === "monitor" ? "modeMonitor" : "modeWarn"));
}

document.getElementById("grant")!.addEventListener("click", () => {
  void ext?.permissions?.request({ origins: SITES.flatMap((s) => patternsFor(s.hosts)) }).then(render);
});

void render();
