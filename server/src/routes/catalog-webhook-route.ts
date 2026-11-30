import * as crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * The catalog repo's GitHub webhook (feature catalog-sync-from-github;
 * infrastructure.md "Catalog sync"). A signed push to the synced branch asks
 * for a sync and is answered 202 straight away; the sync itself reads the
 * branch as it is when it runs, so nothing in the payload is trusted beyond
 * "this repo's branch moved". The signature (`X-Hub-Signature-256`,
 * HMAC-SHA256 of the raw body) is checked before the body is parsed
 * (constitution IX).
 */

export const WEBHOOK_PATH = '/webhooks/catalog';
/** GitHub push payloads list commits and file names, not contents; 1 MiB is far more than a catalog push needs. */
const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

export interface CatalogWebhookOptions {
  secret: string;
  /** `owner/name`; compared case-insensitively, as GitHub names are. */
  repo: string;
  branch: string;
  /** Called for an accepted push. Must not throw or block: it only queues a sync. */
  onPush: () => void;
  maxBodyBytes?: number;
}

function validSignature(body: Buffer, header: string | string[] | undefined, secret: string): boolean {
  if (typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const given = Buffer.from(header.slice('sha256='.length), 'hex');
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  // timingSafeEqual throws on a length mismatch, which a bad hex string produces.
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer | 'too-large'> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        req.removeAllListeners('data');
        resolve('too-large');
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export function createCatalogWebhookRequestHandler(options: CatalogWebhookOptions) {
  const maxBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    if ((req.url ?? '').split('?')[0] !== WEBHOOK_PATH) return false;
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      req.resume();
      return true;
    }

    void (async () => {
      const body = await readBody(req, maxBytes).catch(() => null);
      if (body === null) return void res.writeHead(400).end();
      if (body === 'too-large') return void res.writeHead(413).end();
      if (!validSignature(body, req.headers['x-hub-signature-256'], options.secret)) return void res.writeHead(401).end();

      const event = req.headers['x-github-event'];
      if (event !== 'push') return void res.writeHead(204).end(); // ping, or an event we don't use

      let payload: unknown;
      try {
        payload = JSON.parse(body.toString('utf8'));
      } catch {
        return void res.writeHead(400).end();
      }
      const p = payload as { ref?: unknown; repository?: { full_name?: unknown } } | null;
      const repo = p?.repository?.full_name;
      if (p?.ref !== `refs/heads/${options.branch}` || typeof repo !== 'string' || repo.toLowerCase() !== options.repo.toLowerCase()) {
        return void res.writeHead(204).end();
      }

      options.onPush();
      res.writeHead(202).end();
    })();
    return true;
  };
}
