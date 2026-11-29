import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveUnder } from './safe-path.js';

// F001 / constitution IX: a path built from user input is confirmed to stay
// under its intended root.
describe('resolveUnder', () => {
  const root = path.resolve('/srv/catalog');

  it('resolves a child path under the root', () => {
    expect(resolveUnder(root, 'my-band', 'song')).toBe(path.join(root, 'my-band', 'song'));
  });

  it.each([['..'], ['../x'], ['a/../../x'], ['/etc'], ['']])('refuses %j, which does not land strictly under the root', (segment) => {
    expect(() => resolveUnder(root, segment)).toThrow(/outside/);
  });

  it('refuses a sibling directory that only shares the root as a prefix', () => {
    expect(() => resolveUnder(root, '../catalog-evil')).toThrow(/outside/);
  });
});
