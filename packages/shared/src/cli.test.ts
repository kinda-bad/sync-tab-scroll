import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMain, runCli } from './cli';

describe('isMain', () => {
  const dirs: string[] = [];
  const tmp = () => {
    const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cli test ')));
    dirs.push(d);
    return d;
  };
  afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

  it('is true when argv[1] is the module, even with a space in the path', () => {
    const file = path.join(tmp(), 'my cli.js');
    fs.writeFileSync(file, '');
    expect(isMain(pathToFileURL(file).href, file)).toBe(true);
  });

  it('is true when argv[1] reaches the module through a symlink (pnpm .bin / workspace link)', () => {
    const dir = tmp();
    const real = path.join(dir, 'real.js');
    const link = path.join(dir, 'link.js');
    fs.writeFileSync(real, '');
    fs.symlinkSync(real, link);
    expect(isMain(pathToFileURL(real).href, link)).toBe(true);
  });

  it('is false for another file, a missing file, or no argv[1]', () => {
    const dir = tmp();
    const a = path.join(dir, 'a.js');
    const b = path.join(dir, 'b.js');
    fs.writeFileSync(a, '');
    fs.writeFileSync(b, '');
    expect(isMain(pathToFileURL(a).href, b)).toBe(false);
    expect(isMain(pathToFileURL(a).href, path.join(dir, 'missing.js'))).toBe(false);
    expect(isMain(pathToFileURL(a).href, undefined)).toBe(false);
  });
});

describe('runCli', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does nothing when the module is imported rather than run', () => {
    const main = vi.fn(async () => {});
    runCli('file:///not/the/entry.js', main, '/some/other/entry.js');
    expect(main).not.toHaveBeenCalled();
  });

  it('runs main when the module is the entry point, and exits 1 with the message on failure', async () => {
    const file = path.join(fs.realpathSync(os.tmpdir()), `run cli ${process.pid}.js`);
    fs.writeFileSync(file, '');
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await runCli(pathToFileURL(file).href, async () => {
        throw new Error('boom');
      }, file);
      expect(error).toHaveBeenCalledWith('boom');
      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      fs.rmSync(file, { force: true });
    }
  });
});
