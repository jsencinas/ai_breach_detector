# Upload demo files

Fake documents for showing AI Guard's upload check live. Attach them to a chatbot (or to the
local fixture's Uploads section) with the extension loaded.

**Made only for demos.** They come from their own script (`npm run demo:files`, seed 51203) with
their own invented people, companies and document types. They share nothing with the payroll
sheet (`demo/nomina-demo.*`), the evaluation set or the tuning set. On purpose, **no test,
evaluation or tuning step reads them**: the detector has never been run on them during
development, so a demo with them is a first, unrehearsed run. Expect the result to be the honest
one, including any miss.

Every RFC, CURP and CLABE is invented but built like a real one (valid check digits, real bank
codes); any match with a real person or company is coincidental. NSS numbers are random digits
(AI Guard doesn't detect NSS).

| File | What it is | Personal data inside | What should happen |
|---|---|---|---|
| `altas-imss-diciembre.xlsx` | IMSS new-hire list, 8 people | 8 CURP, 8 RFC (plus NSS) | Warning; "Enmascarar y adjuntar" attaches a masked copy |
| `finiquito-ruben-tapia.docx` | Severance agreement (Word) | Company RFC, person's RFC and CURP, a CLABE written in groups (`012 154 …`) | Warning; "Enmascarar y adjuntar" attaches a Word copy with labels, formatting kept |
| `constancia-retenciones-paola-granados.pdf` | Tax withholding certificate (PDF) | Firm RFC, person's RFC and CURP | Warning; the masked copy is the same PDF with the IDs removed and labels in their place |
| `pagos-proveedores.csv` | Supplier payment batch | 6 company RFCs (12 characters), 6 CLABEs | Warning; masked copy available |
| `expediente-paciente.txt` | Dental clinic intake form | 1 CURP among health details | Warning; masked copy available |
| `correo-reembolso.txt` | Email in English and Spanish | 1 CLABE, 2 RFC | Warning; masked copy available |
| `agenda-junta-sin-datos.csv` | Meeting agenda | None (has a purchase order number) | Attaches with no warning |

"What should happen" is the design intent, not a measured result.
