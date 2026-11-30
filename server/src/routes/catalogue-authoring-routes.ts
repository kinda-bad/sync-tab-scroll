import * as fs from 'node:fs';
import * as path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createCatalogue, resolveUnder } from '@sync-tab-scroll/pipeline';
import { resolveUserIdFromCookie } from '../auth/session.js';
import { signValue, verifySignedValue } from '../auth/cookies.js';
import { rescanAndBroadcastCatalog } from '../song-catalog/authoring-rescan.js';
import type { HandlerContext } from '../context.js';
import { fail as failRoute, json, readJsonBody, requireOwner } from './http-util.js';
import { validateField, validateSlug } from '../input-validation.js';
import { isMemberInvitePayload } from '../member-invite.js';

// T008/T010: Phase 2 authoring field caps (implementation-time judgment,
// following input-validation.ts's 64/256-char precedent — plan's Open
// Questions). slug/name/artist/title/submitterName are short display-ish
// fields; the activation key reuses the same 256-char cap as the WS
// catalogue-unlock key.
const NAME_MAX_LENGTH = 128;
const KEY_MAX_LENGTH = 256;

const CREATE_ROUTE = '/catalogues';
const INVITE_GENERATE_ROUTE = /^\/catalogues\/([^/]+)\/invite$/;
const INVITE_REDEEM_ROUTE = '/invites/redeem';
const OWNERS_ROUTE = /^\/catalogues\/([^/]+)\/owners$/;

/** Invite links expire after 7 days (owner decision at implementation time — datamodel.md T016, "decide at implementation time, not a design commitment"). */
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface CatalogueAuthoringRouteOptions {
  /** The shared server context: its account store backs auth and ownership, and its catalog store is rescanned after a create. */
  ctx: HandlerContext;
  /** The LIVE catalog root — same directory `catalog-static.ts`/`catalog-loader.ts` already serve/scan. */
  catalogRoot: string;
  /** Signs/verifies invite tokens — the same secret `sts_auth_tx` already uses (auth/cookies.ts), no new secret to provision. */
  sessionCookieSecret: string;
}

/** Async existence check, so the request path never blocks on `fs.existsSync`. */
async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.promises.access(p);
    return true;
  } catch {
    return false;
  }
}

interface InviteTokenPayload {
  catalogueId: string;
  exp: number;
}

/**
 * Mounts the in-app authoring routes that aren't the upload trust surface
 * (song-upload-route.ts already owns `POST /catalogues/:id/songs`):
 * `POST /catalogues` (T012 — create catalogue), `POST /catalogues/:id/invite`
 * (T016 — owner-only invite-link generation), `POST /invites/redeem`
 * (T017 — redeeming grants CatalogueOwnership + CatalogueMembership(via:
 * 'invite') in one action, ui.md — no separate "accept" step), and
 * `GET /catalogues/:id/owners` (T018 — the co-owners roster, owner-only).
 */
export function createCatalogueAuthoringRequestHandler(opts: CatalogueAuthoringRouteOptions): (req: IncomingMessage, res: ServerResponse) => boolean {
  const { ctx, catalogRoot, sessionCookieSecret } = opts;
  const store = ctx.accountStore;

  async function handleCreateCatalogue(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const userId = await resolveUserIdFromCookie(store, req.headers.cookie);
    if (!userId) {
      json(res, 401, { error: 'sign in required' });
      return;
    }

    const read = await readJsonBody(req);
    if (!read.ok) {
      json(res, read.status, { error: read.error });
      return;
    }
    const body = (read.value ?? {}) as { slug?: unknown; name?: unknown; visibility?: unknown; key?: unknown };

    const { slug, name, visibility, key } = body;
    if (typeof slug !== 'string' || !slug || typeof name !== 'string' || !name || (visibility !== 'public' && visibility !== 'private')) {
      json(res, 400, { error: 'slug, name, and visibility (public|private) are required' });
      return;
    }

    // T008: reject (not sanitize) control/HTML-char/over-length input in
    // slug/name, same contract as the WS handlers (infrastructure.md Input
    // Validation) — alongside the presence/type checks above.
    // F001 / constitution IX: the slug names a directory, so it passes the
    // shared allow-list before anything below touches the filesystem.
    if (!validateSlug(slug).ok) {
      json(res, 400, { error: 'slug is invalid: use lowercase letters, digits and hyphens (at most 64), not "default"' });
      return;
    }
    const nameResult = validateField(name, NAME_MAX_LENGTH);
    if (!nameResult.ok) {
      json(res, 400, { error: 'name is invalid' });
      return;
    }

    if (visibility === 'private' && (typeof key !== 'string' || !key)) {
      json(res, 400, { error: 'a private catalogue requires a key' });
      return;
    }
    if (visibility === 'private' && typeof key === 'string' && !validateField(key, KEY_MAX_LENGTH).ok) {
      json(res, 400, { error: 'key is invalid' });
      return;
    }

    if (await pathExists(resolveUnder(catalogRoot, slug))) {
      json(res, 409, { error: `catalogue "${slug}" already exists` });
      return;
    }

    try {
      await createCatalogue(catalogRoot, slug, name, visibility, typeof key === 'string' ? key : undefined);
    } catch (err) {
      json(res, 400, { error: err instanceof Error ? err.message : 'failed to create catalogue' });
      return;
    }

    const ownership = await store.createOwnership({ catalogueId: slug, ownerId: userId });
    if (!ownership) {
      // Store unavailable mid-write (§13 S7) — the directory was created but
      // ownership couldn't be recorded. Report it plainly rather than
      // pretending success; the operator CLI (set-catalogue-owner) can backfill.
      json(res, 500, { error: 'catalogue directory created but ownership could not be recorded (account store unavailable)' });
      return;
    }
    await store.upsertMembership({ userId, catalogueId: slug, grantedVia: 'owner', keyEpoch: null });

    await rescanAndBroadcastCatalog(ctx);

    json(res, 200, { ok: true, catalogueId: slug });
  }

  async function handleGenerateInvite(catalogueId: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!(await requireOwner(store, req, res, catalogueId))) return;

    const payload: InviteTokenPayload = { catalogueId, exp: Date.now() + INVITE_TTL_MS };
    const token = signValue(JSON.stringify(payload), sessionCookieSecret);
    json(res, 200, { token });
  }

  async function handleRedeemInvite(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const userId = await resolveUserIdFromCookie(store, req.headers.cookie);
    if (!userId) {
      json(res, 401, { error: 'sign in required' });
      return;
    }

    const read = await readJsonBody(req);
    if (!read.ok) {
      json(res, read.status, { error: read.error });
      return;
    }
    const body = (read.value ?? {}) as { token?: unknown };
    if (typeof body.token !== 'string' || !body.token) {
      json(res, 400, { error: 'token is required' });
      return;
    }

    const raw = verifySignedValue(body.token, sessionCookieSecret);
    if (!raw) {
      json(res, 400, { error: 'invalid or tampered invite token' });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      json(res, 400, { error: 'malformed invite token' });
      return;
    }
    if (isMemberInvitePayload(parsed)) {
      await redeemMemberInvite(userId, parsed.catalogueIds, parsed.exp, res);
      return;
    }
    const payload = parsed as InviteTokenPayload;
    if (typeof payload.catalogueId !== 'string' || typeof payload.exp !== 'number') {
      json(res, 400, { error: 'malformed invite token' });
      return;
    }
    if (payload.exp <= Date.now()) {
      json(res, 400, { error: 'invite link has expired' });
      return;
    }

    // No separate "accept" step (ui.md) — redeeming grants both rows in one action.
    const ownership = await store.createOwnership({ catalogueId: payload.catalogueId, ownerId: userId });
    if (!ownership) {
      json(res, 500, { error: 'account store unavailable' });
      return;
    }
    await store.upsertMembership({ userId, catalogueId: payload.catalogueId, grantedVia: 'invite', keyEpoch: null });

    json(res, 200, { ok: true, catalogueId: payload.catalogueId });
  }

  // A member invite (member-invite.ts): access only, one membership per named
  // catalogue, never ownership. A catalogue the user already owns keeps its
  // owner grant (an upsert would otherwise downgrade it), and one no longer
  // on the server is skipped. The response names what was unlocked so the
  // client can say so.
  async function redeemMemberInvite(userId: string, catalogueIds: string[], exp: number, res: ServerResponse): Promise<void> {
    if (exp <= Date.now()) {
      json(res, 400, { error: 'invite link has expired' });
      return;
    }
    const existing = await store.getMembershipsByUser(userId);
    const catalogues = ctx.catalogStore.get().catalogues;
    const unlocked: { id: string; name: string }[] = [];
    for (const id of catalogueIds) {
      const catalogue = catalogues.find((c) => c.id === id && !c.public);
      if (!catalogue) continue;
      const owned = existing.some((m) => m.catalogueId === id && m.grantedVia === 'owner');
      if (!owned) {
        const membership = await store.upsertMembership({ userId, catalogueId: id, grantedVia: 'invite', keyEpoch: null });
        if (!membership) {
          json(res, 500, { error: 'account store unavailable' });
          return;
        }
      }
      unlocked.push({ id, name: catalogue.name });
    }
    json(res, 200, { ok: true, access: 'member', catalogues: unlocked });
  }

  async function handleListOwners(catalogueId: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!(await requireOwner(store, req, res, catalogueId))) return;

    // T018's roster: every co-owner's id + display name, resolved from the
    // account store (getOwnershipsByCatalogue only returns bare rows).
    const ownerships = await store.getOwnershipsByCatalogue(catalogueId);
    const owners = await Promise.all(
      ownerships.map(async (o) => {
        const user = await store.getUser(o.ownerId);
        return { userId: o.ownerId, displayName: user?.displayName ?? o.ownerId };
      }),
    );
    json(res, 200, { owners });
  }

  const fail = (res: ServerResponse, err: unknown) => failRoute(res, err, 'catalogue-authoring');

  return (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;

    if (req.method === 'POST' && pathname === CREATE_ROUTE) {
      handleCreateCatalogue(req, res).catch((err) => fail(res, err));
      return true;
    }
    if (req.method === 'POST' && pathname === INVITE_REDEEM_ROUTE) {
      handleRedeemInvite(req, res).catch((err) => fail(res, err));
      return true;
    }
    if (req.method === 'POST') {
      const m = pathname.match(INVITE_GENERATE_ROUTE);
      if (m) {
        handleGenerateInvite(decodeURIComponent(m[1]), req, res).catch((err) => fail(res, err));
        return true;
      }
    }
    if (req.method === 'GET') {
      const m = pathname.match(OWNERS_ROUTE);
      if (m) {
        handleListOwners(decodeURIComponent(m[1]), req, res).catch((err) => fail(res, err));
        return true;
      }
    }
    return false;
  };
}
