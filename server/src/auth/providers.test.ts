import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProviderRegistry } from './providers.js';

const CONFIG = {
  google: { clientId: 'g-id', clientSecret: 'g-secret' },
  github: { clientId: 'h-id', clientSecret: 'h-secret' },
};

const AUTHORIZE = { state: 'st', nonce: 'no', codeChallenge: 'cc', codeChallengeMethod: 'S256' as const, redirectUri: 'https://app.example/auth/x/callback' };
const EXCHANGE = { code: 'the-code', codeVerifier: 'cv', nonce: 'no', redirectUri: 'https://app.example/auth/x/callback' };

function jwt(claims: Record<string, unknown>): string {
  return `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
}

/** Stubs global fetch with one queued response per call, recording each request. */
function stubFetch(responses: { ok?: boolean; status?: number; body: unknown }[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const queue = [...responses];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const next = queue.shift();
      if (!next) throw new Error(`unexpected fetch ${url}`);
      return { ok: next.ok ?? true, status: next.status ?? 200, json: async () => next.body } as Response;
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Google provider', () => {
  const google = createProviderRegistry(CONFIG).google;

  it('builds an OIDC authorize URL carrying state, nonce and PKCE', () => {
    const url = new URL(google.buildAuthorizeUrl(AUTHORIZE));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'g-id',
      redirect_uri: AUTHORIZE.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state: 'st',
      nonce: 'no',
      code_challenge: 'cc',
      code_challenge_method: 'S256',
    });
  });

  it('exchanges the code (with the PKCE verifier) for a profile from the id_token', async () => {
    const calls = stubFetch([{ body: { id_token: jwt({ sub: 123, name: 'Ada', email: 'ada@example.com', nonce: 'no' }) } }]);

    const profile = await google.exchangeCodeForProfile(EXCHANGE);

    expect(profile).toEqual({ provider: 'google', subject: '123', displayName: 'Ada', email: 'ada@example.com' });
    expect(calls[0].url).toBe('https://oauth2.googleapis.com/token');
    const body = new URLSearchParams(String(calls[0].init?.body));
    expect(body.get('code')).toBe('the-code');
    expect(body.get('code_verifier')).toBe('cv');
    expect(body.get('client_secret')).toBe('g-secret');
  });

  it('rejects an id_token whose nonce does not match the login nonce', async () => {
    stubFetch([{ body: { id_token: jwt({ sub: '1', nonce: 'someone-else' }) } }]);
    await expect(google.exchangeCodeForProfile(EXCHANGE)).rejects.toThrow(/nonce mismatch/);
  });

  it('rejects a failed token exchange and a response without an id_token', async () => {
    stubFetch([{ ok: false, status: 400, body: {} }]);
    await expect(google.exchangeCodeForProfile(EXCHANGE)).rejects.toThrow(/400/);
    stubFetch([{ body: {} }]);
    await expect(google.exchangeCodeForProfile(EXCHANGE)).rejects.toThrow(/missing id_token/);
  });
});

describe('GitHub provider', () => {
  const github = createProviderRegistry(CONFIG).github;

  it('builds an authorize URL with state and PKCE but no nonce (GitHub is not OIDC)', () => {
    const url = new URL(github.buildAuthorizeUrl(AUTHORIZE));
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(url.searchParams.get('client_id')).toBe('h-id');
    expect(url.searchParams.get('state')).toBe('st');
    expect(url.searchParams.get('code_challenge')).toBe('cc');
    expect(url.searchParams.has('nonce')).toBe(false);
  });

  it('uses the public profile email when there is one', async () => {
    const calls = stubFetch([{ body: { access_token: 'tok' } }, { body: { id: 7, login: 'ada', name: 'Ada', email: 'ada@example.com' } }]);

    const profile = await github.exchangeCodeForProfile(EXCHANGE);

    expect(profile).toEqual({ provider: 'github', subject: '7', displayName: 'Ada', email: 'ada@example.com' });
    expect(calls.map((c) => c.url)).toEqual(['https://github.com/login/oauth/access_token', 'https://api.github.com/user']);
    expect((calls[1].init?.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });

  it('falls back to the primary verified email, and to the login for a missing name', async () => {
    stubFetch([
      { body: { access_token: 'tok' } },
      { body: { id: 7, login: 'ada', name: null, email: null } },
      { body: [{ email: 'old@example.com', primary: false, verified: true }, { email: 'main@example.com', primary: true, verified: true }] },
    ]);

    expect(await github.exchangeCodeForProfile(EXCHANGE)).toEqual({ provider: 'github', subject: '7', displayName: 'ada', email: 'main@example.com' });
  });

  it('rejects a failed token exchange and a response without an access_token', async () => {
    stubFetch([{ ok: false, status: 401, body: {} }]);
    await expect(github.exchangeCodeForProfile(EXCHANGE)).rejects.toThrow(/401/);
    stubFetch([{ body: {} }]);
    await expect(github.exchangeCodeForProfile(EXCHANGE)).rejects.toThrow(/missing access_token/);
  });
});
