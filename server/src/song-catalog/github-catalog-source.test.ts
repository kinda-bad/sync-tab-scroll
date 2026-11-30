import { describe, expect, it, vi } from 'vitest';
import { gitBlobSha } from './catalog-sync.js';
import { createGitHubCatalogSource } from './github-catalog-source.js';

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function makeSource(routes: Record<string, () => Response>) {
  const fetch = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = String(input);
    const handler = routes[url];
    if (!handler) throw new Error(`unexpected fetch ${url}`);
    return handler();
  });
  const source = createGitHubCatalogSource({ repo: 'band/catalog', branch: 'main', token: 'tok', fetch });
  return { source, fetch };
}

const API = 'https://api.github.com/repos/band/catalog';

describe('createGitHubCatalogSource', () => {
  it('resolves the branch head with an authenticated API request', async () => {
    const { source, fetch } = makeSource({ [`${API}/git/ref/heads/main`]: () => respond(200, { object: { sha: 'abc123' } }) });

    expect(await source.headCommit()).toBe('abc123');
    const init = fetch.mock.calls[0][1]!;
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok');
    expect(new Headers(init.headers).get('accept')).toBe('application/vnd.github+json');
  });

  it("lists the commit's regular files from its tree, skipping symlinks, submodules and directories", async () => {
    const { source } = makeSource({
      [`${API}/git/commits/c1`]: () => respond(200, { tree: { sha: 'f1' } }),
      [`${API}/git/trees/f1?recursive=1`]: () =>
        respond(200, {
          truncated: false,
          tree: [
            { path: 'band', mode: '040000', type: 'tree', sha: 'd' },
            { path: 'band/song/meta.json', mode: '100644', type: 'blob', sha: 'a' },
            { path: 'band/tool.sh', mode: '100755', type: 'blob', sha: 'b' },
            { path: 'band/link', mode: '120000', type: 'blob', sha: 'c' },
            { path: 'band/sub', mode: '160000', type: 'commit', sha: 'e' },
          ],
        }),
    });

    expect(await source.listFiles('c1')).toEqual([
      { path: 'band/song/meta.json', sha: 'a' },
      { path: 'band/tool.sh', sha: 'b' },
    ]);
  });

  it('fails on a truncated tree', async () => {
    const { source } = makeSource({
      [`${API}/git/commits/c1`]: () => respond(200, { tree: { sha: 'f1' } }),
      [`${API}/git/trees/f1?recursive=1`]: () => respond(200, { truncated: true, tree: [] }),
    });
    await expect(source.listFiles('c1')).rejects.toThrow(/truncated/);
  });

  it('decodes a base64 blob', async () => {
    const content = Buffer.from('{"name":"Creep"}\n');
    const sha = gitBlobSha(content);
    const { source } = makeSource({ [`${API}/git/blobs/${sha}`]: () => respond(200, { encoding: 'base64', content: content.toString('base64').replace(/(.{20})/g, '$1\n') }) });

    expect(await source.readBlob(sha)).toEqual(content);
  });

  it('names the likely cause of a 401', async () => {
    const { source } = makeSource({ [`${API}/git/ref/heads/main`]: () => respond(401, { message: 'Bad credentials' }) });
    await expect(source.headCommit()).rejects.toThrow(/401.*CATALOG_SYNC_GITHUB_TOKEN/);
  });

  it('rejects a response of the wrong shape', async () => {
    const { source } = makeSource({ [`${API}/git/ref/heads/main`]: () => respond(200, { object: {} }) });
    await expect(source.headCommit()).rejects.toThrow(/unexpected/);
  });

  it('rejects a non-hex commit or blob id before building a URL', async () => {
    const { source, fetch } = makeSource({});
    await expect(source.listFiles('../x')).rejects.toThrow(/sha/);
    await expect(source.readBlob('zz')).rejects.toThrow(/sha/);
    expect(fetch).not.toHaveBeenCalled();
  });
});
