/**
 * Meaning search's state for one page: whether the model is here, the vectors, progress.
 *
 * Framework-free so the search box and the settings panel read the same object without
 * threading it through the component tree, and so a test can drive it without React.
 */
import { MeaningIndex, scoresById, type MeaningSource } from "./meaning-index";
import { forgetModel, loadModel, modelIsStored } from "./model-files";

/**
 * Where meaning search stands: switched off, reading the model from this device, fetching
 * it, embedding the library, usable, or stopped by an error.
 */
export type MeaningPhase = "off" | "loading" | "downloading" | "indexing" | "ready" | "failed";

/** What the settings panel and the search box show about meaning search. */
export interface MeaningStatus {
  phase: MeaningPhase;
  /** 0..1 while downloading. */
  progress: number;
  /** Why the last start failed, in words fit to show. */
  error: string | null;
  /** Rows with a vector. */
  indexed: number;
  /** Bumped whenever the vectors change, so a search re-runs against them. */
  version: number;
}

export { meaningSources } from "./meaning-index";

const INITIAL: MeaningStatus = { phase: "off", progress: 0, error: null, indexed: 0, version: 0 };

/**
 * Owns the model and the index for one page. Starting and stopping can overlap; a session
 * number makes sure only the latest start ever writes its result.
 */
export class MeaningStore {
  private status: MeaningStatus = INITIAL;
  private readonly listeners = new Set<() => void>();
  private index: MeaningIndex | null = null;
  private wanted = false;
  private pending: MeaningSource[] | null = null;
  private syncing = false;
  /** Guards against a stop-then-start finishing the first load into the second session. */
  private session = 0;

  constructor(private readonly load: typeof loadModel = loadModel, private readonly stored = modelIsStored) {}

  getStatus = (): MeaningStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<MeaningStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Loads the model (downloading it the first time) and starts embedding. */
  async start(): Promise<void> {
    if (this.wanted && this.status.phase !== "failed") return;
    this.wanted = true;
    const session = ++this.session;
    this.set({ phase: (await this.stored().catch(() => false)) ? "loading" : "downloading", progress: 0, error: null });
    try {
      const model = await this.load({
        download: true,
        onProgress: (progress) => {
          if (session === this.session) this.set({ progress });
        },
      });
      if (session !== this.session) return;
      if (!model) throw new Error("The model could not be loaded.");
      this.index = new MeaningIndex(model);
      this.set({ phase: "indexing", progress: 1 });
      await this.drain();
    } catch (error) {
      if (session !== this.session) return;
      this.set({ phase: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** Drops the index and returns to "off". The downloaded model stays on the device. */
  stop(): void {
    this.wanted = false;
    this.session += 1;
    this.index = null;
    this.pending = null;
    this.set({ ...INITIAL, version: this.status.version + 1 });
  }

  /** Stops, and removes the downloaded model from this browser. */
  async forget(): Promise<void> {
    this.stop();
    await forgetModel();
  }

  /** Hands over the library as it now is. Embeds what changed once the model is ready. */
  update(sources: MeaningSource[]): void {
    this.pending = sources;
    if (this.index) void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.syncing || !this.index) return;
    this.syncing = true;
    const session = this.session;
    try {
      while (this.pending && this.index && session === this.session) {
        const sources = this.pending;
        this.pending = null;
        const changed = await this.index.syncInSteps(sources);
        if (session !== this.session || !this.index) return;
        if (changed || this.status.phase !== "ready") {
          this.set({ phase: "ready", indexed: this.index.size, version: this.status.version + 1 });
        }
      }
      if (this.index && this.status.phase === "indexing") {
        this.set({ phase: "ready", indexed: this.index.size, version: this.status.version + 1 });
      }
    } finally {
      this.syncing = false;
    }
  }

  /** Closeness in meaning to a query, by bookmark id, or null when not ready. */
  scores(text: string): Map<string, number> | null {
    if (!this.index || this.status.phase !== "ready" || !text.trim()) return null;
    return scoresById(this.index.search(text));
  }

  /** Rows closest in meaning to one bookmark, by id, or null when not ready. */
  similar(id: string): Map<string, number> | null {
    if (!this.index || this.status.phase !== "ready") return null;
    return scoresById(this.index.similar(id));
  }
}

/** The page's one store, read by `useMeaning`, the settings panel and the search box. */
export const meaningStore = new MeaningStore();
