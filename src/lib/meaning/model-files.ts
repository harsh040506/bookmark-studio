/**
 * Getting the meaning-search model onto this device, once.
 *
 * ## The one download that is not to a library site
 *
 * Everything else the app fetches is a page the person saved. This is the exception, and
 * it is opt-in: nothing here runs until "Search by meaning" is switched on in Settings.
 * It downloads two public files from Hugging Face — a vocabulary and a table of numbers —
 * and keeps them in the browser's cache storage, so the download happens once per browser
 * and search by meaning then works offline. The request carries no bookmark, query or
 * identifier; it is the same request anyone downloading the model makes.
 *
 * Kept out of `api.ts` on purpose: that module routes calls to the extension, the local
 * server or nowhere, and this file has to load from the extension's service worker too,
 * which cannot import it.
 */
import { readTokenizer } from "./tokenizer";
import { readSafetensors, StaticModel } from "./static-model";

/** Where a model's two files live, and what Settings says about it before downloading. */
export interface MeaningModelInfo {
  /** Shown in Settings so people know what they are downloading and whose it is. */
  name: string;
  page: string;
  licence: string;
  /** Rough download size, for the sentence in Settings before anything is fetched. */
  megabytes: number;
  tokenizerUrl: string;
  weightsUrl: string;
}

/**
 * The model meaning search uses: small enough to download once and fast enough to embed a
 * whole library in plain JavaScript.
 */
export const MEANING_MODEL: MeaningModelInfo = {
  name: "potion-base-8M by Minish Lab",
  page: "https://huggingface.co/minishlab/potion-base-8M",
  licence: "MIT",
  megabytes: 30,
  tokenizerUrl: "https://huggingface.co/minishlab/potion-base-8M/resolve/main/tokenizer.json",
  weightsUrl: "https://huggingface.co/minishlab/potion-base-8M/resolve/main/model.safetensors",
};

/** Versioned so a later model can replace this one without reading stale bytes. */
export const MODEL_CACHE = "bookmark-studio-meaning-v1";

/** Told how much of the download has arrived, from 0 to 1. */
export type DownloadProgress = (fraction: number) => void;

/** The model could not be fetched; the message says why in words fit to show. */
export class ModelDownloadError extends Error {}

function cacheStorage(): CacheStorage | null {
  return typeof caches === "undefined" ? null : caches;
}

/** Whether the model is already on this device. */
export async function modelIsStored(info: MeaningModelInfo = MEANING_MODEL): Promise<boolean> {
  const storage = cacheStorage();
  if (!storage) return false;
  const cache = await storage.open(MODEL_CACHE);
  const [tokenizer, weights] = await Promise.all([cache.match(info.tokenizerUrl), cache.match(info.weightsUrl)]);
  return Boolean(tokenizer && weights);
}

/** Removes the downloaded model. Meaning search downloads it again if switched back on. */
export async function forgetModel(): Promise<void> {
  await cacheStorage()?.delete(MODEL_CACHE);
  model = null;
}

async function readStored(cache: Cache | null, url: string): Promise<ArrayBuffer | null> {
  const hit = await cache?.match(url);
  return hit ? hit.arrayBuffer() : null;
}

async function download(url: string, expectedBytes: number, onProgress?: DownloadProgress): Promise<ArrayBuffer> {
  let response: Response;
  try {
    response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
  } catch {
    throw new ModelDownloadError("Couldn't reach Hugging Face to download the model. Check the connection and try again.");
  }
  if (!response.ok) {
    throw new ModelDownloadError(`Hugging Face refused the download (${response.status}). Try again later.`);
  }
  const total = Number(response.headers.get("content-length")) || expectedBytes;
  if (!response.body || !onProgress) return response.arrayBuffer();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress(Math.min(1, received / total));
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}

/** Builds the model from the two files' bytes. Exposed for tests. */
export function modelFromFiles(tokenizerBytes: ArrayBuffer, weightsBytes: ArrayBuffer): StaticModel {
  const tokenizer = readTokenizer(JSON.parse(new TextDecoder().decode(tokenizerBytes)));
  return new StaticModel(tokenizer, readSafetensors(weightsBytes));
}

let model: StaticModel | null = null;
let inflight: Promise<StaticModel | null> | null = null;

/**
 * The model, from this device's cache, or downloaded first when `download` is set.
 *
 * Shared across callers so the settings panel, the search box and the service worker's
 * Claude link do not each read thirty megabytes. A failed load is not kept, so the next
 * attempt starts clean.
 */
export async function loadModel(options: {
  download: boolean;
  onProgress?: DownloadProgress;
  info?: MeaningModelInfo;
}): Promise<StaticModel | null> {
  if (model) return model;
  if (inflight) {
    const pending = await inflight;
    if (pending || !options.download) return pending;
  }
  inflight = readOrDownload(options.info ?? MEANING_MODEL, options.download, options.onProgress).finally(() => {
    inflight = null;
  });
  model = await inflight;
  return model;
}

async function readOrDownload(
  info: MeaningModelInfo,
  allowDownload: boolean,
  onProgress?: DownloadProgress,
): Promise<StaticModel | null> {
  const storage = cacheStorage();
  const cache = storage ? await storage.open(MODEL_CACHE) : null;
  let tokenizerBytes = await readStored(cache, info.tokenizerUrl);
  let weightsBytes = await readStored(cache, info.weightsUrl);
  if (tokenizerBytes && weightsBytes) return modelFromFiles(tokenizerBytes, weightsBytes);
  if (!allowDownload) return null;

  const tokenizerShare = 0.05;
  tokenizerBytes ??= await download(info.tokenizerUrl, 700_000, (fraction) => onProgress?.(fraction * tokenizerShare));
  weightsBytes ??= await download(info.weightsUrl, info.megabytes * 1_000_000, (fraction) =>
    onProgress?.(tokenizerShare + fraction * (1 - tokenizerShare)),
  );
  // Read before storing, so a broken download is not kept and served from cache forever.
  const built = modelFromFiles(tokenizerBytes, weightsBytes);
  await cache?.put(info.tokenizerUrl, new Response(tokenizerBytes));
  await cache?.put(info.weightsUrl, new Response(weightsBytes));
  return built;
}

/** For tests: forget the shared model without touching the cache. */
export function resetLoadedModel(): void {
  model = null;
}
