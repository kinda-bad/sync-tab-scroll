import { test, expect } from '@playwright/experimental-ct-svelte';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogSong, Session } from '@sync-tab-scroll/shared';
import AppHarness from '../test-harness/AppHarness.svelte';

/**
 * A modal taller than the screen scrolls inside itself and ends above the
 * Bar (which stays usable on top), so its last row can always be reached (user, 2026-11-28: on a narrow phone, a song with many
 * parts left the last part unreachable in Song & part).
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gpBuffer = fs.readFileSync(path.resolve(__dirname, '../../test-fixtures/synthetic-song.gp'));

const parts = Array.from({ length: 13 }, (_, i) => ({ instrumentName: `Player ${i + 1} (Backing Vocals)`, trackIndex: i }));
const song: CatalogSong = {
  id: 'many',
  catalogueId: 'default',
  name: 'Many Parts',
  artist: 'Fixture',
  gpFilePath: '/fixture.gp',
  parts,
  lyricsLrc: null,
  lyricsTrackIndex: null,
  lyricsLineIndex: null,
  lyricLineBreaks: null,
  recordingPath: null,
  syncPoints: null,
};
const session: Session = {
  code: 'ABCD',
  selectedSong: 'many',
  availableParts: parts,
  participants: [
    { id: 'p1', displayName: 'Alice', role: 'host', connectionStatus: 'connected', selectedPart: null, readiness: 'no-part', joinedAt: 0, userId: null },
  ],
  hostId: 'p1',
  playbackState: { status: 'stopped', tickPosition: 0, bpm: 120, serverTimestamp: 0 },
  countInEnabled: false,
  playbackSource: 'synth',
  lobbyCursorTick: null,
  spotlightMode: false,
  pendingHostRequest: null,
  unlockedCatalogueIds: [],
  hostBarsPerRow: null,
  earlyStopTick: null,
  startMarkerBar: null,
};

for (const size of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
]) {
  test(`at ${size.width}x${size.height} the last part in Song & part can be scrolled into view above the Bar`, async ({ mount, page }) => {
    await page.setViewportSize(size);
    await page.route('**/fixture.gp', (route) => route.fulfill({ body: gpBuffer, contentType: 'application/octet-stream' }));
    await mount(AppHarness);
    await page.evaluate(
      ({ session, song }) => {
        const store = (window as unknown as { __clientStore: { update: (fn: (s: unknown) => unknown) => void } }).__clientStore;
        const wsClient = (window as unknown as { __wsClient: unknown }).__wsClient;
        store.update((s) => ({ ...(s as object), view: 'lobby', session, selfParticipantId: 'p1', catalog: [song], wsClient }));
      },
      { session, song },
    );
    const dialog = page.getByRole('dialog', { name: /Song & part/i });
    await expect(dialog).toBeVisible();
    await page.locator('.modal-body').evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const g = await page.evaluate(() => {
      const rows = document.querySelectorAll('.modal-body li');
      const lastRow = rows[rows.length - 1];
      const last = lastRow.getBoundingClientRect();
      const panel = document.querySelector('.modal-panel')!.getBoundingClientRect();
      const bar = document.querySelector('.bar-wrap')!.getBoundingClientRect();
      const hit = document.elementFromPoint(last.left + 10, last.bottom - 4);
      return { lastBottom: last.bottom, panelBottom: panel.bottom, barTop: bar.top, onTop: !!hit && lastRow.contains(hit) };
    });
    expect(g.lastBottom).toBeLessThanOrEqual(g.panelBottom + 1);
    expect(g.panelBottom).toBeLessThanOrEqual(g.barTop + 1);
    expect(g.onTop).toBe(true);
  });
}
