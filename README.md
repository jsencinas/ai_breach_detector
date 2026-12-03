# AI Guard · Guardia de IA

**A browser extension that stops Mexican personal data — RFC, CURP and CLABE — and payment card numbers from reaching AI chatbots.**
It checks what you paste, type, send and attach on ChatGPT, Claude and Gemini, and offers to
replace each ID with a label like `[RFC_1]` before anything leaves your computer. The chatbot still
helps; it just never sees the real data.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/img/warning-sheet-dark.png">
    <img src="docs/img/warning-sheet-light.png" alt="AI Guard warning: the attached payroll file contains 5 RFC, 5 CURP and 5 CLABE, with a preview of the masked rows and the buttons Attach anyway, Cancel, and Mask and attach" width="560">
  </picture>
</p>

> Everything runs in your browser. No account, no server, and the extension never sends your text anywhere.
> All data in this repository and its screenshots is fictitious.

## Why

Accounting firms, payroll and HR teams, clinics and notaries paste spreadsheets and documents into
AI chatbots every day. A single payroll row holds an RFC (tax ID), a CURP (national population ID)
and a CLABE (bank account): enough to impersonate an employee or redirect a payment. AI Guard
catches those IDs at the moment they would leave the browser and lets the person decide.

## What it does

- **Paste:** a sheet appears *before* the text lands in the message box, with a masked preview.
- **Typing:** a small badge shows "1 CURP en tu mensaje" as soon as an ID is complete, with one-click masking.
- **Send:** Enter and the send button are checked too, so typed data can't slip through.
- **File uploads:** files attached, dropped or pasted are read in the browser first, and **Mask and attach** sends a copy with labels; your own file isn't changed.
  - Excel (`.xlsx`) and Word (`.docx`): the copy keeps the original formatting.
  - Text files (CSV, TXT, JSON…): the copy keeps the original encoding.
  - PDF: the copy is the same PDF with each ID deleted from the file (not just covered) and its label written in its place. The page content is otherwise untouched; links are removed. If that isn't possible, the copy is a new PDF with only the text.
  - Hidden places are cleaned too: author and company fields, comments, image descriptions, link targets, chart data, files embedded inside a document, PDF bookmarks, attachments and metadata.
  - Every masked copy is checked again before it's attached; if anything would still trigger a warning, it isn't attached and you're asked again.
  - Files it can't read (photos and scans, old `.xls`/`.doc`, password-protected, damaged, over 25 MB): it asks before attaching.
- **Asks once:** if you choose *Send anyway* (or *Paste* / *Attach anyway*), that ID doesn't prompt again on that page.
- **Network safety net:** the message is checked again as it leaves the page (`fetch`, XHR, WebSocket), in case a site's interface changes.
- **Local dashboard:** a weekly report of what was detected and what people chose, with CSV export.
  It stores only metadata (data type, count, risk level, site, date, moment such as "on paste" or "on attach", and action), never text, values or file names.
- **Monitor mode:** count without blocking, to measure for a week before enforcing.
- **Performance settings:** in the dashboard, turn off the typing badge or keeping a PDF's layout (the 10 MB PDF engine then never loads) on slow computers.
- **Spanish and English** interface, following the browser's language.

## How detection works

There is no AI model inside: detection is deterministic (the same text always gives the same result), explainable, and takes well under a millisecond for typed text.

1. **Validators.** Regular expressions find candidates; each is confirmed with its official check
   digit (CLABE: weights 3‑7‑1 mod 10; CURP: mod 10 over the RENAPO alphabet; RFC: SAT mod 11;
   cards: Luhn), valid dates and state codes, the official Banxico list of bank codes, and card
   network prefixes and lengths (Visa, Mastercard, Amex, and others). Masked cards become `[TARJETA_1]`.
2. **Context.** Nearby words in Spanish and English raise confidence ("cuenta", "transferencia",
   "tax ID") or lower it ("pedido", "lote", "serie", "tracking"), so an 18-digit order number
   doesn't trigger a warning.
3. **Risk.** Several kinds of data together (name + RFC + CLABE) raise the risk; low-confidence matches are masked but don't prompt.

An optional on-device model for names and addresses has been benchmarked (`docs/model-benchmark.md`)
but is not part of the extension.

### Evaluation

Measured on a synthetic set of 1,050 documents in Spanish, English and mixed text, with 1,982
labelled IDs and 352 look-alike decoys (`eval/`):

| | RFC | CURP | CLABE | Card |
|---|---|---|---|---|
| Recall (well-formed IDs) | 100% | 100% | 100% | 100% |
| Precision at the warning threshold | 100% | 100% | 100% | 99.5% |

Documents without IDs that trigger a warning: 0%. The two card false positives are mistyped
CLABEs that happen to pass the card check: still bank data, under the wrong label. The rules were tuned on a separate set built from
the same templates, so these numbers are optimistic; real documents will be harder. A CLABE with a
typo is never flagged, by design. Full results: [`eval/results/rules.md`](eval/results/rules.md).

## Privacy by design

1. **Local processing.** Text and files are checked inside the browser; nothing is sent to us or anyone else.
2. **Metadata only.** The dashboard keeps the type, count, risk level, site, date, moment and action, never the text, the values or file names. It stays in the browser and is deleted after 90 days.
3. **Minimal permissions.** Access only to the chatbot sites, plus `storage`. No access to other websites. The extension's own pages may compile WebAssembly (for MuPDF); nothing is downloaded at run time.
4. **Synthetic data only** in tests, examples and screenshots.

AI Guard reduces risk; it doesn't make anyone compliant with a data-protection law.

## Browser and site support

| | Chrome / Edge | Firefox |
|---|---|---|
| Build | ✅ | ✅ |
| Gemini | ✅ verified live | ✅ verified live |
| ChatGPT | ✅ verified live | ✅ verified live |
| Claude | ✅ verified live | ✅ verified live |

Verified by hand on each site in Chrome, Edge and Firefox: paste, typing, send and file uploads
(signed in), with masking.

## Install from source

Requires [Node.js](https://nodejs.org/) 22.18 or newer.

```sh
git clone https://github.com/jsencinas/ai_breach_detector.git
cd ai_breach_detector
npm install
npm run build
```

- **Chrome / Edge:** open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose `dist/chrome`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and choose `dist/firefox/manifest.json` (removed when Firefox closes).

Then open the extension's popup: every site should show as active.

### Try it

- Copy `demo/nomina-demo.txt` (a fake payroll sheet) and paste it into a chatbot.
- Attach any file from [`demo/archivos/`](demo/archivos/): fake IMSS forms, a severance agreement, a tax certificate, supplier payments and more.
- No internet? Serve the repo (`python3 -m http.server 8765 --bind 127.0.0.1`) and open `http://127.0.0.1:8765/test/fixture/composer.html`.

A step-by-step script for a live demo is in [`docs/demo.md`](docs/demo.md), and a 5-minute
presentation (Spanish) in [`docs/presentacion/index.html`](docs/presentacion/index.html).

## Development

| Command | What it does |
|---|---|
| `npm run check` | Type check, tests and build. Run before every commit. |
| `npm test` | All tests (`node --test`) |
| `npm run typecheck` | Strict TypeScript check of the engine (no DOM) and the extension |
| `npm run build` | Build `dist/chrome` (also for Edge) and `dist/firefox` |
| `npm run eval:rules` | Score the rule engine on the evaluation set |
| `npm run demo:generate` | Regenerate the fake payroll sheet |
| `npm run demo:files` | Regenerate the upload demo files |

```
src/engine/       Rule engine: validators, context scoring, risk, masking. No dependencies, no DOM.
src/extension/    The extension: content scripts, warning sheet, network hook, popup, dashboard.
  files/          File readers and maskers for uploads: ZIP, XLSX, DOCX, text, the hidden-data sweep, and the text-only PDF writer.
  pdf/            PDF reading with pdf.js and redaction with MuPDF, each loaded only when needed.
src/eval/         Synthetic evaluation set generator.
test/             Unit tests and a local test page.
eval/             Evaluation set and results.
docs/             Demo script, model benchmark, presentation.
```

The rule engine has no runtime dependencies so it stays easy to audit. Contributor and agent
conventions live in [`CLAUDE.md`](CLAUDE.md).

## Known limitations

- Only RFC, CURP, CLABE and card numbers today; names, addresses and other IDs are not detected. A card number with a typo isn't flagged, like a CLABE.
- It can't read text inside images: photos, scans and screenshots ask before attaching, and an image inside a Word or PDF file stays as it is in the masked copy.
- Only ChatGPT, Gemini and Claude in Chrome, Edge and Firefox. It doesn't see desktop apps, phones or other browsers.
- Chatbot interfaces change often; the network check is the safety net when they do.
- Someone determined to bypass it can (for example, by splitting an ID). It guards against mistakes, not against intent.

## License

[GNU AGPL-3.0-or-later](LICENSE) © 2026 Jorge Sánchez Encinas. Versions published before December 3, 2026 were released under MIT.

PDF reading uses [pdf.js](https://github.com/mozilla/pdf.js) by Mozilla (Apache-2.0), and PDF redaction uses [MuPDF](https://mupdf.com) by Artifex (AGPL-3.0). The
presentation embeds the [Archivo](https://github.com/Omnibus-Type/Archivo) typeface (SIL Open Font
License 1.1).
