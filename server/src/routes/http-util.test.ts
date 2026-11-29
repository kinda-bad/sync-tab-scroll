import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NullAccountStore } from '../accounts/null-store.js';
import type { AccountStore } from '../accounts/store.js';
import { fail, json, readJsonBody, requireOwner } from './http-util.js';

function startServer(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void) {
  const server = http.createServer(handler);
  server.listen(0);
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => server.close(() => r())) };
}

function signedInStore(opts: { owner: boolean }): AccountStore {
  const store = new NullAccountStore();
  store.getAuthSession = vi.fn(async () => ({ id: 's', userId: 'user-1', createdAt: 0, expiresAt: Date.now() + 100_000, revokedAt: null }));
  store.getUser = vi.fn(async () => ({ id: 'user-1', oauthProvider: 'google' as const, oauthSubject: 'sub', displayName: 'U', email: null, createdAt: 0 }));
  store.isOwner = vi.fn(async () => opts.owner);
  return store;
}

let srv: ReturnType<typeof startServer> | undefined;
afterEach(async () => {
  await srv?.close();
  srv = undefined;
});

describe('json', () => {
  it('writes a JSON body with its content type and status', async () => {
    srv = startServer((_req, res) => json(res, 201, { ok: true }));
    const res = await fetch(srv.base);
    expect(res.status).toBe(201);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({ ok: true });
  });

  it('sets the given cookies', async () => {
    srv = startServer((_req, res) => json(res, 200, {}, ['a=1', 'b=2']));
    const res = await fetch(srv.base);
    expect(res.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
  });
});

describe('fail', () => {
  it('logs under its label and answers 500 when nothing was sent yet', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    srv = startServer((_req, res) => fail(res, new Error('boom'), 'test-route'));
    const res = await fetch(srv.base);
    expect(res.status).toBe(500);
    expect(log).toHaveBeenCalledWith('[test-route] route error:', 'boom');
    log.mockRestore();
  });
});

describe('readJsonBody', () => {
  async function post(body: string, maxBytes?: number) {
    let result: unknown;
    srv = startServer(async (req, res) => {
      result = await readJsonBody(req, maxBytes);
      res.writeHead(204).end();
    });
    await fetch(srv.base, { method: 'POST', body });
    return result;
  }

  it('parses a JSON body', async () => {
    expect(await post('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
  });

  it('treats an empty body as an empty object', async () => {
    expect(await post('')).toEqual({ ok: true, value: {} });
  });

  it('reports malformed JSON as a 400', async () => {
    expect(await post('{nope')).toEqual({ ok: false, status: 400, error: 'malformed JSON body' });
  });

  it('reports a body over the size cap as a 413, without parsing it', async () => {
    expect(await post(JSON.stringify({ a: 'x'.repeat(100) }), 50)).toEqual({ ok: false, status: 413, error: 'request body too large' });
  });

  it('caps the body at 64 KiB by default', async () => {
    expect(await post(JSON.stringify({ a: 'x'.repeat(70 * 1024) }))).toMatchObject({ ok: false, status: 413 });
  });
});

describe('requireOwner', () => {
  async function call(store: AccountStore, cookie?: string) {
    let userId: string | null | undefined;
    srv = startServer(async (req, res) => {
      userId = await requireOwner(store, req, res, 'kinda-bad');
      if (userId) res.writeHead(204).end();
    });
    const res = await fetch(srv.base, { method: 'POST', headers: cookie ? { Cookie: cookie } : {}, body: 'ignored body' });
    return { res, userId };
  }

  it('answers 401 and returns null for an anonymous request', async () => {
    const { res, userId } = await call(new NullAccountStore());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'sign in required' });
    expect(userId).toBeNull();
  });

  it('answers 403 and returns null for a signed-in non-owner', async () => {
    const store = signedInStore({ owner: false });
    const { res, userId } = await call(store, 'sts_session=s');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'not an owner of this catalogue' });
    expect(userId).toBeNull();
    expect(store.isOwner).toHaveBeenCalledWith('kinda-bad', 'user-1');
  });

  it("returns the owner's user id and sends nothing", async () => {
    const { res, userId } = await call(signedInStore({ owner: true }), 'sts_session=s');
    expect(res.status).toBe(204);
    expect(userId).toBe('user-1');
  });
});
