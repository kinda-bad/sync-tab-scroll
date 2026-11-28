import { test, expect } from '@playwright/test';
import { createSessionAsHost, joinSessionAsMember, readStoredSession } from './helpers';

// default-display-name: the name field is optional. Whoever leaves it blank
// is called "Bill", then "Bill II", "Bill III"... within the session, and a
// refresh keeps the name the server picked.
test('unnamed host and members become Bill, Bill II and Bill III', async ({ page, browser }) => {
  await createSessionAsHost(page, '');
  const host = await readStoredSession(page);
  expect(host.displayName).toBe('Bill');

  const second = await joinSessionAsMember(browser, '', host.code);
  expect((await readStoredSession(second.page)).displayName).toBe('Bill II');

  const third = await joinSessionAsMember(browser, '   ', host.code);
  expect((await readStoredSession(third.page)).displayName).toBe('Bill III');

  // A refresh rejoins with the stored name, so the seat stays "Bill II".
  await second.page.reload();
  await expect.poll(async () => (await readStoredSession(second.page)).displayName).toBe('Bill II');

  await second.context.close();
  await third.context.close();
});
