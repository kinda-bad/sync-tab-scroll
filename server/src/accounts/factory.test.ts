import { describe, expect, it } from 'vitest';
import { createAccountStore } from './factory.js';
import { NullAccountStore } from './null-store.js';
import { PgAccountStore } from './pg-store.js';

describe('createAccountStore', () => {
  it.each([
    ['undefined', undefined],
    ['empty', ''],
  ])('selects the disabled NullAccountStore when DATABASE_URL is %s', (_label, url) => {
    const store = createAccountStore(url);
    expect(store).toBeInstanceOf(NullAccountStore);
    expect(store.enabled).toBe(false);
  });

  it('selects the Postgres store for a configured URL, without connecting at construction', async () => {
    // Port 9 (discard) is never a Postgres server: construction must not try to reach it.
    const store = createAccountStore('postgres://nobody@127.0.0.1:9/none');
    expect(store).toBeInstanceOf(PgAccountStore);
    expect(store.enabled).toBe(true);
    await store.close();
  });
});
