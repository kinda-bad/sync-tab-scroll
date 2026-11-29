import * as path from 'node:path';

/**
 * Joins `segments` onto `root` and confirms the result lands strictly inside
 * `root` (constitution IX: a path built from user input is confirmed to stay
 * under its intended root). Throws otherwise, including when the result is
 * `root` itself. This backs up the slug allow-list rather than replacing it.
 * Lives in the pipeline, not `packages/shared`, because it needs `node:path`
 * and the client bundles shared; the server already depends on the pipeline.
 */
export function resolveUnder(root: string, ...segments: string[]): string {
  const base = path.resolve(root);
  const resolved = path.resolve(base, ...segments);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error(`Refusing a path outside ${base}: ${segments.join('/')}`);
  }
  return resolved;
}
