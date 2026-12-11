/**
 * Runs before the server modules load, because they read their settings from the environment
 * at import time. Screenshots go in the app's own data folder rather than beside the program,
 * which Windows installs read-only under Program Files.
 */
import path from "node:path";
import { app } from "electron";

// A separate library for a test run (`scripts/smoke-desktop.mjs`), or a copy kept on a USB stick.
if (process.env.BOOKMARK_STUDIO_DATA_DIR) app.setPath("userData", path.resolve(process.env.BOOKMARK_STUDIO_DATA_DIR));

process.env.NODE_ENV ??= "production";
process.env.SCREENSHOT_CACHE_DIR ??= path.join(app.getPath("userData"), "screenshots");
