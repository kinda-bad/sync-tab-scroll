import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCatalogue } from '@sync-tab-scroll/pipeline';
import { verifySignedValue } from './auth/cookies.js';
import { createMemberInvite } from './create-member-invite.js';

describe('create-member-invite CLI', () => {
  let root: string;
  const opts = () => ({ catalogRoot: root, secret: 's'.repeat(40), publicBaseUrl: 'https://sts.example.com/', now: Date.UTC(2026, 10, 30) });

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sts-cli-invite-'));
    await createCatalogue(root, 'band-i', 'Band I', 'private', 'key-one');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('prints a home-page link whose token names the catalogues and expires after the given days', async () => {
    const { link, expiresAt, names } = await createMemberInvite(['band-i'], 30, opts());
    expect(names).toEqual(['Band I']);
    expect(expiresAt.toISOString().slice(0, 10)).toBe('2026-12-30');
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe('https://sts.example.com/');
    const payload = JSON.parse(verifySignedValue(url.searchParams.get('invite')!, 's'.repeat(40))!);
    expect(payload).toEqual({ access: 'member', catalogueIds: ['band-i'], exp: expiresAt.getTime() });
  });

  it('refuses a catalogue that is not on the server', async () => {
    await expect(createMemberInvite(['nope'], 30, opts())).rejects.toThrow(/No catalogue "nope"/);
  });
});
