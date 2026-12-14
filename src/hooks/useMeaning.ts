/**
 * React's view of meaning search: its progress, and the switch that starts and stops the
 * shared store in `lib/meaning/meaning-store.ts`. The store lives outside React so the model
 * and its index survive remounts.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { LibraryIndex } from "../lib/engine";
import { meaningSources, meaningStore, type MeaningStatus } from "../lib/meaning/meaning-store";

/** Meaning search's progress, for the settings panel and the search box. */
export function useMeaningStatus(): MeaningStatus {
  return useSyncExternalStore(meaningStore.subscribe, meaningStore.getStatus, meaningStore.getStatus);
}

/**
 * Keeps meaning search running while the setting is on, fed with the library as it is.
 *
 * The rows are handed over on every new index rather than diffed here: the store compares
 * each row's text with what it last embedded, which is a string comparison per row and
 * far cheaper than embedding anything.
 */
export function useMeaning(enabled: boolean, index: LibraryIndex): MeaningStatus {
  const status = useMeaningStatus();

  useEffect(() => {
    if (enabled) void meaningStore.start();
    else if (meaningStore.getStatus().phase !== "off") meaningStore.stop();
  }, [enabled]);

  useEffect(() => {
    if (enabled) meaningStore.update(meaningSources(index));
  }, [enabled, index]);

  return status;
}
