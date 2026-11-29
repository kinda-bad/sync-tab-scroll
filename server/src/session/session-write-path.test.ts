import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * F013 / constitution I: session state has one write path, `SessionStore`'s
 * mutators. This scans the server's non-test source for the ways a handler
 * used to write a `Session` or `Participant` in place, so a new one fails
 * here instead of slipping in. It's a text check, so it catches the shapes
 * the codebase actually used, not every possible write.
 */
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE = path.join(SRC, 'session', 'session-store.ts');

const WRITES: RegExp[] = [
  // session.field = …, session.playbackState.field = …
  /\bsession\.[\w.]+\s*=(?!=)/,
  // session.participants.push(…), session.unlockedCatalogueIds.push(…)
  /\bsession\.\w+\.(push|splice|pop|shift|unshift|sort|reverse)\(/,
  // participant.field = … for the names handlers bind participants to
  /\b(participant|existing|host|outgoingHost|nextHost|target)\.\w+\s*=(?!=)/,
];

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('session write path', () => {
  it('only SessionStore writes Session or Participant fields', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (file === STORE || file.endsWith('test-context.ts')) continue;
      fs.readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
          if (WRITES.some((re) => re.test(line))) offenders.push(`${path.relative(SRC, file)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
