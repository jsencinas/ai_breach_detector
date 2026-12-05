// Upload guard (content script, isolated world): files attached with the file
// picker, dropped on the page or pasted. Every trusted file event is held,
// the files are read and scanned locally, and then the event is replayed with
// the original files, a masked copy, or not at all.
// Scanning is async and an event can't be held open, so even clean files go
// through a replayed (untrusted) event. Sites that only accept trusted events
// would break; check each site (CLAUDE.md, manual checklist).
import { needsPrompt, maskedExcerpt, type Analysis, type Counts, type Decision } from "./guard.ts";
import { scanFile, MAX_FILE_BYTES, type FileScan, type PdfReader, type PdfRedactor } from "./files/scan.ts";
import { askUser, type UnreadableReason } from "./modal.ts";
import type { RiskLevel } from "../engine/index.ts";

export interface UploadHooks {
  readonly ack: import("./guard.ts").AckSet;
  readonly mode: () => "warn" | "monitor";
  readonly record: (decision: Decision | "monitored", level: RiskLevel, counts: Counts) => void;
  readonly acknowledge: (text: string, a: Analysis) => void;
  readonly notice: (counts: Counts) => void;
  readonly readPdf?: PdfReader;
  readonly redactPdf?: PdfRedactor;
  /** Whether a masked PDF keeps its layout (performance setting); default true. */
  readonly pdfLayout?: () => boolean;
}

interface Scanned {
  readonly file: File;
  readonly scan: FileScan;
}

const sum = (list: readonly Analysis[]): Counts => {
  const out: Counts = {};
  for (const a of list) for (const [k, n] of Object.entries(a.counts) as [keyof Counts, number][]) out[k] = (out[k] ?? 0) + n;
  return out;
};

async function scan(file: File, hooks: UploadHooks): Promise<Scanned> {
  // Check the size before reading the file into memory.
  if (file.size > MAX_FILE_BYTES) return { file, scan: { status: "unreadable", reason: "too-big" } };
  try {
    // Copy into a buffer owned by the content script. In Firefox the page's
    // ArrayBuffer is behind an Xray wrapper: subarray()/slice() on it throw
    // "Permission denied to access property constructor".
    const page = new Uint8Array(await file.arrayBuffer());
    const bytes = new Uint8Array(page.length);
    bytes.set(page);
    return { file, scan: await scanFile({ name: file.name, type: file.type, bytes }, hooks.ack, hooks.readPdf, hooks.redactPdf) };
  } catch {
    return { file, scan: { status: "unreadable", reason: "damaged" } };
  }
}

/**
 * Decides what to attach: the same files, masked copies, or nothing (null).
 * Never throws.
 */
export async function reviewFiles(files: readonly File[], hooks: UploadHooks): Promise<File[] | null> {
  const scanned = await Promise.all(files.map((f) => scan(f, hooks)));
  const flagged = scanned.filter((s) => s.scan.status === "read" && needsPrompt(s.scan.analysis));
  const unreadable = scanned.flatMap((s) => (s.scan.status === "unreadable" ? [{ name: s.file.name, reason: s.scan.reason as UnreadableReason }] : []));
  const analyses = flagged.map((s) => (s.scan.status === "read" ? s.scan.analysis : null)!);
  if (!flagged.length && !unreadable.length) return [...files];

  const counts = sum(analyses);
  const level: RiskLevel = analyses.some((a) => a.risk.level === "high") ? "high" : flagged.length ? "medium" : "none";
  const ackAll = (): void => {
    for (const s of flagged) if (s.scan.status === "read") hooks.acknowledge(s.scan.text, s.scan.analysis);
  };

  if (hooks.mode() === "monitor") {
    if (flagged.length) {
      ackAll();
      hooks.record("monitored", level, counts);
      hooks.notice(counts);
    }
    return [...files];
  }

  const first = flagged[0]?.scan;
  const canMask = flagged.every((s) => s.scan.status === "read" && s.scan.mask);
  const d = await askUser({
    context: "upload",
    level,
    counts,
    files: flagged.map((s) => s.file.name),
    canMask,
    textOnly: flagged.some((s) => s.scan.status === "read" && s.scan.textOnly),
    pdfLayout: hooks.pdfLayout?.() ?? true,
    unreadable,
    ...(first?.status === "read" && canMask ? { excerpt: maskedExcerpt(first.text, first.analysis.findings) } : {}),
  });
  if (flagged.length) hooks.record(d, level, counts);
  if (d === "cancel") return null;
  if (d === "send") {
    ackAll();
    return [...files];
  }
  // Mask: swap each flagged file for its masked copy. If any copy fails its
  // final check, say so and let the user decide again (no masking offered).
  const out: File[] = [];
  const failed: { name: string; reason: UnreadableReason }[] = [];
  for (const s of scanned) {
    if (!flagged.includes(s) || s.scan.status !== "read" || !s.scan.mask) {
      out.push(s.file);
      continue;
    }
    const bytes = await s.scan.mask().catch(() => null);
    if (!bytes) {
      failed.push({ name: s.file.name, reason: "mask-failed" });
      out.push(s.file);
      continue;
    }
    out.push(new File([bytes as Uint8Array<ArrayBuffer>], s.file.name, { type: s.file.type, lastModified: s.file.lastModified }));
  }
  if (!failed.length) return out;
  const again = await askUser({ context: "upload", level: "none", counts: {}, unreadable: failed, canMask: false });
  if (again === "cancel") return null;
  ackAll();
  return out;
}

const toList = (files: readonly File[]): FileList => {
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  return dt.files;
};

const hold = (e: Event): void => {
  e.preventDefault();
  e.stopImmediatePropagation();
};

/** Installs the capture-phase listeners. Our replayed events are untrusted, so they pass. */
export function installUploadGuard(hooks: UploadHooks): void {
  // File picker: the input already holds the files; hold its events, then
  // either restore (possibly masked) files and replay, or clear it.
  const held = new WeakSet<HTMLInputElement>();
  window.addEventListener(
    "input",
    (e) => {
      const input = e.target;
      if (!e.isTrusted || !(input instanceof HTMLInputElement) || input.type !== "file" || !input.files?.length) return;
      held.add(input);
      e.stopImmediatePropagation(); // replayed together with change
    },
    true,
  );
  window.addEventListener(
    "change",
    (e) => {
      const input = e.target;
      if (!e.isTrusted || !(input instanceof HTMLInputElement) || input.type !== "file" || !input.files?.length) return;
      e.stopImmediatePropagation();
      const hadInput = held.delete(input);
      const files = [...input.files];
      void reviewFiles(files, hooks).then((out) => {
        if (!out) {
          input.value = "";
          return;
        }
        if (out.some((f, i) => f !== files[i])) input.files = toList(out);
        if (hadInput) input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
    },
    true,
  );

  // Drag and drop.
  window.addEventListener(
    "drop",
    (e: DragEvent) => {
      if (!e.isTrusted || !e.dataTransfer?.files.length) return;
      hold(e);
      const target = (e.composedPath()[0] as EventTarget | undefined) ?? e.target ?? document;
      const files = [...e.dataTransfer.files];
      const init = { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY };
      void reviewFiles(files, hooks).then((out) => {
        if (!out) {
          target.dispatchEvent(new DragEvent("dragleave", init)); // let the site hide its drop zone
          return;
        }
        const dt = new DataTransfer();
        for (const f of out) dt.items.add(f);
        target.dispatchEvent(new DragEvent("drop", { ...init, dataTransfer: dt }));
      });
    },
    true,
  );
}

/**
 * Pasted files. Returns true if the paste was taken over (the caller must not
 * handle its text). Pasted images (screenshots, and the picture of the cells
 * that copying from Excel adds next to the text) aren't held: they can't be
 * read, and asking about every screenshot was noise (user decision 2026-12-04).
 * The original paste goes through untouched, and any text in it takes the text path.
 */
export function guardPastedFiles(e: ClipboardEvent, hooks: UploadHooks): boolean {
  const data = e.clipboardData;
  const files = data ? [...data.files] : [];
  if (!files.length) return false;
  if (files.every((f) => f.type.startsWith("image/"))) return false;
  hold(e);
  const target = (e.composedPath()[0] as EventTarget | undefined) ?? e.target ?? document;
  void reviewFiles(files, hooks).then((out) => {
    if (!out) return;
    const dt = new DataTransfer();
    for (const f of out) dt.items.add(f);
    target.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, composed: true, clipboardData: dt }));
  });
  return true;
}
