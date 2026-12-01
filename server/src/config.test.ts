import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadCliDatabaseUrl, loadConfig } from './config.js';

const ENV_KEYS = [
  'PORT',
  'CATALOG_ROOT',
  'HOST_REASSIGN_GRACE_MS',
  'SESSION_EMPTY_TTL_MS',
  'REQUIRE_SONG_CONSENT',
  'SONG_UPLOAD_ENABLED',
  'RECORDING_UPLOAD_ENABLED',
  'CLIENT_ROOT',
  'DEV_UNLOCK_ALL_CATALOGUES',
  'DATABASE_URL',
  'SESSION_COOKIE_SECRET',
  'PUBLIC_BASE_URL',
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'GITHUB_OAUTH_CLIENT_ID',
  'GITHUB_OAUTH_CLIENT_SECRET',
  'CATALOG_SYNC_REPO',
  'CATALOG_SYNC_BRANCH',
  'CATALOG_SYNC_GITHUB_TOKEN',
  'CATALOG_SYNC_WEBHOOK_SECRET',
] as const;

const DEFAULT_ACCOUNT = {
  databaseUrl: undefined,
  sessionCookieSecret: '',
  publicBaseUrl: 'http://localhost:6100',
  google: { clientId: '', clientSecret: '' },
  github: { clientId: '', clientSecret: '' },
};
const LONG_SECRET = 'x'.repeat(32);
const original: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    original[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

describe('loadConfig', () => {
  it('reads PORT/CATALOG_ROOT/HOST_REASSIGN_GRACE_MS/CLIENT_ROOT from process.env when set', () => {
    process.env.PORT = '9999';
    process.env.CATALOG_ROOT = '/tmp/my-catalog';
    process.env.HOST_REASSIGN_GRACE_MS = '5000';
    process.env.CLIENT_ROOT = '/tmp/my-client-dist';

    expect(loadConfig()).toEqual({
      port: 9999,
      catalogRoot: '/tmp/my-catalog',
      hostReassignGraceMs: 5000,
      sessionEmptyTtlMs: 43_200_000,
      requireSongConsent: false,
      songUploadEnabled: true,
      recordingUploadEnabled: true,
      clientRoot: '/tmp/my-client-dist',
      devUnlockAllCatalogues: false,
      account: DEFAULT_ACCOUNT,
      catalogSync: null,
    });
  });

  it('falls back to documented defaults when unset', () => {
    expect(loadConfig()).toEqual({
      port: 6080,
      catalogRoot: './catalog',
      hostReassignGraceMs: 120_000,
      sessionEmptyTtlMs: 43_200_000,
      requireSongConsent: false,
      songUploadEnabled: true,
      recordingUploadEnabled: true,
      clientRoot: '../client/dist',
      devUnlockAllCatalogues: false,
      account: DEFAULT_ACCOUNT,
      catalogSync: null,
    });
  });

  it('reads the catalog sync config, defaulting the branch to main', () => {
    process.env.CATALOG_SYNC_REPO = 'band/catalog';
    process.env.CATALOG_SYNC_GITHUB_TOKEN = 'tok';
    process.env.CATALOG_SYNC_WEBHOOK_SECRET = 'sec';
    expect(loadConfig().catalogSync).toEqual({ repo: 'band/catalog', branch: 'main', githubToken: 'tok', webhookSecret: 'sec' });

    process.env.CATALOG_SYNC_BRANCH = 'live';
    expect(loadConfig().catalogSync?.branch).toBe('live');
  });

  it.each(['CATALOG_SYNC_REPO', 'CATALOG_SYNC_GITHUB_TOKEN', 'CATALOG_SYNC_WEBHOOK_SECRET'])('turns catalog sync off when %s is empty', (missing) => {
    process.env.CATALOG_SYNC_REPO = 'band/catalog';
    process.env.CATALOG_SYNC_GITHUB_TOKEN = 'tok';
    process.env.CATALOG_SYNC_WEBHOOK_SECRET = 'sec';
    process.env[missing] = '';
    expect(loadConfig().catalogSync).toBeNull();
  });

  it('refuses a CATALOG_SYNC_REPO that is not owner/name', () => {
    process.env.CATALOG_SYNC_REPO = 'https://github.com/band/catalog';
    process.env.CATALOG_SYNC_GITHUB_TOKEN = 'tok';
    process.env.CATALOG_SYNC_WEBHOOK_SECRET = 'sec';
    expect(() => loadConfig()).toThrow(/CATALOG_SYNC_REPO/);
  });

  it('sets devUnlockAllCatalogues to true when DEV_UNLOCK_ALL_CATALOGUES=true', () => {
    process.env.DEV_UNLOCK_ALL_CATALOGUES = 'true';
    expect(loadConfig().devUnlockAllCatalogues).toBe(true);
  });

  it('reads the account layer from env (databaseUrl, cookie secret, OAuth creds)', () => {
    process.env.DATABASE_URL = 'postgres://localhost/db';
    process.env.SESSION_COOKIE_SECRET = LONG_SECRET;
    process.env.PUBLIC_BASE_URL = 'https://example.test';
    process.env.GOOGLE_OAUTH_CLIENT_ID = 'gid';
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'gsec';
    process.env.GITHUB_OAUTH_CLIENT_ID = 'hid';
    process.env.GITHUB_OAUTH_CLIENT_SECRET = 'hsec';

    expect(loadConfig().account).toEqual({
      databaseUrl: 'postgres://localhost/db',
      sessionCookieSecret: LONG_SECRET,
      publicBaseUrl: 'https://example.test',
      google: { clientId: 'gid', clientSecret: 'gsec' },
      github: { clientId: 'hid', clientSecret: 'hsec' },
    });
  });

  // F003 / constitution IX: with accounts on, the cookie-signing secret signs
  // invite tokens and the OAuth tx cookie, so boot refuses a missing, short
  // or placeholder secret rather than signing with it.
  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['shorter than 32 characters', 'x'.repeat(31)],
    ['the .env.example placeholder', 'change-me-to-a-long-random-string'],
  ])('throws at boot when DATABASE_URL is set and SESSION_COOKIE_SECRET is %s', (_label, secret) => {
    process.env.DATABASE_URL = 'postgres://localhost/db';
    if (secret !== undefined) process.env.SESSION_COOKIE_SECRET = secret;
    expect(() => loadConfig()).toThrow(/SESSION_COOKIE_SECRET/);
  });

  it('never echoes the rejected secret in the boot error', () => {
    process.env.DATABASE_URL = 'postgres://localhost/db';
    process.env.SESSION_COOKIE_SECRET = 'tooshort-secret-value';
    expect(() => loadConfig()).toThrow(expect.objectContaining({ message: expect.not.stringContaining('tooshort-secret-value') }));
  });

  it('boots without a cookie secret when accounts are disabled (no DATABASE_URL)', () => {
    expect(loadConfig().account.sessionCookieSecret).toBe('');
    process.env.DATABASE_URL = '';
    expect(() => loadConfig()).not.toThrow();
  });

  it('treats an empty DATABASE_URL as unset (accounts disabled)', () => {
    process.env.DATABASE_URL = '';
    expect(loadConfig().account.databaseUrl).toBeUndefined();
  });

  it('sets requireSongConsent to true when REQUIRE_SONG_CONSENT=true', () => {
    process.env.REQUIRE_SONG_CONSENT = 'true';

    expect(loadConfig().requireSongConsent).toBe(true);
  });

  it('defaults requireSongConsent to false when REQUIRE_SONG_CONSENT is unset', () => {
    expect(loadConfig().requireSongConsent).toBe(false);
  });

  it('reads sessionEmptyTtlMs from SESSION_EMPTY_TTL_MS when set', () => {
    process.env.SESSION_EMPTY_TTL_MS = '5000';

    expect(loadConfig()).toMatchObject({ sessionEmptyTtlMs: 5000 });
  });

  it('defaults sessionEmptyTtlMs to 12 hours when SESSION_EMPTY_TTL_MS is unset', () => {
    expect(loadConfig()).toMatchObject({ sessionEmptyTtlMs: 43_200_000 });
  });

  it('defaults songUploadEnabled to true when SONG_UPLOAD_ENABLED is unset (T014 — self-hosted works unconfigured)', () => {
    expect(loadConfig().songUploadEnabled).toBe(true);
  });

  it('sets songUploadEnabled to false when SONG_UPLOAD_ENABLED=false (T014 — public deployment gate before real ToS text)', () => {
    process.env.SONG_UPLOAD_ENABLED = 'false';

    expect(loadConfig().songUploadEnabled).toBe(false);
  });
});

// F042: the operator CLIs (set-catalogue-owner) only open the account store;
// they never sign a cookie, so they don't need SESSION_COOKIE_SECRET.
describe('loadCliDatabaseUrl', () => {
  it('returns DATABASE_URL without requiring SESSION_COOKIE_SECRET', () => {
    process.env.DATABASE_URL = 'postgres://localhost/db';
    expect(() => loadConfig()).toThrow(/SESSION_COOKIE_SECRET/);
    expect(loadCliDatabaseUrl()).toBe('postgres://localhost/db');
  });

  it('treats an empty DATABASE_URL as unset, like loadConfig', () => {
    expect(loadCliDatabaseUrl()).toBeUndefined();
    process.env.DATABASE_URL = '';
    expect(loadCliDatabaseUrl()).toBeUndefined();
  });

  it('defaults recordingUploadEnabled to true when RECORDING_UPLOAD_ENABLED is unset', () => {
    expect(loadConfig().recordingUploadEnabled).toBe(true);
  });

  it('sets recordingUploadEnabled to false when RECORDING_UPLOAD_ENABLED=false', () => {
    process.env.RECORDING_UPLOAD_ENABLED = 'false';

    expect(loadConfig().recordingUploadEnabled).toBe(false);
  });
});
