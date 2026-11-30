import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { makeTestContext } from '../test-context.js';
import { gitBlobSha, type CatalogSource } from './catalog-sync.js';
import { createCatalogSync } from './catalog-sync-service.js';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-sync-service-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const CONFIG = { repo: 'band/catalog', branch: 'main', githubToken: 't', webhookSecret: 's' };

function source(files: Record<string, string>): CatalogSource {
  return {
    headCommit: async () => 'abcdef1234',
    listFiles: async () => Object.entries(files).map(([p, c]) => ({ path: p, sha: gitBlobSha(Buffer.from(c)) })),
    readBlob: async (sha) => Buffer.from(Object.values(files).find((c) => gitBlobSha(Buffer.from(c)) === sha)!),
  };
}

describe('createCatalogSync', () => {
  it('syncs, logs, and rescans the catalog only when something changed', async () => {
    const ctx = makeTestContext();
    const rescan = vi.spyOn(ctx.catalogStore, 'rescan');
    const log = vi.fn();
    const syncer = createCatalogSync(ctx, root, CONFIG, source({ 'band/a/meta.json': '{}' }), log);

    syncer.request();
    await syncer.idle();
    expect(fs.readFileSync(path.join(root, 'band/a/meta.json'), 'utf8')).toBe('{}');
    expect(rescan).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('[catalog-sync] band/catalog@abcdef1: 1 written, 0 deleted');

    syncer.request();
    await syncer.idle();
    expect(rescan).toHaveBeenCalledTimes(1);
  });
});
