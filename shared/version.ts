/**
 * The version, for code that is not built by Vite.
 *
 * The app's own pages get the version injected from `package.json` at build time. The local
 * server is bundled separately, so it reads the number from here instead.
 * `server/__tests__/version.test.ts` fails if this and `package.json` ever disagree, so a
 * release that bumps one and forgets the other cannot pass CI.
 */
export const VERSION = "8.0.0";

/** "8", for the name the local server gives the sites it reads. */
export const MAJOR_VERSION = VERSION.split(".")[0];
