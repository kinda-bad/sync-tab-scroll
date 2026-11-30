/** OAuth client credentials for one provider (never committed — placeholders in `.env.example`). */
export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
}

/**
 * Optional account-layer config (constitution v1.5.0; infrastructure.md User
 * Accounts). ALL optional: with `databaseUrl` unset the whole account layer
 * self-disables (design §2). Real secrets live in 1Password / sealed Railway
 * vars, never here.
 */
export interface AccountConfig {
  /** Postgres connection string; `undefined`/empty ⇒ accounts disabled (null store). */
  databaseUrl: string | undefined;
  /** Secret used to sign the OAuth transaction cookie (§13 S1). */
  sessionCookieSecret: string;
  /** Public origin the app is reached at — used to build OAuth `redirect_uri` and the post-login redirect (design §6). */
  publicBaseUrl: string;
  google: OAuthClientConfig;
  github: OAuthClientConfig;
}

export interface ServerConfig {
  port: number;
  catalogRoot: string;
  /** How long the host can stay disconnected before the longest-tenured connected participant is promoted (infrastructure.md Host Succession). Configurable mainly for fast tests — production default is 2 minutes. */
  hostReassignGraceMs: number;
  /** How long an empty session (no connected participants) survives before destruction (infrastructure.md session lifecycle). An idle TTL, not a reconnect grace: default 12 hours so a band can break and resume the same session. Small values are for tests only. */
  sessionEmptyTtlMs: number;
  /** Gate catalog loading on a per-song consent record (datamodel.md Consent Record). Off by default — a local/personal catalog needs no consent; only a public deployment should set this. */
  requireSongConsent: boolean;
  /**
   * Gates the in-app song-upload route's availability (T014; infrastructure.md
   * "Consent gating (build vs. ship)") — the mechanism itself is always built,
   * this only controls whether the public deployment may accept traffic on it
   * before real ToS text replaces the Consent Record's `dev-placeholder`
   * (datamodel.md Production Annotations). Default `true` (enabled) so a
   * self-hosted/local deployment with the var unset works immediately, mirroring
   * `REQUIRE_SONG_CONSENT`'s existing self-hosted-vs-public-deployment split
   * (Song Consent Gate) but inverted: this flag defaults ON, and it's the public
   * deployment's Terraform config that must explicitly set it to `false` until
   * real ToS text is supplied.
   */
  songUploadEnabled: boolean;
  /** Gates the in-app recording upload (plan-recording-uploads). Default on; separate from `songUploadEnabled`, since a recording is added to a song that already passed the consent gate. */
  recordingUploadEnabled: boolean;
  /** Built client SPA root served as a static fallback (infrastructure.md "Deployment (Railway + Terraform)"). Unused in local dev, where the client runs its own Vite dev server instead — a missing/nonexistent path here just means every request 404s through client-static.ts, harmlessly. */
  clientRoot: string;
  /**
   * Dev convenience only: pre-unlocks every private catalogue for every
   * session at creation, skipping the activation-key prompt. Off by default
   * — never set this on a public/shared deployment, since it defeats the
   * catalogue activation-key gate entirely.
   */
  devUnlockAllCatalogues: boolean;
  /** Optional OAuth account layer (infrastructure.md User Accounts). */
  account: AccountConfig;
  /** Catalog sync from GitHub (infrastructure.md "Catalog sync"); `null` (off) unless the repo, token and webhook secret are all set. */
  catalogSync: CatalogSyncConfig | null;
}

export interface CatalogSyncConfig {
  /** The catalog repo, `owner/name`. */
  repo: string;
  /** The branch synced; default `main`. */
  branch: string;
  /** Fine-grained token with read-only Contents access to `repo`. */
  githubToken: string;
  /** The webhook's shared secret (`X-Hub-Signature-256`). */
  webhookSecret: string;
}

const REPO_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function readCatalogSync(): CatalogSyncConfig | null {
  const repo = process.env.CATALOG_SYNC_REPO ?? '';
  const githubToken = process.env.CATALOG_SYNC_GITHUB_TOKEN ?? '';
  const webhookSecret = process.env.CATALOG_SYNC_WEBHOOK_SECRET ?? '';
  if (!repo || !githubToken || !webhookSecret) return null;
  if (!REPO_NAME.test(repo)) throw new Error('CATALOG_SYNC_REPO must be owner/name, e.g. kinda-bad/sts-catalog');
  return { repo, branch: process.env.CATALOG_SYNC_BRANCH || 'main', githubToken, webhookSecret };
}

/**
 * Minimum `SESSION_COOKIE_SECRET` length when accounts are on (F003,
 * constitution IX). 32 characters of random text is well past brute-force
 * range for the HMAC that signs invite tokens and the OAuth tx cookie.
 */
export const SESSION_COOKIE_SECRET_MIN_LENGTH = 32;

/** `server/.env.example`'s placeholder: long enough to pass the length check, but public, so it's refused too. */
const SESSION_COOKIE_SECRET_PLACEHOLDER = 'change-me-to-a-long-random-string';

/**
 * Refuses to boot with accounts on and a missing, short or placeholder
 * cookie-signing secret (constitution IX), instead of signing ownership-
 * granting invite tokens with a forgeable key. The error names the variable
 * and the rule, never the value.
 */
function assertSessionCookieSecret(account: AccountConfig): void {
  if (!account.databaseUrl) return;
  const secret = account.sessionCookieSecret;
  if (secret.length < SESSION_COOKIE_SECRET_MIN_LENGTH || secret === SESSION_COOKIE_SECRET_PLACEHOLDER) {
    throw new Error(
      `SESSION_COOKIE_SECRET must be set to a random string of at least ${SESSION_COOKIE_SECRET_MIN_LENGTH} characters (not the .env.example placeholder) when DATABASE_URL is set.`,
    );
  }
}

/**
 * `DATABASE_URL`, read in this one place. An empty string is treated as
 * unset (accounts disabled): the factory's `!databaseUrl` selects the null
 * store either way (design §2).
 */
function readDatabaseUrl(): string | undefined {
  return process.env.DATABASE_URL || undefined;
}

/**
 * The account-store connection string for the operator CLIs
 * (`set-catalogue-owner`). They only open the account store and never sign a
 * cookie, so unlike `loadConfig` this skips the `SESSION_COOKIE_SECRET` boot
 * check (F042), while still keeping this module the only reader of
 * `process.env` (constitution VIII).
 */
export function loadCliDatabaseUrl(): string | undefined {
  return readDatabaseUrl();
}

export function loadConfig(): ServerConfig {
  const config: ServerConfig = {
    port: Number(process.env.PORT ?? 6080),
    catalogRoot: process.env.CATALOG_ROOT ?? './catalog',
    hostReassignGraceMs: Number(process.env.HOST_REASSIGN_GRACE_MS ?? 120_000),
    sessionEmptyTtlMs: Number(process.env.SESSION_EMPTY_TTL_MS ?? 43_200_000),
    requireSongConsent: process.env.REQUIRE_SONG_CONSENT === 'true',
    songUploadEnabled: process.env.SONG_UPLOAD_ENABLED !== 'false',
    recordingUploadEnabled: process.env.RECORDING_UPLOAD_ENABLED !== 'false',
    clientRoot: process.env.CLIENT_ROOT ?? '../client/dist',
    devUnlockAllCatalogues: process.env.DEV_UNLOCK_ALL_CATALOGUES === 'true',
    account: {
      databaseUrl: readDatabaseUrl(),
      sessionCookieSecret: process.env.SESSION_COOKIE_SECRET ?? '',
      publicBaseUrl: process.env.PUBLIC_BASE_URL ?? 'http://localhost:6100',
      google: {
        clientId: process.env.GOOGLE_OAUTH_CLIENT_ID ?? '',
        clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '',
      },
      github: {
        clientId: process.env.GITHUB_OAUTH_CLIENT_ID ?? '',
        clientSecret: process.env.GITHUB_OAUTH_CLIENT_SECRET ?? '',
      },
    },
    catalogSync: null,
  };
  config.catalogSync = readCatalogSync();
  assertSessionCookieSecret(config.account);
  return config;
}
