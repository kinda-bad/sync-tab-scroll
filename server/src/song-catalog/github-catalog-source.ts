import type { CatalogSource, SourceFile } from './catalog-sync.js';

/**
 * The catalog sync's GitHub source (feature catalog-sync-from-github): reads
 * the catalog repo through GitHub's git data API with a read-only token.
 * Every response is shape-checked before use (constitution IX); ids from the
 * caller or GitHub are checked to be hex before they go into a URL.
 */

export interface GitHubCatalogSourceOptions {
  /** `owner/name`. */
  repo: string;
  branch: string;
  token: string;
  fetch?: typeof fetch;
}

const API = 'https://api.github.com';
const SHA = /^[0-9a-f]{1,64}$/;
/** Regular files only: symlinks (120000) and submodules (160000) are never synced. */
const FILE_MODES = new Set(['100644', '100755']);

function assertSha(value: unknown, what: string): string {
  if (typeof value !== 'string' || !SHA.test(value)) throw new Error(`GitHub: unexpected ${what} sha ${JSON.stringify(value)}`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createGitHubCatalogSource(options: GitHubCatalogSourceOptions): CatalogSource {
  const doFetch = options.fetch ?? fetch;
  const repoUrl = `${API}/repos/${options.repo.split('/').map(encodeURIComponent).join('/')}`;

  async function get(pathAndQuery: string): Promise<Record<string, unknown>> {
    const res = await doFetch(`${repoUrl}${pathAndQuery}`, {
      headers: {
        Authorization: `Bearer ${options.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'sync-tab-scroll-catalog-sync',
      },
    });
    if (!res.ok) {
      const hint = res.status === 401 || res.status === 403 || res.status === 404 ? ' (check CATALOG_SYNC_GITHUB_TOKEN: expired, revoked, or no read access to CATALOG_SYNC_REPO)' : '';
      throw new Error(`GitHub: ${res.status} for ${pathAndQuery}${hint}`);
    }
    const body: unknown = await res.json();
    if (!isRecord(body)) throw new Error(`GitHub: unexpected response for ${pathAndQuery}`);
    return body;
  }

  return {
    async headCommit() {
      const ref = await get(`/git/ref/heads/${encodeURIComponent(options.branch)}`);
      return assertSha(isRecord(ref.object) ? ref.object.sha : undefined, 'branch head');
    },

    async listFiles(commit) {
      assertSha(commit, 'commit');
      const commitBody = await get(`/git/commits/${commit}`);
      const treeSha = assertSha(isRecord(commitBody.tree) ? commitBody.tree.sha : undefined, 'tree');
      const tree = await get(`/git/trees/${treeSha}?recursive=1`);
      if (tree.truncated !== false) throw new Error('GitHub: tree listing truncated (too many files); refusing a partial sync');
      if (!Array.isArray(tree.tree)) throw new Error('GitHub: unexpected tree listing');
      const files: SourceFile[] = [];
      for (const entry of tree.tree) {
        if (!isRecord(entry) || entry.type !== 'blob' || typeof entry.mode !== 'string' || !FILE_MODES.has(entry.mode)) continue;
        if (typeof entry.path !== 'string') throw new Error('GitHub: unexpected tree entry');
        files.push({ path: entry.path, sha: assertSha(entry.sha, 'blob') });
      }
      return files;
    },

    async readBlob(sha) {
      assertSha(sha, 'blob');
      const blob = await get(`/git/blobs/${sha}`);
      if (blob.encoding !== 'base64' || typeof blob.content !== 'string') throw new Error(`GitHub: unexpected blob ${sha}`);
      return Buffer.from(blob.content, 'base64');
    },
  };
}
