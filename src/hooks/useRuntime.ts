/**
 * Lets components follow which backend is answering as it changes, for example when the
 * extension is installed or the local server started while the app is open.
 */
import { useSyncExternalStore } from "react";

import { getRuntime, subscribeRuntime, type RuntimeState } from "@/lib/runtime";

/** Which backend is answering network questions right now (see `lib/runtime.ts`). Live. */
export function useRuntime(): RuntimeState {
  return useSyncExternalStore(subscribeRuntime, getRuntime, getRuntime);
}
