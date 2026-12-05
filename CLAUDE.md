# AI Guard (Guardia de IA)

A browser extension (Chrome, Edge and Firefox; Manifest V3) that detects **RFC, CURP and CLABE** (Mexican tax ID, population ID and bank account number) and **payment card numbers**, plus other personal data, in text a user pastes or sends to AI chatbots (ChatGPT, Claude, Gemini; Copilot was dropped on 2026-12-03 by user decision). Before the text is sent, it warns, masks or blocks. Detection must work in **English, Spanish and mixed-language text**.

This is a class project to build a startup. The deliverable is a product as complete as possible plus a **live demo**. The target market (Mexican SMBs: accounting firms, payroll/HR, clinics, real estate, notaries) is an **unvalidated hypothesis**, not a fact.

## Current status

- **Phase 1 rule engine: done** in `src/engine/` (TypeScript, strict, no runtime dependencies). It has CLABE/CURP/RFC validators, the official Banxico bank-code list, ES/EN context scoring, risk assessment and placeholder masking. Tests are in `test/`.
- **Phase 2 extension: built** (`src/extension/`). Paste and send interception with the warning sheet, a MAIN-world network hook (fetch, XHR, WebSocket), and a popup. Builds for Chrome/Edge and Firefox.
  - **Verified on live Gemini (2026-12-01, Chromium, unpacked extension, signed out):** Enter + Cancel blocks; send button + Mask sends only placeholders; the network hook alone (DOM layer bypassed) catches the message and masks it inside Gemini's binary body, and Gemini accepts it.
  - **Verified on live ChatGPT (2026-12-01, signed out):** Enter + Cancel blocks; send button + Mask sends placeholders; the network hook alone (synthetic submit) catches the message and masks it, and ChatGPT replied quoting `[CURP_1]`. Harmless messages still get replies with the extension on (the hook doesn't break streaming).
  - ChatGPT's signed-out page in the Playwright browser runs away (CPU, GBs of RAM) about a minute after a reply **with the extension disabled too**. It's not caused by AI Guard; don't chase it as our bug.
  - Like Gemini, ChatGPT draws the user's bubble locally, so it shows the original text even when only the masked text was sent.
  - **Paste verified on live Gemini (2026-12-02, headless Chromium, real Ctrl+V from the browser's own clipboard):** pasting `demo/nomina-demo.txt` shows the sheet with 5 RFC / 5 CURP / 5 CLABE; "Mask and paste" leaves only placeholders; Gemini answered the payroll question. The sheet follows the **browser's UI language** (`chrome.i18n`), not the page's: an English Chrome shows it in English.
  - ChatGPT shows headless browsers a bot check, so paste there needs a manual check in a normal browser.
  - **Live typing indicator (2026-12-03):** while the user types, a badge next to the composer shows what it holds ("1 CURP en tu mensaje") with a one-click "Enmascarar"; it never blocks, and the sheet on send stays the last check. Verified on the local fixture (textarea and contenteditable, light and dark) and on live Gemini (headless, typed text → badge → Mask leaves `[CURP_1]`). Hidden in monitor mode. Masks from the badge are recorded with layer `typing`.
  - **Full manual checklist on live Gemini (2026-12-03, headed Chromium, unpacked extension, signed out): 16/16.** Paste demo sheet → sheet (5/5/5) → mask → Gemini answered, no real IDs. Typing: no badge at 17 of 18 CURP chars, badge at 18, badge Mask → `[CURP_1]`. Enter + Cancel sends nothing. Send button + Mask: asked to echo the message, Gemini returned `Mi CLABE es [CLABE_1]` (it received only the placeholder). "Send anyway" doesn't prompt twice. No warning for a random 18-digit order number, an RFC next to "modelo", or plain text. Passing `--lang=es-MX` to Playwright's Chromium did not switch the extension UI to Spanish.
  - **File uploads (2026-12-03):** files attached with the file picker, dropped on the page or pasted are read and scanned in the content script before the site sees them (`src/extension/files/`, `uploads.ts`). Every readable format gets "Mask and attach" (a masked copy; the original file isn't touched): XLSX and DOCX are rewritten in place keeping formatting, text files keep their encoding, and a PDF is **redacted in place with MuPDF** (the IDs are removed from the page content and labels written where they were; the rest of the page is untouched; user decision 2026-12-03). If MuPDF can't do it (can't locate a value, fails to load, or the copy doesn't re-check clean), the copy falls back to a **new text-only PDF** (layout lost); files that can't be read (images, `.xls`/`.doc`, over 25 MB, damaged, password-protected) ask before attaching (user decision 2026-12-03). Verified on the local fixture (picker, drop, pasted image; the masked XLSX opens in LibreOffice with placeholders) and with the built extension on a routed `gemini.google.com` page (PDF via pdf.js, locked PDF, DOCX, XLSX), in Chromium and in **Firefox 161** (headless, temporary add-on installed over WebDriver BiDi; mask and attach of XLSX and CSV verified, the masked XLSX opens in LibreOffice). The user hit "damaged" for every XLSX/PDF in Firefox first; fixed: see `uploads.ts` and `pdf/` below. On live Gemini signed out, uploads are disabled ("Sign in to try tools"); the guard did catch a file set on Gemini's own file input, and signed in, Gemini accepts the replayed file (verified by the user, 2026-12-03).
  - **Verified on live Claude by the user (2026-12-03, signed in, Chrome/Edge and Firefox):** paste, typing and send warnings and masking; file uploads (the warning appears, Claude accepts the masked copy and answers seeing only labels like `[RFC_1]`).
  - **Everything verified by the user on every browser (2026-12-03):** paste, typing, send and file uploads on ChatGPT, Gemini and Claude, in Chrome, Edge and Firefox.
- **Card detection (2026-12-03, user request after a pasted debit card went unnoticed):** type `CARD` in the engine (`card.ts`: Luhn + network prefix and length), placeholder `[TARJETA_n]`, shown as "tarjeta(s)" / "card(s)" in the UI (`typeLabel` in `i18n.ts`), with a `CARD` column in the dashboard CSV. Covered by the evaluation set (330 card documents appended). Verified with the built extension on a routed `gemini.google.com` fixture page: paste → sheet "1 tarjeta" → `[TARJETA_1]`, typing badge, dashboard event (Chromium); typing badge, Enter → sheet → "Mask and send" sent `mi tarjeta [TARJETA_1]` (Firefox). Not yet checked on the live chatbots.
- Not yet in the repo: the Python prototype `validators.py`. It isn't needed: the TypeScript tests now cover every vector below.
- **Phase 3 dashboard: built** (local, monitor mode). `src/extension/dashboard/` is an extension page with a weekly report (tiles, daily bars, by type/site/action), recent events, CSV export and print. Events are metadata only, stored in `chrome.storage.local` (one key per event, 90-day / 5000-event retention). Verified on live Gemini (2026-12-01): warn mode records the action; monitor mode shows a short notice, sends unchanged, and records "monitored"; storage held no values.
- **Phase 4 step 1, model feasibility benchmark: done** (2026-12-02, `docs/model-benchmark.md`, dev-only build in `src/bench/`). Leading candidate: `Wismut/nym-pii-multilingual-small` `edge-int8` (≈120 MB download; short prompts < 50 ms; ≈ +300 MB RAM in Chrome, +600–800 MB in Firefox). Verdict: feasible only as an opt-in pack on machines with ≥ 8 GB. Open: training-data license (ai4privacy), a real evaluation set, memory reduction, chunking, real low-end/WebGPU/Firefox-extension measurements. Nothing model-related ships in the extension yet.
- **Evaluation set: built** (2026-12-02, `eval/`, generator in `src/eval/`). 1,050 synthetic ES/EN/mixed documents (the original 720 plus 330 card documents from their own random stream, 2026-12-03), 1,982 labelled IDs, 1,617 model-target spans, 322 documents with no personal data, 352 look-alike decoys. Results in `eval/results/`:
  - **Rules (after tuning, 2026-12-02):** 100% recall on well-formed RFC/CURP/CLABE and 100% prompt-level precision; documents without IDs that prompt: 0% (was 16.7%, all from look-alike order/batch/serial codes). Tuned on a dev set (seed 31415, `npm run eval:rules:dev`) with negative context words and a lower failed-checksum RFC score; see the tuning log in `eval/README.md` (same templates, so this is optimistic). CLABEs with a typo are never caught (by design: a failed CLABE checksum is discarded).
  - **Cards (2026-12-03):** 100% recall on well-formed cards (375), 99.5% prompt-level precision, no new false alarms on documents without IDs. The 2 false positives are mistyped 6xx-bank CLABEs that pass Luhn (reported as a card). Tuning added `referencia`, `folio`, `confirmación`, `IMEI`, `reference`, `confirmation` to the negative words (tuning log in `eval/README.md`).
  - **Model:** `nym-small-edge-int8` leads (with sanity filters, on the original 720 documents: PERSON 100/99.6, ADDRESS 79/82, ORG 89/74, EMAIL 94/100, PHONE 79/100 P/R; flags 1 of 211 documents with no personal data). **On the 1,050-document set with cards (2026-12-03) it does worse:** ADDRESS 72/82, ORG 71/74, EMAIL 96/100, PHONE 60/100; flags 5 of 322 documents with no personal data. It tags card numbers as PHONE (38 false positives) and words in card documents as ORG; the rules stay authoritative for cards, but a model pack would need filters for this. ALF-pii-nano is far weaker in Spanish.
- **Approved for the model pack (2026-12-02, not built yet):** the `offscreen` permission, `'wasm-unsafe-eval'` in the extension CSP, shipping Transformers.js in the extension, and an opt-in download of the model files from Hugging Face (model files down only; no user text up).
- Not started: a multi-user server dashboard (events stay on the device for now), the language-pack install flow, and fine-tuning.

## Commands

Requires Node ≥ 22.18 (runs `.ts` files natively). Dev dependencies: `typescript`, `esbuild`, `@huggingface/transformers` (Transformers.js; used **only** by the dev-only model benchmark, approved 2026-12-02) `pdfjs-dist` (pdf.js, Apache-2.0; approved 2026-12-03 for reading PDF uploads; bundled into `pdf-reader.js`, about 3.4 MB, loaded only when a PDF is attached) and `mupdf` (MuPDF, **AGPL-3.0**; approved 2026-12-03 with the license switch, for redacting PDFs in place; `pdf-redact.js` + `mupdf-wasm.wasm`, about 10.5 MB, loaded only when the user masks a PDF).

| Command | What it does |
|---|---|
| `npm install` | Install dev dependencies |
| `npm test` | Run all tests (`node --test`) |
| `npm run typecheck` | Strict type check: engine (`tsconfig.json`, no DOM) and extension (`tsconfig.extension.json`, DOM) |
| `npm run build` | Bundle the extension into `dist/chrome/` (also used for Edge) and `dist/firefox/`. `node scripts/build.ts firefox` builds one target. |
| `npm run check` | Typecheck + tests + build. Run before every commit. |
| `node scripts/models/fetch-nym.ts` | Download the nym-pii-multilingual-small ONNX variants (pinned commit) into `.models/` (gitignored). Benchmark only. |
| `python scripts/models/convert_alf.py` | Convert ALF-pii-nano to ONNX + int8 into `.models/`. Needs a throwaway venv with `torch transformers>=5 onnxruntime onnx sentencepiece`. Benchmark only. |
| `npm run demo:generate` | Regenerate the fake payroll sheet for the live demo, `demo/nomina-demo.txt`, and the same table as `demo/nomina-demo.xlsx` for the upload demo (deterministic; tests check both). Script: `docs/demo.md`. |
| `npm run demo:files` | Write the upload demo files into `demo/archivos/` (XLSX, DOCX, PDF, CSV, TXT; see its README). Own seed (51203) and invented content; **no test, evaluation or tuning step may read them** (the user wants unrehearsed demo files, 2026-12-03). |
| `npm run eval:generate` | Regenerate `eval/dataset.jsonl` from `src/eval/generate.ts` (deterministic; a test checks they match). |
| `npm run eval:rules:dev` | Score the rule engine on the dev set (seed 31415, generated in memory) → `eval/results/rules-dev.md`. Tune on this one. |
| `npm run eval:rules` | Score the rule engine on the evaluation set → `eval/results/rules.md`. Final number only. |
| `npm run eval:model` | Score the model candidates (needs `.models/`) → `eval/results/model.md`. |
| `npm run build:bench` | Build the **dev-only** model benchmark extension into `dist/bench/` (own manifest: `offscreen` + `'wasm-unsafe-eval'`; never shipped). Load unpacked, open `bench.html`. See `docs/model-benchmark.md`. |

`tsconfig.json` type-checks `src/engine/` with no DOM and no Node types, so the engine stays environment-free. Tests run in Node but aren't type-checked (that would need `@types/node`).

**Load the extension by hand:** Chrome/Edge: `chrome://extensions` → Developer mode → "Load unpacked" → `dist/chrome`. Firefox: `about:debugging#/runtime/this-firefox` → "Load Temporary Add-on" → `dist/firefox/manifest.json`. Then open the popup and check that every site shows as on.

**Local fixture:** `npm run build`, then serve the repo root (`python3 -m http.server 8765 --bind 127.0.0.1`) and open `/test/fixture/composer.html`. It loads the built content scripts into a page with a textarea composer, a contenteditable composer and a raw `fetch` button.

## Rule engine (`src/engine/`)

- `index.ts`: public API. `detect(text)` → `Finding[]`, `assessRisk(findings)` → `{level, score, types}`, `maskText(text, findings)`.
- `clabe.ts`, `curp.ts`, `rfc.ts`, `card.ts`: validators (layer 1). `context.ts`: keywords (layer 2). `detect.ts`: scanning, scoring, overlap resolution. `risk.ts`: thresholds (medium ≥ 0.4, high ≥ 0.75).
- `banks.ts`: Banxico list from `https://www.banxico.org.mx/cep-scl/listaInstituciones.do`, retrieved 2026-12-01, 97 institutions. CLABE bank code = last 3 digits of the institution key. Refresh it periodically.
- A `Finding` holds type, position, confidence, checksum result and signals, **never the matched value**. Keep it that way (principle 2). A test enforces it.
- Scoring summary: a CLABE with a failed checksum is discarded. A CLABE from an unknown bank with no context falls below the threshold. A CURP or RFC with a failed checksum is kept at lower confidence (an RFC one doesn't prompt without context). Generic RFCs are capped below the threshold. Negative context words (`pedido`, `lote`, `serie`, `tracking`, `model`...; `NEGATIVE_KEYWORDS` in `context.ts`) near a match with no positive keyword cap it at 0.35 (masked, never prompts alone), and such findings don't add to the combined risk. Cards: a failed Luhn check or a number with no network prefix/length is discarded; base 0.6 grouped, 0.5 contiguous, so a bare card number with no context still prompts (medium). An 18-digit number that is a valid CLABE of a known bank is reported as CLABE, not card (6xx bank codes share Maestro/Discover's leading 6). Placeholder names come from `PLACEHOLDER_NAME` in `mask.ts` (`CARD` → `TARJETA`); build labels with `defaultPlaceholder` and match them with `PLACEHOLDER_RE`, never `[${type}_n]` by hand. Tune the numbers in `detect.ts` only against the evaluation set, not by feel.

## Non-negotiable principles

1. **Local processing.** User text never leaves the browser. Both the rule engine and the ML model run on-device.
2. **Metadata only to the dashboard.** Allowed: data type, count, site, time, action taken. Never the original text or detected values (not even partial ones).
3. **Minimal permissions.** `host_permissions` only for chatbot domains. No `<all_urls>` without a written reason in this file. Trust is part of the product: this extension reads what people type.
4. **Synthetic or public data only.** No real personal data in tests, training sets, screenshots, examples, logs or commits. This includes model training data.
5. **No legal-compliance claims.** Never state in the UI, README or pitch that the product "complies with" a law (e.g. the Mexican LFPDPPP). That needs a lawyer.

## Detection strategy (layered)

1. **Deterministic validators** for structured IDs (RFC, CURP, CLABE, cards; later NSS). They are the source of truth: cheap, explainable, near-zero latency, and a checksum beats a model on these formats.
2. **Context scoring.** Keywords near a match raise confidence, in both languages (`CLABE`, `account`, `cuenta`, `transfer`, `transferencia`, `RFC`, `CURP`, `tax ID`...). A bare number with no context lowers it. Several data types together (name + RFC + CLABE) raise risk more than each alone.
3. **On-device bilingual ML model (EN + ES)** for unstructured personal data that rules cannot catch well: person names, addresses, organizations, free-text context. It can add detections and raise risk. It must **not** override a validator's verdict on RFC, CURP or CLABE.

Actions by risk level: none → pass; medium → warn; high → mask or block.

### Languages (decision: one extension, optional model packs)

- **One extension** for every language. Do not split it into separate per-language extensions: that duplicates store listings and permission reviews, and breaks on mixed-language text.
- Layers 1 and 2 (validators + ES/EN context keywords) are **always on**. They don't depend on language and add negligible size.
- UI defaults to **Spanish**, with English through i18n.
- The ML model ships as **optional language packs**, installed and removed from the extension settings, downloaded on first enable and cached locally. Nothing downloads unless the user enables a pack. First pack: Spanish, or the bilingual EN+ES model if the benchmark shows it's light enough.

### Model plan (decision: bilingual EN + ES)

- **Fine-tune a small existing model; do not train from scratch.** Training from scratch is expensive and unnecessary here.
- **Train and evaluate on mixed data:** English, Spanish (including Mexican Spanish) and code-switched text, with hard negatives (long numbers, order IDs, tracking codes that look like CLABEs).
- **Candidates to evaluate (nothing decided; all numbers below are the authors' own claims, not verified by us):**
  - `AtomicoLabs/ALF-pii-nano`: bilingual EN+ES token classifier, under 100M parameters, self-reported F1 of 0.897 (EN) and 0.939 (ES). Its label set has generic classes such as `ID_NUMBER` and `ACCOUNT_IBAN`, not RFC/CURP/CLABE.
  - `gpancardo/beto-pii`: Spanish-only (BETO-based), 24 PII types. Would need an English counterpart.
  - `OpenMed/privacy-filter-multilingual` family: 16 languages, but built on a 1.4B-parameter MoE (about 50M active per token). Probably too heavy for an extension; useful as a quality reference.
- **Training data options:** the AI4Privacy datasets (synthetic, include Spanish and English). **Check the license before any commercial use**: they are marked `license: other`, and at least one mirror is CC BY-NC (non-commercial). Their Spanish data is labelled Spain, with Mexico mentioned in the larger release; verify real Mexican coverage. They have no RFC/CURP/CLABE classes, so generate our own synthetic examples with valid check digits.
- **Runtime:** Transformers.js + ONNX Runtime Web (WASM or WebGPU), quantized weights. Under Manifest V3, run inference in an **offscreen document** on Chrome/Edge (Firefox: background page; see *Browser support*), not in the service worker (WebGPU in service workers has been reported as problematic; verify). Measure model size, memory, first-load time and per-prompt latency before committing to a model. Do not assume they are acceptable.
- **Resource notes:** MoE models keep all experts in memory, so "active params" do not reduce RAM. The model runs asynchronously after the rules and only adds findings. Skip it on weak devices (e.g. low `navigator.deviceMemory`) and enforce a timeout, falling back to rules only.
- **Feasibility benchmark first (before MVP phase 4):** load the top candidate (`ALF-pii-nano`, 8-bit ONNX) with Transformers.js in the inference host (Chrome offscreen document / Firefox background page), then measure download size, peak memory, first-load time and p95 latency on short, medium and long synthetic prompts, on a mid-range and a low-end machine, in Chrome and Firefox.
- **The model is optional in the MVP.** The demo must work with layers 1 and 2 alone, with no large download.

## Detection spec

| Data | Structure | Validation | Notes |
|---|---|---|---|
| CLABE | 18 digits: bank (3) + plaza (3) + account (11) + check (1) | Weights 3, 7, 1 repeated over the first 17 digits; take only the units digit of each product; check = (10 − sum mod 10) mod 10 | About 10% of random 18-digit strings pass the check alone. Add a bank-code filter (use the **official Banxico list**, not the approximate one used in early tests) and context. |
| CURP | 18 chars: valid date, sex H/M/X, valid state code | Check digit over the first 17 chars: sum of (char value × (18 − position)) using the dictionary `0-9A-ZÑ` (Ñ between N and O); check = (10 − sum mod 10) mod 10 | A failed checksum lowers confidence; do not discard. |
| RFC | 13 chars (individual) or 12 (company): letters + valid date + homoclave | Last char via mod 11 over the first 12 (company: left-pad with a space), weights 13 down to 2, SAT dictionary; result 11 → `0`, 10 → `A` | `XAXX010101000` (generic national RFC) **does not satisfy** the rule: special-case it. `XEXX010101000` does. |

| Card | 13–19 digits, often in groups of 4 (Amex 4-6-5) | Luhn over all digits; prefix and length must match a network: Visa 4 (13/16/19), Mastercard 51–55 and 2221–2720 (16), Amex 34/37 (15), Discover 6011/644–649/65/622126–622925, JCB 3528–3589, UnionPay 62, Diners 300–305/36/38–39, Mir 2200–2204, Maestro 50/56–69 | About 10% of random digit strings pass Luhn: a failed one is discarded. Ranges from the networks' public IIN tables; Mexican Carnet prefixes outside these ranges are not covered (unverified). |

Later detectors: NSS, voter ID, phone numbers, emails.

## Test vectors (all public or invented)

Verified by the TypeScript tests in `test/validators.test.ts`.

| Case | Value | Expected |
|---|---|---|
| Valid CLABE (example from the `clabe-validator` library) | `002010077777777771` | valid |
| CLABE with altered check digit | `002010077777777772` | invalid |
| Random CLABE | `123456789012345678` | invalid |
| Example CURP | `HEGG560427MVZRRL04` | valid |
| CURP with altered check digit | `HEGG560427MVZRRL05` | invalid |
| Individual RFC | `GODE561231GR8` | valid |
| RFC with altered check digit | `GODE561231GR9` | invalid |
| Company RFC (SAT) | `SAT970701NN3` | valid |
| Company RFC (IMSS) | `IMS421231I45` | valid |
| Company RFC (BBVA) | `BBA830831LJ2` | valid |
| Generic foreign RFC | `XEXX010101000` | valid |
| Generic national RFC | `XAXX010101000` | special case (fails mod 11) |
| Visa test card (payment processors' docs) | `4111111111111111` | valid (visa) |
| Mastercard test card | `5555555555554444` | valid (mastercard) |
| Amex test card | `378282246310005` | valid (amex) |
| Card with altered check digit | `4111111111111112` | invalid (Luhn) |
| Luhn-valid, no network starts with 9 | `9111111111111110` | not a card |

Coverage is small: a few public examples, not thousands of real records. Do not assume the checksums are infallible.

## Evaluation (required before trusting any detector)

- Build a **labelled synthetic test set** in English, Spanish and mixed text, with hard negatives and realistic documents (payroll sheet, invoice email, support chat).
- Report **precision and recall per language and per data type**, plus the false-positive rate on ordinary text. False positives make users uninstall the extension.
- Report model size, memory, first-load time and p95 latency per prompt.
- Keep the test set separate from training data. The set lives in `eval/` (see `eval/README.md`): never train on it, its seed or its templates.

## Planned architecture

- **Detection module** (shared; rule layers with no runtime dependencies so it stays auditable): takes text, returns findings with type, position and confidence.
- **Content script** on chatbot sites: intercepts the paste event (capture phase) and send. Combine DOM event listeners with MAIN-world injection to intercept network calls, because chatbot UIs change often and relying only on selectors breaks.
- **Background** (MV3, non-persistent: service worker on Chrome/Edge, event page on Firefox): state, active policy, metadata reporting.
- **Inference host**: runs ML inference if a model pack is enabled. On Chrome/Edge this is an offscreen document; on Firefox, the background page.
- **Warning UI**: modal with three options ("Mask and send", "Cancel", "Send anyway"). Strings go through an i18n layer, Spanish and English.
- **Admin dashboard** (later): events per user and data type, weekly report. Metadata only.

### Browser support (Chrome, Edge, Firefox)

One codebase, built per browser. Keep browser-specific code behind a thin adapter; the detection module must not know which browser it runs in. Differences to handle (verify each against current docs before relying on it):

- **Manifests:** generate one manifest per target at build time. Firefox needs `browser_specific_settings.gecko.id` and a `strict_min_version`.
- **Background:** Chrome/Edge use `background.service_worker`. Firefox MV3 uses an event page (`background.scripts`), which has DOM access. (Phase 2 has no background script; it will arrive with metadata reporting in phase 3.)
- **ML host:** Firefox has no `chrome.offscreen` API. Run inference in the Firefox background page (or a hidden extension page) and in an offscreen document on Chrome/Edge, behind the same messaging interface.
- **APIs:** use promise-based `browser.*` via the small wrapper in `src/extension/api.ts`, with no polyfill. Add members only when used. Don't use Chrome-only APIs without a Firefox fallback.
- **MAIN-world scripts:** check minimum Firefox versions for `content_scripts` `world: "MAIN"` and `scripting.executeScript({world: "MAIN"})`.
- **Host permissions:** Firefox may treat MV3 `host_permissions` as user-granted/optional. Detect a missing grant and prompt the user from the popup.
- **WebGPU:** availability in Firefox is limited by platform and version. Always keep a WASM fallback.
- **Distribution:** Chrome Web Store + Edge Add-ons + addons.mozilla.org (AMO). AMO reviews source, so keep builds reproducible and avoid minified-only code.
- Firefox for Android is out of scope for now.

## Extension (`src/extension/`)

- `sites.ts`: the single source of truth for supported sites. Hosts feed `host_permissions` and content-script matches; the selectors find the composer and send button. **Selectors are guesses that break when sites change**; the network hook is the safety net.
- `isolated.ts` (content script, isolated world): intercepts trusted `paste`, Enter `keydown`, send-button `click` and form `submit` in the capture phase, and shows the warning sheet. A paste is scored together with the composer text around the caret (`analyzeInContext` in `guard.ts`, `textAround` in `editor.ts`), so a context word typed before pasting ("pedido: " then a card) counts the same as on send; only findings inside the pasted text are returned (fixed 2026-12-03 after a user report). Re-dispatched events are untrusted, so they pass through.
- `main-world.ts` (MAIN world, `document_start`): wraps `fetch`, `XMLHttpRequest` and `WebSocket.send`. It inspects writes to the page's own host and holds a request only when it still carries unapproved data. Bodies with nothing to flag go through synchronously. It **fails open** after 1.5 s without an answer from the content script.
- **Network vs composer (2026-12-03, user report: a warning appeared on returning to the Claude tab):** Claude sends the draft when the tab regains focus, and the body no longer has the typed context next to the value. If every value a request carries is in the composer and the composer (read with its context) doesn't warn, the content script answers `pass` (`quietInComposer` in `guard.ts`): the request goes through and its values are **not** added to the approved set (unlike `send`). Values not in the composer still warn.
- `bridge.ts`: postMessage protocol between the two worlds. The page can read and forge these messages; that's accepted (we guard against user mistakes, not against the site).
- **Gemini specifics (verified 2026-12-01):** chat messages go as XHR to `geminiweb-pa.clients6.google.com/v1/processSession` (a different host, listed in `sites.ts` `apiHosts`). The text sits in base64url protobuf inside form fields (`reqN___data__`). The hook decodes base64 fields, scans the bytes, and masks **at the same length** (`[CURP_1]` padded with spaces) so the protobuf length prefixes stay valid. Gemini's own chat bubble still shows what the user typed (drawn locally); only the masked text is sent.
- `guard.ts`: pure decision logic. `AckSet` remembers values the user chose to send unmasked, so they don't prompt again in this page. `network-guard.ts`: body inspection (JSON, double-encoded JSON, urlencoded) and masking that keeps the body valid.
- `modal.ts`: the warning sheet, in a closed shadow root, built without `innerHTML` (Trusted Types). Styles go through a constructable sheet (bypasses page CSP), with a `<style>` fallback for Firefox.
- `editor.ts` and rich editors (fixed 2026-12-03, user report: masking added `[CURP_1]` but left the CURP): ProseMirror and Quill keep their own selection and update it on `selectionchange`, which the browser fires later; `replaceAll` fires it itself, waits 40 ms and selects again before inserting. Firefox keeps no data in a script-made paste event (ProseMirror then waits for a real paste into a hidden box), so `insertText` dispatches the synthetic paste only when its data is readable and otherwise uses `execCommand("insertText")`. After masking, `replaceMasked` in `isolated.ts` checks the original values are gone, retries once, and never sends if they're still there. Reproduced and verified with real ProseMirror on a routed claude.ai fixture in Chromium and Firefox; the repo's fixture composers are plain and don't show this class of bug.
- `indicator.ts`: the live typing badge (closed shadow root, `role=status`, updated only when the counts change). `layout.ts`: its pure placement math (above the composer's right edge, falls back below or inside). `isolated.ts` re-checks on `input` (debounced) and polls every 700 ms while the badge is up, because editors clear the composer after send without input events.
- `popup/`: shows where the guard is active and requests missing host permissions.
- `icons/`: the logo (chosen by the user from 4 samples, 2026-12-03): a jade rounded square with white label brackets around a light-jade pill (`#99F6E4`), i.e. a masked value. `icon.svg` is the master (popup and dashboard headers, 48/128 px); `icon-16.svg` and `icon-32.svg` are pixel-aligned redraws for the toolbar. The manifest uses the PNGs (`ICONS` in `manifest.ts`); regenerate them from the SVGs when the logo changes (`test/extension.test.ts` checks every PNG exists at its size). The deck uses the same mark (`#logo` symbol).
- `manifest.ts`: generates per-browser manifests. `host_permissions` plus the single API permission `storage` (approved 2026-12-01 for events and settings); no background script yet. `web_accessible_resources` lists only `pdf-reader.js` and `redact.html`, for the chatbot hosts only: the content script imports the first on the first PDF and embeds the second while masking a PDF. It isn't a permission, but it lets those sites detect that the extension is installed. `content_security_policy.extension_pages` adds only `'wasm-unsafe-eval'` (for MuPDF; approved 2026-12-03). `test/extension.test.ts` enforces all of this (principle 3).
- `uploads.ts`: the upload guard. Holds every trusted file event (`input`/`change` on file inputs, `drop`, `paste` with files), scans the files, then replays the event with the original files, masked copies, or not at all. Because scanning is async, **even clean files go through a replayed (untrusted) event**; a site that only accepts trusted events would break, so check each site. Files on an `<input>` that is never attached to the page aren't seen. A paste whose files are all images isn't held at all (user decision 2026-12-04: the "couldn't read this file" sheet on every pasted screenshot was noise); the original paste goes through, and any text in it (copying cells from Excel) takes the text path. Images chosen with the file picker or dropped still ask. Upload events are recorded with layer `upload`, never the file name (it can be personal data).
- `files/`: pure file readers, tested in `test/files.test.ts`. `zip.ts` reads and writes ZIP with the browser's own `DecompressionStream`/`CompressionStream` (rejects ZIP64, encryption, > 200 MB unzipped). `xlsx.ts` reads cells as tab-separated rows (like copying the sheet) plus unused shared strings, and masks by rewriting shared strings and cells (as inline strings, keeping the style). `docx.ts` reads body, headers, footers, notes, comments and tracked deletions, and masks by rewriting `<w:t>`/`<w:delText>` nodes (an ID split across runs gets its label in the first node and is removed from the rest). `pdf-write.ts` writes text as a plain PDF (Helvetica, WinAnsi; other characters become `?`), wrapped and paged, for the text-only fallback copy of a PDF. `text.ts` decodes UTF-8 with a Windows-1252 fallback and masks keeping the encoding. `sweep.ts` is the second pass for DOCX and XLSX: it scans and masks every piece of character data and every **attribute value** in every XML part, recursing into embedded Office files (depth 2; deeper fails the check). That covers image alt text, link targets, field codes, chart and pivot caches and custom properties. It also clears `dc:creator`, `cp:lastModifiedBy`, `Company` and `Manager`. Values found only in those places are added to the scan, so the warning counts them. `scan.ts` picks the reader, enforces the 25 MB limit, and re-scans every masked copy before handing it over (archives: every string and attribute, nested files included, and for DOCX also the text with runs joined; a masked PDF: MuPDF's page text, pdf.js's text, and every literal/hex string in the decompressed file plus the file itself). If anything would still prompt, masking fails and the user is asked again.
- `pdf/`: `reader.ts` is the pdf.js entry built as `pdf-reader.js` (ES module; main-thread "fake worker" through `globalThis.pdfjsWorker`; no WebAssembly; text of up to 300 pages). `load.ts` imports it on demand; a load failure counts as "can't read this file". `streams.ts` is a minimal `ReadableStream` installed only when the native one rejects our sources, which happens in Firefox content scripts. `redact.ts` (MuPDF): finds each value with MuPDF's search, applies redaction annotations over the middle band of the line (a full-height box clipped neighbouring lines), bakes the labels in as text, and saves with `garbage=4` so removed text doesn't survive in unused objects. Before reading, it makes hidden layers visible (their text is redacted too). Afterwards it drops document info, XMP, bookmarks, `Names` (attached files, scripts), the accessibility tree, form data, page thumbnails and any annotation left after baking (so **links are lost**), and blanks `/ActualText`, `/Alt` and `/E` in page content streams. Not removed: images (an ID inside a picture stays; it can't be read). **Chrome doesn't let content scripts compile WebAssembly** (the extension CSP doesn't apply there), so MuPDF runs in `redact.html` (`frame.ts`), a hidden extension page the content script embeds only for one masking job and then removes. They talk over a private `MessageChannel`: the frame returns each page's text, the content script (which holds the `AckSet`) returns the spans, the frame returns the redacted file.
- **Firefox content scripts and page objects (Xray wrappers):** Web APIs there belong to the page. Two traps found with uploads: `subarray()`/`slice()` on bytes from a page `File` throw "Permission denied to access property constructor" (so `uploads.ts` copies the bytes into a content-script buffer first), and the page's `ReadableStream` can't read a source object made by the content script (so `pdf/streams.ts`). Test new content-script code in Firefox, not only Chromium.
- `events.ts`: pure event model (`makeEvent` copies only known metadata fields), weekly report, CSV, retention. `store.ts`: `chrome.storage.local` access (settings + events). Tested in `test/events.test.ts`.
- **Performance settings (2026-12-03):** the dashboard's "Rendimiento" section has two switches, both on by default. `typingBadge` turns the live typing badge on or off; the check on send is unaffected. `pdfLayout` controls PDF masking: off means a text-only copy, and MuPDF never loads. They're stored in `settings` next to `mode` (`normalizeSettings` in `store.ts` fills defaults for settings saved before these existed). They can't shrink the install: store policies forbid downloading code after install, so MuPDF stays in the package; only the planned model pack (data) can download on demand. Verified in Chromium (automated) and confirmed working by the user by hand (2026-12-03).
- **Modes:** `warn` (default: the sheet) and `monitor` (no blocking; a short non-blocking notice from `notice.ts`; the event is recorded as `monitored`). Switched in the dashboard; the popup shows the current mode and links to the dashboard.
- `dashboard/`: local report page. Chart bars use `#0D9488` (light) / `#10A596` (dark), validated with the dataviz palette checker; buttons keep the jade tokens.
- UI design tokens: jade `#0F766E` (dark `#2DD4BF`) for protective actions; red `#B42318` / amber `#B54708` only for the risk glyph; system fonts only (no external assets). The masked-preview pills are the signature element; keep them.
- **Manual test checklist per site and browser:** paste a fake RFC/CURP/CLABE → the sheet appears. Paste a public test card (`4111 1111 1111 1111`) → the sheet says "1 tarjeta" and masking leaves `[TARJETA_1]`. "Enmascarar" inserts placeholders. Enter and the send button both prompt for typed data. "Enviar de todos modos" doesn't prompt twice. Check what the chatbot actually received. Uploads: attach `demo/nomina-demo.xlsx` with the attach button and by dragging it → the sheet appears; "Enmascarar y adjuntar" attaches the masked copy (ask the chatbot to list the RFC column: it should answer with placeholders); "Cancelar" attaches nothing; a clean file attaches with no sheet.

## MVP phases

1. TypeScript rule engine with the test vectors above as tests.
2. Working extension on ChatGPT, Claude and Gemini (paste and send) with the warning modal, in Chrome, Edge and Firefox.
3. Dashboard and weekly report in **monitor mode** (counts, does not block).
4. ML model language packs: run the feasibility benchmark, pick a candidate, fine-tune on synthetic EN/ES data, evaluate, run on-device.
5. Extras: reversible masking (`[RFC_1]` before sending, restored locally in the reply) and scanning uploaded files (**built 2026-12-03**: text, XLSX and DOCX masked in place, PDF redacted in place with MuPDF, text-only copy as fallback; verified live on all three sites and browsers).

**Usage deck:** `docs/presentacion/index.html`, 12 slides in Spanish plus 2 appendix slides (13–14, outside the 5 minutes; their notes carry no time) with real screenshots of the built extension (paste sheet, typing badge, upload sheet, dashboard, popup; Spanish UI, dark theme, fake payroll data; taken on the routed fixture page with the fixture's own headings hidden) and the GitHub link (also on slides 1 and 12; added 2026-12-03) (title slide reads "AI Breach Detector", user decision 2026-12-03; the extension itself is still named Guardia de IA / AI Guard) for a 5-minute talk (speaker-note times add up to 300 s; keep it that way when editing), browser-window style (each slide shows a dark browser window with the chatbot or the extension's own pages, text beside it; slate background, jade accents, product mock-ups in the extension's dark theme; chosen by the user from 12 samples on 2026-12-03), including install on Chrome/Edge and Firefox, file uploads (Excel/Word/PDF masking), the performance settings, and a data-structures-and-algorithms slide (course requirement) that explains one structure in depth: the hash set (`AckSet` in `guard.ts`) that keeps an approved value from prompting twice. Open it in a browser; arrows to move, N for speaker notes and a 5:00 timer, F for full screen, R to replay the slide's entrance animation (skipped with reduced motion). **PDF export:** print it from Chromium (print CSS sets `@page` to 1600×900 and turns animations off), e.g. Playwright `page.emulateMedia({media:"print"})` + `page.pdf({preferCSSPageSize:true, printBackground:true})` → `docs/presentacion/AI-Breach-Detector.pdf` (14 pages, about 3 MB; gitignored, as a large binary). Self-contained: the Archivo font (SIL OFL 1.1) is embedded as base64, nothing loads from the network. Fictitious data only.

**Live demo:** paste a **fake** payroll sheet into a chatbot, show detection and masking, then show the event in the dashboard. Step-by-step script: `docs/demo.md`; sheet: `demo/nomina-demo.txt` (5 invented employees, 15 IDs with valid check digits).

## Conventions

- Code, identifiers and docs in English. UI strings in Spanish and English through i18n.
- TypeScript in strict mode. Keep the rule engine free of runtime dependencies.
- Tests use the vectors in this file. Add new cases here once verified.
- Before changing a validator, run its tests. Never edit a test just to make it pass; if it fails, find out why.

## Known risks and open items

- **Incomplete coverage:** it does not see desktop apps, phones, other browsers or screenshots (images and scanned PDFs can't be read; the user is asked before attaching them), and someone can evade it by typing digit by digit. Upload bodies are not inspected by the network hook, so an upload path the DOM layer misses goes out unchecked.
- **Maintenance:** chatbot UIs change and selectors break.
- **False positives**, especially for CLABE and cards (both checks pass about 10% of random digit strings). Measure them on realistic text.
- **Model weight:** install size, memory and latency may rule out larger models. Unmeasured.
- **Synthetic-to-real gap:** models trained on synthetic data may underperform on real documents, and the training data may under-represent Mexican Spanish.
- **Weak moat:** copying detectors is easy. The value is distribution, trust and per-vertical policy packs.
- **Competition:** Nightfall, Strac and free local extensions exist. Microsoft Purview ships a CURP type without checksum validation; RFC and CLABE were not seen as native types.
- **Not validated with customers:** interview accountants and payroll teams before investing in new features.
- **Public repo (AGPL-3.0-or-later since 2026-12-03, MIT before):** the user switched license to use MuPDF for true PDF redaction. Anyone may copy the code, but must keep their version open under AGPL. A closed or proprietary version would need a commercial MuPDF license from Artifex (or MuPDF removed). Some companies ban AGPL software internally; watch for this in B2B sales. Versions published before the switch stay MIT.
- **Cross-browser drift:** Chrome and Firefox MV3 differ (background, offscreen, permissions). Test every feature in both before merging.

## Git and GitHub workflow

- Remote: `git@github.com:jsencinas/ai_breach_detector.git`, default branch `main`. The repo is **public** (AGPL-3.0-or-later), so everything pushed is visible to the world. Principle 4 (synthetic data only) applies to every commit, branch name, PR title and PR body.
- **Keep GitHub in sync:** after each finished, tested unit of work, commit, push the branch, and open or update its PR. Don't leave finished work only on the local machine.
- **Branches:** never commit straight to `main`. Use short-lived branches named `<type>/<short-kebab-description>` (e.g. `feat/clabe-validator`, `docs/github-workflow`), created from an up-to-date `main` (`git pull` first).
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/), in English, imperative mood: `type(scope): summary`. Types: `feat`, `fix`, `test`, `docs`, `refactor`, `chore`, `ci`, `build`. Scopes follow the architecture: `engine`, `extension`, `content`, `worker`, `ui`, `i18n`, `dashboard`, `model`, `eval`, `firefox`. Keep commits small and focused, and run the relevant tests before committing.
- **Pull requests:** one PR per change, into `main`. Write the title in Conventional Commit style. The body covers what changed, why, and how it was tested (the test command and its result; which browsers it was checked in). Claude manages PRs end to end, including merging (authorized by the user 2026-12-02): merge into `main` only after `npm run check` passes on the branch, with a merge commit (not squash, so stacked PRs stay clean), and merge stacked PRs in order, retargeting each child to `main` before merging it. Claude never force-pushes and never rewrites published history.
- **No GitHub Issues for now.** Track work in PR descriptions and the "MVP phases" section.
- **Never commit** secrets, `.env` files, model weights or other large binaries, build output, or real personal data. Add a `.gitignore` before the first build artifacts appear.
- **Keep this file current:** when a command, status or convention changes, update CLAUDE.md in the same PR.

## Working in this repo (for Claude)

- Follow *Git and GitHub workflow* above. The user has authorized Claude to commit, push, open, update and merge PRs without asking each time (merge rules above).
- Ask before adding dependencies, extension permissions, or anything that sends data out of the browser.
- If something conflicts with the non-negotiable principles, stop and say so instead of resolving it silently.
- Do not invent build or test commands: verify they exist before documenting or running them.
