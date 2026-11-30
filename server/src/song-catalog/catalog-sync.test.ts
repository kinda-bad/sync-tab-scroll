import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BACKUP_DIR, BACKUPS_KEPT, CatalogSyncer, gitBlobSha, MANIFEST_FILE, STAGING_DIR, syncCatalog, type CatalogSource } from './catalog-sync.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-sync-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** An in-memory catalog repo: each commit is a map of path -> file contents. */
function fakeSource(commits: Record<string, Record<string, string>>, head: string) {
  const blobs = new Map<string, Buffer>();
  for (const files of Object.values(commits)) {
    for (const content of Object.values(files)) blobs.set(gitBlobSha(Buffer.from(content)), Buffer.from(content));
  }
  const source = {
    head,
    readBlob: vi.fn(async (sha: string) => {
      const blob = blobs.get(sha);
      if (!blob) throw new Error(`no blob ${sha}`);
      return blob;
    }),
    async headCommit() {
      return source.head;
    },
    async listFiles(commit: string) {
      return Object.entries(commits[commit]).map(([p, content]) => ({ path: p, sha: gitBlobSha(Buffer.from(content)) }));
    },
  };
  return source satisfies CatalogSource;
}

function write(rel: string, content: string) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
}

function read(rel: string) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

describe('gitBlobSha', () => {
  it('matches git hash-object', () => {
    // `printf 'hello\n' | git hash-object --stdin`
    expect(gitBlobSha(Buffer.from('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a');
  });
});

describe('syncCatalog', () => {
  it('writes every file of the head commit into an empty root and records a manifest', async () => {
    const source = fakeSource({ c1: { 'band/song/meta.json': '{}', 'band/catalogue.json': '{"k":1}' } }, 'c1');

    const result = await syncCatalog(root, source);

    expect(read('band/song/meta.json')).toBe('{}');
    expect(read('band/catalogue.json')).toBe('{"k":1}');
    expect(result).toEqual({ commit: 'c1', written: ['band/catalogue.json', 'band/song/meta.json'], deleted: [], backedUp: [] });
    expect(JSON.parse(read(MANIFEST_FILE))).toEqual({
      commit: 'c1',
      files: { 'band/catalogue.json': gitBlobSha(Buffer.from('{"k":1}')), 'band/song/meta.json': gitBlobSha(Buffer.from('{}')) },
    });
    expect(fs.existsSync(path.join(root, STAGING_DIR))).toBe(false);
  });

  it('downloads only files whose content differs', async () => {
    write('band/song/meta.json', '{}');
    const source = fakeSource({ c1: { 'band/song/meta.json': '{}', 'band/song/lyrics.lrc': 'la' } }, 'c1');

    const result = await syncCatalog(root, source);

    expect(result.written).toEqual(['band/song/lyrics.lrc']);
    expect(source.readBlob).toHaveBeenCalledTimes(1);
  });

  it('deletes a file only when the previous sync wrote it and the new commit dropped it', async () => {
    const source = fakeSource({ c1: { 'band/old/meta.json': 'old', 'band/keep/meta.json': 'keep' }, c2: { 'band/keep/meta.json': 'keep' } }, 'c1');
    await syncCatalog(root, source);
    write('band/keep/recording.mp3', 'audio'); // not in git
    write('band/uploaded/meta.json', 'uploaded in the app'); // not in git

    source.head = 'c2';
    const result = await syncCatalog(root, source);

    expect(result.deleted).toEqual(['band/old/meta.json']);
    expect(fs.existsSync(path.join(root, 'band/old'))).toBe(false); // emptied directory removed
    expect(read('band/keep/recording.mp3')).toBe('audio');
    expect(read('band/uploaded/meta.json')).toBe('uploaded in the app');
  });

  it('deletes nothing on the first sync, even files the commit lacks', async () => {
    write('band/song/recording.mp3', 'audio');
    write('band/other/meta.json', 'local only');

    const result = await syncCatalog(root, fakeSource({ c1: { 'band/song/meta.json': '{}' } }, 'c1'));

    expect(result.deleted).toEqual([]);
    expect(read('band/other/meta.json')).toBe('local only');
  });

  it('overwrites a changed tracked file', async () => {
    write('band/song/meta.json', 'stale');
    await syncCatalog(root, fakeSource({ c1: { 'band/song/meta.json': 'fresh' } }, 'c1'));
    expect(read('band/song/meta.json')).toBe('fresh');
  });

  it('changes nothing when a download fails partway', async () => {
    write('band/a/meta.json', 'old a');
    const source = fakeSource({ c1: { 'band/a/meta.json': 'new a', 'band/b/meta.json': 'new b' } }, 'c1');
    source.readBlob.mockImplementation(async (sha: string) => {
      if (sha === gitBlobSha(Buffer.from('new b'))) throw new Error('network down');
      return Buffer.from('new a');
    });

    await expect(syncCatalog(root, source)).rejects.toThrow('network down');
    expect(read('band/a/meta.json')).toBe('old a');
    expect(fs.existsSync(path.join(root, 'band/b'))).toBe(false);
    expect(fs.existsSync(path.join(root, MANIFEST_FILE))).toBe(false);
    expect(fs.existsSync(path.join(root, STAGING_DIR))).toBe(false);
  });

  it("refuses a blob whose content doesn't match its hash", async () => {
    const source = fakeSource({ c1: { 'band/a/meta.json': 'real' } }, 'c1');
    source.readBlob.mockResolvedValue(Buffer.from('tampered'));

    await expect(syncCatalog(root, source)).rejects.toThrow(/hash/);
    expect(fs.existsSync(path.join(root, 'band'))).toBe(false);
  });

  it.each(['../escape.txt', '/abs/meta.json', 'band/../../x', 'band//x', 'band\\x'])('refuses the whole sync for an unsafe path %s', async (bad) => {
    const source = fakeSource({ c1: { 'band/a/meta.json': 'ok', [bad]: 'evil' } }, 'c1');
    await expect(syncCatalog(root, source)).rejects.toThrow(/path/);
    expect(fs.existsSync(path.join(root, 'band'))).toBe(false);
  });

  it('skips dot paths (repo files such as .gitignore, and its own manifest name)', async () => {
    const source = fakeSource({ c1: { '.gitignore': '*.mp3', 'band/.hidden/x': 'x', [MANIFEST_FILE]: 'fake', 'band/a/meta.json': 'ok' } }, 'c1');

    const result = await syncCatalog(root, source);

    expect(result.written).toEqual(['band/a/meta.json']);
    expect(fs.existsSync(path.join(root, '.gitignore'))).toBe(false);
    expect(Object.keys(JSON.parse(read(MANIFEST_FILE)).files)).toEqual(['band/a/meta.json']);
  });

  it("skips the repo's top-level files (its docs, which /catalog/ would otherwise serve)", async () => {
    const source = fakeSource({ c1: { 'LISTENING-NOTES.md': 'private', 'README.md': 'r', 'band/a/meta.json': 'ok' } }, 'c1');

    const result = await syncCatalog(root, source);

    expect(result.written).toEqual(['band/a/meta.json']);
    expect(fs.existsSync(path.join(root, 'LISTENING-NOTES.md'))).toBe(false);
  });

  it('refuses to sync a root that is a git checkout', async () => {
    fs.mkdirSync(path.join(root, '.git'));
    await expect(syncCatalog(root, fakeSource({ c1: { 'band/a/meta.json': 'ok' } }, 'c1'))).rejects.toThrow(/\.git/);
    expect(fs.existsSync(path.join(root, 'band'))).toBe(false);
  });

  it('clears a staging directory left by an interrupted sync', async () => {
    write(`${STAGING_DIR}/leftover`, 'x');
    await syncCatalog(root, fakeSource({ c1: { 'band/a/meta.json': 'ok' } }, 'c1'));
    expect(fs.existsSync(path.join(root, STAGING_DIR))).toBe(false);
  });

  it('reports nothing written or deleted when already in sync', async () => {
    const source = fakeSource({ c1: { 'band/a/meta.json': 'ok' } }, 'c1');
    await syncCatalog(root, source);
    expect(await syncCatalog(root, source)).toEqual({ commit: 'c1', written: [], deleted: [], backedUp: [] });
  });

  describe('backups', () => {
    const at = (iso: string) => () => new Date(iso);

    it('backs up a file it overwrites that the last sync did not write (first sync, or an in-app upload)', async () => {
      write('band/song/meta.json', 'uploaded in the app');

      const result = await syncCatalog(root, fakeSource({ c1abcdef9: { 'band/song/meta.json': 'from git' } }, 'c1abcdef9'), at('2026-12-01T10:00:00.000Z'));

      expect(result.backedUp).toEqual(['band/song/meta.json']);
      const dir = `${BACKUP_DIR}/2026-12-01T10-00-00-000Z-c1abcde`;
      expect(read(`${dir}/band/song/meta.json`)).toBe('uploaded in the app');
      expect(read('band/song/meta.json')).toBe('from git');
    });

    it("doesn't back up a file exactly as the last sync wrote it (git has that version)", async () => {
      const source = fakeSource({ c1: { 'band/a/meta.json': 'v1', 'band/b/meta.json': 'b' }, c2: { 'band/a/meta.json': 'v2' } }, 'c1');
      await syncCatalog(root, source);

      source.head = 'c2';
      const result = await syncCatalog(root, source);

      expect(result).toMatchObject({ written: ['band/a/meta.json'], deleted: ['band/b/meta.json'], backedUp: [] });
      expect(fs.existsSync(path.join(root, BACKUP_DIR))).toBe(false);
    });

    it('backs up a synced file that was changed on the server before overwriting or deleting it', async () => {
      const source = fakeSource({ c1: { 'band/a/meta.json': 'v1', 'band/b/meta.json': 'b' }, c2: { 'band/a/meta.json': 'v2' } }, 'c1');
      await syncCatalog(root, source);
      write('band/a/meta.json', 'hand fix');
      write('band/b/meta.json', 'hand fix b');

      source.head = 'c2';
      const result = await syncCatalog(root, source, at('2026-12-02T00:00:00.000Z'));

      expect(result.backedUp).toEqual(['band/a/meta.json', 'band/b/meta.json']);
      const dir = `${BACKUP_DIR}/2026-12-02T00-00-00-000Z-c2`;
      expect(read(`${dir}/band/a/meta.json`)).toBe('hand fix');
      expect(read(`${dir}/band/b/meta.json`)).toBe('hand fix b');
    });

    it(`keeps only the newest ${BACKUPS_KEPT} backups`, async () => {
      for (let i = 0; i < BACKUPS_KEPT + 3; i++) write(`${BACKUP_DIR}/2026-01-${String(i + 1).padStart(2, '0')}T00-00-00-000Z-old/x`, 'x');
      write('band/a/meta.json', 'local');

      await syncCatalog(root, fakeSource({ c1: { 'band/a/meta.json': 'git' } }, 'c1'), at('2026-12-01T00:00:00.000Z'));

      const kept = fs.readdirSync(path.join(root, BACKUP_DIR)).sort();
      expect(kept).toHaveLength(BACKUPS_KEPT);
      expect(kept.at(-1)).toBe('2026-12-01T00-00-00-000Z-c1');
      expect(kept[0]).toBe('2026-01-05T00-00-00-000Z-old');
    });
  });

  it('keeps big files byte for byte', async () => {
    const big = crypto.randomBytes(300_000).toString('base64');
    await syncCatalog(root, fakeSource({ c1: { 'band/a/x.gp': big } }, 'c1'));
    expect(read('band/a/x.gp')).toBe(big);
  });
});

describe('CatalogSyncer', () => {
  function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>((r) => (resolve = r));
    return { promise, resolve };
  }

  it('runs one sync per request when idle', async () => {
    const run = vi.fn(async () => {});
    const syncer = new CatalogSyncer(run, () => {});
    syncer.request();
    await syncer.idle();
    syncer.request();
    await syncer.idle();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('never overlaps, and collapses a burst into one more run', async () => {
    const gate = deferred();
    let active = 0;
    let maxActive = 0;
    const run = vi.fn(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      if (run.mock.calls.length === 1) await gate.promise;
      active--;
    });
    const syncer = new CatalogSyncer(run, () => {});

    syncer.request();
    syncer.request();
    syncer.request();
    syncer.request();
    gate.resolve();
    await syncer.idle();

    expect(run).toHaveBeenCalledTimes(2);
    expect(maxActive).toBe(1);
  });

  it('logs a failed run and keeps serving later requests', async () => {
    const log = vi.fn();
    const run = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);
    const syncer = new CatalogSyncer(run, log);

    syncer.request();
    await syncer.idle();
    syncer.request();
    await syncer.idle();

    expect(run).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('boom'));
  });

  it('ignores requests after dispose', async () => {
    const run = vi.fn(async () => {});
    const syncer = new CatalogSyncer(run, () => {});
    syncer.dispose();
    syncer.request();
    await syncer.idle();
    expect(run).not.toHaveBeenCalled();
  });
});
