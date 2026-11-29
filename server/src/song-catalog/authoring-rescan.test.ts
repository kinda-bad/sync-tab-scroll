import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ServerMessage } from '@sync-tab-scroll/shared';
import type { HandlerContext } from '../context.js';
import { makeTestContext } from '../test-context.js';
import { CatalogStore } from './catalog-store.js';
import { rescanAndBroadcastCatalog } from './authoring-rescan.js';

let catalogRoot: string;

beforeEach(() => {
  catalogRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'authoring-rescan-'));
});

afterEach(() => {
  fs.rmSync(catalogRoot, { recursive: true, force: true });
});

function writeSong(dirName: string) {
  const songDir = path.join(catalogRoot, dirName);
  fs.mkdirSync(songDir, { recursive: true });
  fs.writeFileSync(
    path.join(songDir, 'meta.json'),
    JSON.stringify({ name: 'Song', artist: 'Artist', parts: [{ instrumentName: 'Guitar', trackIndex: 0 }], lyricsTrackIndex: null, lyricsLineIndex: null, lyricLineBreaks: null }),
  );
  fs.writeFileSync(path.join(songDir, 'song.gp'), '');
}

async function makeCtx(requireSongConsent = false): Promise<HandlerContext> {
  return makeTestContext({ catalogStore: await CatalogStore.fromDisk(catalogRoot, requireSongConsent) });
}

describe('rescanAndBroadcastCatalog (T005)', () => {
  it('rescans the catalog store and re-broadcasts `catalog` to a session whose visible set grew', async () => {
    const ctx = await makeCtx();
    const session = ctx.sessionStore.create('host-1');
    const broadcasts: ServerMessage[] = [];
    ctx.connections.broadcast = (_code, build) => broadcasts.push(build('host-1'));

    writeSong('creep'); // added to the filesystem AFTER the store's first scan

    await rescanAndBroadcastCatalog(ctx);

    expect(ctx.catalogStore.get().songs.map((s) => s.id)).toEqual(['creep']);
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0]).toMatchObject({ type: 'catalog' });
    expect((broadcasts[0] as { songs: { id: string }[] }).songs.map((s) => s.id)).toEqual(['creep']);
  });

  it('does not re-broadcast to a session whose visible set is unchanged', async () => {
    writeSong('creep');
    const ctx = await makeCtx(); // already includes 'creep'
    ctx.sessionStore.create('host-1');
    const broadcasts: ServerMessage[] = [];
    ctx.connections.broadcast = (_code, build) => broadcasts.push(build('host-1'));

    await rescanAndBroadcastCatalog(ctx); // re-scan finds the same songs

    expect(broadcasts).toEqual([]);
  });

  it("rescans with the store's requireSongConsent setting", async () => {
    const ctx = await makeCtx(true);
    ctx.sessionStore.create('host-1');
    ctx.connections.broadcast = () => {};

    writeSong('creep'); // no consent record written

    await rescanAndBroadcastCatalog(ctx);

    expect(ctx.catalogStore.get().songs).toEqual([]); // dropped — requireSongConsent enabled
  });
});
