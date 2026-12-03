# Live demo script

About 5 minutes. The story: an accountant pastes a payroll sheet into a chatbot to check the
totals; AI Guard stops the RFC, CURP and CLABE from leaving, the chatbot still answers, and the
manager sees what happened in the dashboard without ever seeing the data.

The sheet is **fake**: `demo/nomina-demo.txt` has 5 invented employees whose RFC, CURP and
CLABE are built like real ones (valid check digits, real bank codes), so the extension reacts
exactly as it would to a real sheet. Regenerate it with `npm run demo:generate`; a test checks
that the engine catches all 15 IDs.

## Before the demo (10 minutes, on the demo laptop)

1. `npm run build`, then load `dist/chrome` in Chrome: `chrome://extensions` → Developer mode →
   "Load unpacked". Pin the AI Guard icon to the toolbar.
2. Set Chrome's language to **Español** (Settings → Languages, "Display Google Chrome in this
   language") and restart it: the warning and the dashboard follow Chrome's own language, not the
   page's. With Chrome in English, everything below shows in English ("Mask and paste",
   "Cancel"...).
3. Open the popup: every site should show **Activo**. Click **Abrir panel**:
   - mode **Advertir**;
   - **Borrar datos**, so the dashboard starts empty.
4. Open `demo/nomina-demo.txt` in a text editor, ready to copy.
5. Open the chatbot in a tab: **Gemini** (`gemini.google.com`, verified 2026-12-01, works signed
   out). ChatGPT is the backup (verified, but its signed-out page can hang the browser about a
   minute after a reply; that happens without the extension too).
6. Do one dry run of steps 1 to 3 below, then **Borrar datos** again.
7. Fallback with no internet: serve the repo (`python3 -m http.server 8765 --bind 127.0.0.1`) and
   open `http://127.0.0.1:8765/test/fixture/composer.html`. Same warning, no chatbot reply.

## On stage

### 1. The problem (30 s)

"Accounting and payroll teams paste spreadsheets like this into ChatGPT every day. Each row has
an RFC, a CURP and a bank account: exactly what enables identity theft and fraud."
Show the sheet in the editor.

### 2. Paste: AI Guard stops it (1 min)

Copy the whole sheet and paste it into the chatbot's message box.

- The warning sheet appears **before anything is pasted**: "Tu mensaje incluye datos personales",
  with counts per type (5 RFC, 5 CURP, 5 CLABE).
- Point at the preview **"Así quedaría al enmascararlo"**: the IDs become `[RFC_1]`, `[CURP_1]`,
  `[CLABE_1]`...
- Point at the note at the bottom: checked in the browser, nothing has left the device.

Verified 2026-12-02 on live Gemini with this exact sheet: the warning counts 5 RFC, 5 CURP and
5 CLABE, masking pastes only placeholders, and Gemini answers the ISR question.

### 3. Mask and still get the answer (1 min)

Click **Enmascarar y pegar**, then send the message.

- The message box shows the placeholders; names, salaries and totals are untouched.
- The chatbot answers about the ISR and net pay, quoting `[RFC_1]`-style placeholders: it never
  received the real IDs. The work still gets done.
- If someone asks: the chatbot's own bubble may redraw what was typed, but the network request
  carries only placeholders (AI Guard also checks the request itself as it leaves).

### 4. Typing it by hand doesn't get past it either (1 min)

Type `Mi CURP es ` and then the CURP from the sheet's last row **by hand** (pasting it would
trigger the paste warning instead).

- As soon as the CURP is complete, a small badge appears above the message box: "1 CURP en tu
  mensaje" with **Enmascarar**. Pause before the last character: with 17 of 18 characters
  there's no badge, because it isn't a CURP yet. (A wrong last digit still shows a softer,
  amber badge on purpose: it's probably a mistyped real CURP.)
- Press Enter without masking: the warning sheet appears on send too. Click **Cancelar**:
  nothing is sent.
- Click **Enmascarar** on the badge: the CURP becomes `[CURP_1]` right in the box.

### Optional: attach the spreadsheet (30 s)

Only if the chatbot account is **signed in** (signed-out Gemini disables uploads) and you did a
dry run with it: uploads on a live chatbot haven't been verified yet. Otherwise show it on the
local fixture (Uploads section).

Attach `demo/nomina-demo.xlsx` with the chatbot's attach button.

- The same warning appears, titled "Tu archivo incluye datos personales" (5 RFC, 5 CURP,
  5 CLABE), with the file name and a preview of the masked rows.
- Click **Enmascarar y adjuntar**: the chatbot gets a copy of the spreadsheet with
  `[RFC_1]`-style labels; the file on the laptop doesn't change.
- Ask the chatbot to list the RFC column: it answers with the placeholders.

### 5. The manager's view (1 min)

Open the popup → **Abrir panel**.

- Weekly report: data detected, messages with data, masked vs. sent unchanged, by type and site.
- "Recent events": type, count, site, time, action. **No text and no values**: read the privacy
  line on the page. **Exportar CSV** gives the same metadata for a weekly report.

### 6. Monitor mode (30 s, optional)

Switch the mode to **Monitor** in the dashboard, paste one row into the chatbot: a short notice
("Modo monitor: no se bloqueó nada") and nothing is blocked; the dashboard records it as
"Solo registrado". This is for a first week at a client: measure before enforcing. Switch
back to **Advertir**.

### Close (30 s)

- Everything runs in the browser: no server, no account, nothing sent to us.
- Permissions: only the chatbot sites, plus local storage for the dashboard.
- Next: optional on-device model packs for names and addresses; per-industry policies.

## What not to say

- Don't say it "complies with" the LFPDPPP or any law (no legal-compliance claims).
- Don't claim it catches everything: it doesn't see desktop apps, phones or screenshots, and a
  CLABE with a typo isn't caught.
- The target market (accounting, payroll, clinics, notaries) is a hypothesis we are validating.
