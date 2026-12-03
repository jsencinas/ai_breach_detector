// Minimal ReadableStream for pdf.js in Firefox content scripts. There, Web
// APIs come from the page through Xray wrappers, and the page's ReadableStream
// can't read an underlying source created by the content script ("Permission
// denied to access property autoAllocateChunkSize"). pdf.js only needs:
// start/pull/cancel sources, a size/highWaterMark strategy, enqueue/close/
// error/desiredSize on the controller, and read/cancel/releaseLock on a reader.
// Installed only when the native constructor fails (see installStreamsIfNeeded).

interface Source<T> {
  start?(c: Controller<T>): unknown;
  pull?(c: Controller<T>): unknown;
  cancel?(reason: unknown): unknown;
}
interface Strategy<T> {
  highWaterMark?: number;
  size?(chunk: T): number;
}
interface Controller<T> {
  readonly desiredSize: number | null;
  enqueue(chunk: T): void;
  close(): void;
  error(e: unknown): void;
}
type Result<T> = { value: T; done: false } | { value: undefined; done: true };

export class MiniReadableStream<T = unknown> {
  #queue: { chunk: T; size: number }[] = [];
  #queued = 0;
  #state: "readable" | "closed" | "errored" = "readable";
  #error: unknown;
  #started = false;
  #pulling = false;
  #pullAgain = false;
  #waiting: { resolve: (r: Result<T>) => void; reject: (e: unknown) => void }[] = [];
  #closeRequested = false;
  #source: Source<T>;
  #hwm: number;
  #size: (chunk: T) => number;
  #controller: Controller<T>;

  constructor(source: Source<T> = {}, strategy: Strategy<T> = {}) {
    this.#source = source;
    this.#hwm = strategy.highWaterMark ?? 1;
    this.#size = strategy.size ?? (() => 1);
    const self = this;
    this.#controller = {
      get desiredSize() {
        return self.#state === "errored" ? null : self.#state === "closed" ? 0 : self.#hwm - self.#queued;
      },
      enqueue: (chunk) => this.#enqueue(chunk),
      close: () => this.#requestClose(),
      error: (e) => this.#fail(e),
    };
    Promise.resolve()
      .then(() => source.start?.(this.#controller))
      .then(
        () => {
          this.#started = true;
          this.#maybePull();
        },
        (e) => this.#fail(e),
      );
  }

  #enqueue(chunk: T): void {
    if (this.#state !== "readable" || this.#closeRequested) throw new TypeError("stream is not readable");
    const waiter = this.#waiting.shift();
    if (waiter) waiter.resolve({ value: chunk, done: false });
    else {
      const size = this.#size(chunk);
      this.#queue.push({ chunk, size });
      this.#queued += size;
    }
    this.#maybePull();
  }

  #requestClose(): void {
    if (this.#state !== "readable" || this.#closeRequested) return;
    this.#closeRequested = true;
    if (!this.#queue.length) this.#finishClose();
  }

  #finishClose(): void {
    this.#state = "closed";
    for (const w of this.#waiting.splice(0)) w.resolve({ value: undefined, done: true });
  }

  #fail(e: unknown): void {
    if (this.#state !== "readable") return;
    this.#state = "errored";
    this.#error = e;
    this.#queue = [];
    this.#queued = 0;
    for (const w of this.#waiting.splice(0)) w.reject(e);
  }

  #maybePull(): void {
    if (!this.#started || this.#state !== "readable" || this.#closeRequested || !this.#source.pull) return;
    const want = this.#waiting.length > 0 || this.#hwm - this.#queued > 0;
    if (!want) return;
    if (this.#pulling) {
      this.#pullAgain = true;
      return;
    }
    this.#pulling = true;
    Promise.resolve()
      .then(() => this.#source.pull!(this.#controller))
      .then(
        () => {
          this.#pulling = false;
          if (this.#pullAgain) {
            this.#pullAgain = false;
            this.#maybePull();
          }
        },
        (e) => this.#fail(e),
      );
  }

  #read(): Promise<Result<T>> {
    if (this.#state === "errored") return Promise.reject(this.#error);
    const next = this.#queue.shift();
    if (next) {
      this.#queued -= next.size;
      if (this.#closeRequested && !this.#queue.length) this.#finishClose();
      else this.#maybePull();
      return Promise.resolve({ value: next.chunk, done: false });
    }
    if (this.#state === "closed") return Promise.resolve({ value: undefined, done: true });
    const p = new Promise<Result<T>>((resolve, reject) => this.#waiting.push({ resolve, reject }));
    this.#maybePull();
    return p;
  }

  async #cancel(reason: unknown): Promise<void> {
    if (this.#state === "closed") return;
    if (this.#state === "errored") throw this.#error;
    this.#queue = [];
    this.#queued = 0;
    this.#finishClose();
    await this.#source.cancel?.(reason);
  }

  getReader(): { read(): Promise<Result<T>>; cancel(reason?: unknown): Promise<void>; releaseLock(): void; readonly closed: Promise<void> } {
    return {
      read: () => this.#read(),
      cancel: (reason?: unknown) => this.#cancel(reason),
      releaseLock: () => undefined,
      closed: Promise.resolve(),
    };
  }

  cancel(reason?: unknown): Promise<void> {
    return this.#cancel(reason);
  }
}

/** Swaps in MiniReadableStream when the native constructor can't take our sources. */
export function installStreamsIfNeeded(): boolean {
  try {
    new ReadableStream({ start() {} });
    return false;
  } catch {
    (globalThis as { ReadableStream?: unknown }).ReadableStream = MiniReadableStream;
    return true;
  }
}
