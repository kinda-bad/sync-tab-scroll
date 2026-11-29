import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Node-only helpers for the workspace's operator CLIs (pipeline and server).
// Reached through the `@sync-tab-scroll/shared/cli` subpath, never the package
// barrel, so `node:` imports stay out of the client bundle.

/**
 * Whether the module at `moduleUrl` (its `import.meta.url`) is the script Node
 * was started with (`argv1`, normally `process.argv[1]`). Compares file URLs
 * built with `pathToFileURL`, so paths with spaces or other escaped characters
 * match, and resolves symlinks first, since Node reports `import.meta.url` at
 * the real path while a pnpm `.bin` shim or workspace link starts it through a
 * symlink.
 */
export function isMain(moduleUrl: string, argv1: string | undefined): boolean {
  if (!argv1) return false;
  try {
    return pathToFileURL(realpathSync(argv1)).href === moduleUrl;
  } catch {
    return false;
  }
}

/**
 * Runs `main` when the calling module is the entry point (`isMain`), printing a
 * failure's message and exiting 1. Usage, at the bottom of a CLI module:
 * `runCli(import.meta.url, main);`
 */
export function runCli(moduleUrl: string, main: () => Promise<void>, argv1: string | undefined = process.argv[1]): Promise<void> | undefined {
  if (!isMain(moduleUrl, argv1)) return undefined;
  return main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
