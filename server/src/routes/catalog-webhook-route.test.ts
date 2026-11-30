import { describe, expect, it, vi } from 'vitest';
import * as crypto from 'node:crypto';
import { PassThrough } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createCatalogWebhookRequestHandler, WEBHOOK_PATH } from './catalog-webhook-route.js';

const SECRET = 'webhook-secret';

function sign(body: string, secret = SECRET) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
}

function fakeReq(opts: { method?: string; url?: string; body?: string; headers?: Record<string, string> }): IncomingMessage {
  const stream = new PassThrough();
  const req = stream as unknown as IncomingMessage;
  req.method = opts.method ?? 'POST';
  req.url = opts.url ?? WEBHOOK_PATH;
  req.headers = opts.headers ?? {};
  queueMicrotask(() => stream.end(opts.body ?? ''));
  return req;
}

function fakeRes() {
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));
  const res = {
    statusCode: 0,
    writeHead(code: number) {
      res.statusCode = code;
      return res;
    },
    end() {
      resolveDone();
      return res;
    },
    done,
  };
  return res as typeof res & ServerResponse;
}

function push(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ ref: 'refs/heads/main', repository: { full_name: 'Band/Catalog' }, ...overrides });
}

async function deliver(body: string, headers: Record<string, string>, request = vi.fn(), maxBodyBytes?: number) {
  const handler = createCatalogWebhookRequestHandler({ secret: SECRET, repo: 'band/catalog', branch: 'main', onPush: request, maxBodyBytes });
  const res = fakeRes();
  expect(handler(fakeReq({ body, headers }), res)).toBe(true);
  await res.done;
  return { status: res.statusCode, request };
}

describe('catalog webhook route', () => {
  it('ignores other paths', () => {
    const handler = createCatalogWebhookRequestHandler({ secret: SECRET, repo: 'band/catalog', branch: 'main', onPush: vi.fn() });
    expect(handler(fakeReq({ url: '/catalog/x' }), fakeRes())).toBe(false);
  });

  it('answers 405 to anything but POST', async () => {
    const handler = createCatalogWebhookRequestHandler({ secret: SECRET, repo: 'band/catalog', branch: 'main', onPush: vi.fn() });
    const res = fakeRes();
    handler(fakeReq({ method: 'GET' }), res);
    await res.done;
    expect(res.statusCode).toBe(405);
  });

  it('accepts a signed push to the branch with 202 and requests a sync', async () => {
    const body = push();
    const { status, request } = await deliver(body, { 'x-github-event': 'push', 'x-hub-signature-256': sign(body) });
    expect(status).toBe(202);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['missing', undefined],
    ['wrong secret', sign(push(), 'other')],
    ['malformed', 'sha256=zz'],
    ['wrong length', 'sha256=abcd'],
  ])('refuses a %s signature with 401 and requests nothing', async (_label, signature) => {
    const headers: Record<string, string> = { 'x-github-event': 'push' };
    if (signature) headers['x-hub-signature-256'] = signature;
    const { status, request } = await deliver(push(), headers);
    expect(status).toBe(401);
    expect(request).not.toHaveBeenCalled();
  });

  it('answers a signed ping with 204', async () => {
    const body = JSON.stringify({ zen: 'hi' });
    const { status, request } = await deliver(body, { 'x-github-event': 'ping', 'x-hub-signature-256': sign(body) });
    expect(status).toBe(204);
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ['another branch', push({ ref: 'refs/heads/feature' })],
    ['a tag', push({ ref: 'refs/tags/v1' })],
    ['another repo', push({ repository: { full_name: 'band/other' } })],
  ])('ignores a push to %s with 204', async (_label, body) => {
    const { status, request } = await deliver(body, { 'x-github-event': 'push', 'x-hub-signature-256': sign(body) });
    expect(status).toBe(204);
    expect(request).not.toHaveBeenCalled();
  });

  it('answers 400 to a signed push that is not JSON', async () => {
    const body = 'not json';
    const { status, request } = await deliver(body, { 'x-github-event': 'push', 'x-hub-signature-256': sign(body) });
    expect(status).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });

  it('refuses an oversized body with 413', async () => {
    const body = push({ padding: 'x'.repeat(2000) });
    const { status, request } = await deliver(body, { 'x-github-event': 'push', 'x-hub-signature-256': sign(body) }, vi.fn(), 1000);
    expect(status).toBe(413);
    expect(request).not.toHaveBeenCalled();
  });
});
