import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AccountStore } from '../accounts/store.js';
import { resolveUserIdFromCookie } from '../auth/session.js';

// Shared HTTP route plumbing (feedback-code-audit-2026-11-28-0502 F009):
// one copy of the JSON reply, the 500 fallback, the size-capped JSON body
// reader and the 401/403 owner check, used by every route module.

/** Ceiling on a JSON request body. The authoring and auth bodies are a few short fields; nothing legitimate comes close. */
export const DEFAULT_MAX_JSON_BODY_BYTES = 64 * 1024;

export type JsonBodyResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413; error: string };

/** Writes `body` as JSON with `status`, setting any `cookies` first. */
export function json(res: ServerResponse, status: number, body: unknown, cookies: string[] = []): void {
  if (cookies.length) res.setHeader('Set-Cookie', cookies);
  res.setHeader('content-type', 'application/json');
  res.writeHead(status).end(JSON.stringify(body));
}

/** Last-resort handler for a route promise that rejected: logs under `label` and answers 500 if no response went out. */
export function fail(res: ServerResponse, err: unknown, label: string): void {
  console.error(`[${label}] route error:`, err instanceof Error ? err.message : err);
  if (!res.headersSent) res.writeHead(500).end();
}

/**
 * Reads and parses a JSON request body, counting bytes while it streams so
 * an oversized body is refused (413) without being buffered whole. An empty
 * body reads as `{}`; unparseable JSON is a 400. The caller still checks the
 * parsed value's shape (constitution IX).
 */
export function readJsonBody(req: IncomingMessage, maxBytes = DEFAULT_MAX_JSON_BODY_BYTES): Promise<JsonBodyResult> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const settle = (result: JsonBodyResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      bytes += chunk.length;
      if (bytes > maxBytes) {
        // Discard the rest but keep the socket, so the caller can still answer 413.
        req.removeAllListeners('data');
        req.resume();
        settle({ ok: false, status: 413, error: 'request body too large' });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return settle({ ok: true, value: {} });
      try {
        settle({ ok: true, value: JSON.parse(raw) });
      } catch {
        settle({ ok: false, status: 400, error: 'malformed JSON body' });
      }
    });
    req.on('error', () => settle({ ok: false, status: 400, error: 'request stream error' }));
  });
}

/**
 * The owner gate shared by every owner-only route: resolves the session
 * cookie and checks `CatalogueOwnership` for `catalogueId`. Returns the
 * owner's user id, or answers 401 (anonymous) / 403 (not an owner), drains
 * any request body, and returns `null`.
 */
export async function requireOwner(store: AccountStore, req: IncomingMessage, res: ServerResponse, catalogueId: string): Promise<string | null> {
  const userId = await resolveUserIdFromCookie(store, req.headers.cookie);
  if (!userId) {
    json(res, 401, { error: 'sign in required' });
    req.resume();
    return null;
  }
  if (!(await store.isOwner(catalogueId, userId))) {
    json(res, 403, { error: 'not an owner of this catalogue' });
    req.resume();
    return null;
  }
  return userId;
}
