import { signValue } from './auth/cookies.js';

/**
 * Access-only invite links (owner request 2026-11-30: "an invite for those
 * who don't have an account yet that will automatically unlock the private
 * songs"). Unlike the owner invite (`POST /catalogues/:id/invite`, which
 * makes the redeemer a co-owner), a member invite only grants
 * `CatalogueMembership(grantedVia:'invite')` for each catalogue it names —
 * the same access as typing each activation key, without owning anything.
 * One link can name several catalogues, and anyone holding it can redeem it
 * until it expires, so it is shared like the key itself.
 */
export interface MemberInvitePayload {
  access: 'member';
  catalogueIds: string[];
  exp: number;
}

/** Member invites last 30 days by default: long enough for a band to get round to signing in. */
export const MEMBER_INVITE_DEFAULT_DAYS = 30;

export function signMemberInvite(catalogueIds: string[], exp: number, secret: string): string {
  const payload: MemberInvitePayload = { access: 'member', catalogueIds, exp };
  return signValue(JSON.stringify(payload), secret);
}

/** The link a member invite is shared as: the app's home page with the token in `?invite=` (the client redeems it after sign-in). */
export function memberInviteLink(publicBaseUrl: string, token: string): string {
  return `${publicBaseUrl.replace(/\/+$/, '')}/?invite=${encodeURIComponent(token)}`;
}

/** True for a well-formed member-invite payload (non-empty list of string ids, numeric expiry). */
export function isMemberInvitePayload(value: unknown): value is MemberInvitePayload {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.access === 'member' &&
    Array.isArray(v.catalogueIds) &&
    v.catalogueIds.length > 0 &&
    v.catalogueIds.every((id) => typeof id === 'string' && id.length > 0) &&
    typeof v.exp === 'number'
  );
}
