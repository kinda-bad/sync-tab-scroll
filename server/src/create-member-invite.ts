import { loadConfig } from './config.js';
import { CatalogStore } from './song-catalog/catalog-store.js';
import { MEMBER_INVITE_DEFAULT_DAYS, memberInviteLink, signMemberInvite } from './member-invite.js';
import { runCli } from '@sync-tab-scroll/shared/cli';

/**
 * Operator CLI: prints an access-only invite link (member-invite.ts) for one
 * or more private catalogues. Whoever opens it and signs in gets each
 * catalogue unlocked for good, with no key to type and no ownership.
 *
 *   create-member-invite kinda-bad kinda-bad-ii [--days 30]
 *
 * Run where the server's config is (it signs with SESSION_COOKIE_SECRET and
 * links to PUBLIC_BASE_URL), e.g. on the deployed service over `railway ssh`.
 */
export async function createMemberInvite(
  catalogueIds: string[],
  days: number,
  opts: { catalogRoot: string; secret: string; publicBaseUrl: string; now?: number },
): Promise<{ link: string; expiresAt: Date; names: string[] }> {
  const catalog = (await CatalogStore.fromDisk(opts.catalogRoot)).get();
  const names = catalogueIds.map((id) => {
    const catalogue = catalog.catalogues.find((c) => c.id === id);
    if (!catalogue) throw new Error(`No catalogue "${id}" under ${opts.catalogRoot}.`);
    if (catalogue.public) throw new Error(`Catalogue "${id}" is public; it needs no invite.`);
    return catalogue.name;
  });
  const expiresAt = new Date((opts.now ?? Date.now()) + days * 24 * 60 * 60 * 1000);
  const token = signMemberInvite(catalogueIds, expiresAt.getTime(), opts.secret);
  return { link: memberInviteLink(opts.publicBaseUrl, token), expiresAt, names };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let days = MEMBER_INVITE_DEFAULT_DAYS;
  const ids: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--days') days = Number(args[++i]);
    else ids.push(args[i]);
  }
  if (ids.length === 0 || !Number.isFinite(days) || days <= 0) {
    console.error('Usage: create-member-invite <catalogue-id> [<catalogue-id> ...] [--days N]');
    console.error('  e.g. create-member-invite kinda-bad kinda-bad-ii --days 30');
    process.exit(1);
  }
  const config = loadConfig();
  if (!config.account.databaseUrl) {
    console.error('DATABASE_URL must be set: an invite is redeemed into the account store.');
    process.exit(1);
  }
  const { link, expiresAt, names } = await createMemberInvite(ids, days, {
    catalogRoot: config.catalogRoot,
    secret: config.account.sessionCookieSecret,
    publicBaseUrl: config.account.publicBaseUrl,
  });
  console.log(`Invite to ${names.join(' and ')}, valid until ${expiresAt.toISOString().slice(0, 10)}:`);
  console.log(link);
}

runCli(import.meta.url, main);
