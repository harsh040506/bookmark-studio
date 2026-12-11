/**
 * Somewhere for the extension's fire-and-forget promises to fail.
 *
 * The service worker starts work it doesn't wait for: dialling Claude when it wakes,
 * opening the library from a menu, re-injecting the bridge after an update. A rejection
 * nobody handles shows up on the browser's extension errors page as "Uncaught (in
 * promise)", with no hint of what failed, so every such promise goes through `settle`.
 */
import { log } from "../lib/log";

/**
 * Chrome's own refusal when an extension call reaches a service worker that is being
 * started, replaced or stopped, most often just after the extension is reloaded or
 * updated (crbug.com/341232995). Nothing the extension did causes it, and the next event
 * that wakes the worker makes the call again, so it is noted quietly rather than as a
 * fault.
 */
export function isWorkerRestart(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return message === "No SW";
}

/** Lets a promise run on its own, logging how it failed instead of leaving it unhandled. */
export function settle(promise: Promise<unknown>, event: string): void {
  promise.catch((error: unknown) => {
    if (isWorkerRestart(error)) log.info(event, { error: "the browser was restarting the extension" });
    else log.warn(event, { error });
  });
}
