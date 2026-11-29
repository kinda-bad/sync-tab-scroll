import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diffEnvKeys, checkAgainstSource } from './check-env-parity.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function exampleKeys(relPath) {
  return new Set(
    readFileSync(join(REPO_ROOT, relPath), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.split('=')[0].trim()),
  );
}

function withTempFiles(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'env-parity-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('matching keys on both sides pass (no mismatches)', () => {
  withTempFiles((dir) => {
    const envPath = join(dir, '.env');
    const examplePath = join(dir, '.env.example');
    writeFileSync(envPath, 'PORT=6080\nCATALOG_ROOT=./catalog\n');
    writeFileSync(examplePath, 'PORT=6080\nCATALOG_ROOT=./catalog\n');

    const result = diffEnvKeys(envPath, examplePath);

    assert.deepEqual(result, { missingFromEnv: [], missingFromExample: [] });
  });
});

test('a key present in .env.example but missing from .env fails', () => {
  withTempFiles((dir) => {
    const envPath = join(dir, '.env');
    const examplePath = join(dir, '.env.example');
    writeFileSync(envPath, 'PORT=6080\n');
    writeFileSync(examplePath, 'PORT=6080\nCATALOG_ROOT=./catalog\n');

    const result = diffEnvKeys(envPath, examplePath);

    assert.deepEqual(result.missingFromEnv, ['CATALOG_ROOT']);
    assert.deepEqual(result.missingFromExample, []);
  });
});

test('a key present in .env but missing from .env.example fails', () => {
  withTempFiles((dir) => {
    const envPath = join(dir, '.env');
    const examplePath = join(dir, '.env.example');
    writeFileSync(envPath, 'PORT=6080\nSECRET_KEY=abc123\n');
    writeFileSync(examplePath, 'PORT=6080\n');

    const result = diffEnvKeys(envPath, examplePath);

    assert.deepEqual(result.missingFromEnv, []);
    assert.deepEqual(result.missingFromExample, ['SECRET_KEY']);
  });
});

test('an absent .env file passes trivially — nothing to drift against', () => {
  withTempFiles((dir) => {
    const envPath = join(dir, '.env');
    const examplePath = join(dir, '.env.example');
    writeFileSync(examplePath, 'PORT=6080\nCATALOG_ROOT=./catalog\n');

    const result = diffEnvKeys(envPath, examplePath);

    assert.deepEqual(result, { missingFromEnv: [], missingFromExample: [] });
  });
});

test('server/.env.example documents the account-layer config surface (constitution Principle VIII, T001)', () => {
  const keys = exampleKeys('server/.env.example');
  for (const required of [
    'DATABASE_URL',
    'GOOGLE_OAUTH_CLIENT_ID',
    'GOOGLE_OAUTH_CLIENT_SECRET',
    'GITHUB_OAUTH_CLIENT_ID',
    'GITHUB_OAUTH_CLIENT_SECRET',
    'SESSION_COOKIE_SECRET',
    'PUBLIC_BASE_URL',
  ]) {
    assert.ok(keys.has(required), `server/.env.example is missing the ${required} key`);
  }
});

test('blank lines and #-comments are ignored when parsing keys', () => {
  withTempFiles((dir) => {
    const envPath = join(dir, '.env');
    const examplePath = join(dir, '.env.example');
    writeFileSync(envPath, '# a comment\nPORT=6080\n\nCATALOG_ROOT=./catalog\n');
    writeFileSync(examplePath, 'PORT=6080\n# another comment\nCATALOG_ROOT=./catalog\n\n');

    const result = diffEnvKeys(envPath, examplePath);

    assert.deepEqual(result, { missingFromEnv: [], missingFromExample: [] });
  });
});

// CI mode (constitution Principle VIII): CI has no .env, so each
// .env.example is compared with the keys the app's config actually reads.
test('CI mode: example keys matching the config reads pass', () => {
  withTempFiles((dir) => {
    writeFileSync(join(dir, '.env.example'), 'PORT=6080\nDATABASE_URL=\n');
    writeFileSync(join(dir, 'config.ts'), "const a = process.env.PORT ?? 1;\nconst b = process.env.DATABASE_URL || undefined;\n");
    const result = checkAgainstSource({ example: join(dir, '.env.example'), config: [join(dir, 'config.ts')] });
    assert.deepEqual(result.errors, []);
  });
});

test('CI mode: a key read by config but missing from the example fails, and so does an unread example key', () => {
  withTempFiles((dir) => {
    writeFileSync(join(dir, '.env.example'), 'PORT=6080\nSTALE_KEY=x\n');
    writeFileSync(join(dir, 'config.ts'), 'process.env.PORT; process.env.NEW_KEY;');
    const { errors } = checkAgainstSource({ example: join(dir, '.env.example'), config: [join(dir, 'config.ts')] });
    assert.equal(errors.length, 2);
    assert.match(errors.join('\n'), /NEW_KEY/);
    assert.match(errors.join('\n'), /STALE_KEY/);
  });
});

test('CI mode never passes vacuously: a missing example or config, or a config that reads nothing, fails', () => {
  withTempFiles((dir) => {
    writeFileSync(join(dir, 'empty.ts'), 'export {};');
    writeFileSync(join(dir, '.env.example'), 'PORT=1\n');
    assert.notDeepEqual(checkAgainstSource({ example: join(dir, 'nope.example'), config: [join(dir, 'empty.ts')] }).errors, []);
    assert.notDeepEqual(checkAgainstSource({ example: join(dir, '.env.example'), config: [join(dir, 'nope.ts')] }).errors, []);
    assert.notDeepEqual(checkAgainstSource({ example: join(dir, '.env.example'), config: [join(dir, 'empty.ts')] }).errors, []);
  });
});

test('CI mode: a config directory is scanned recursively for import.meta.env reads, skipping tests; --prefix and --build-time narrow the keys', () => {
  withTempFiles((dir) => {
    mkdirSync(join(dir, 'src', 'deep'), { recursive: true });
    writeFileSync(join(dir, '.env.example'), 'VITE_BACKEND_PORT=6080\n');
    writeFileSync(join(dir, 'src', 'deep', 'ws.ts'), 'import.meta.env.VITE_BACKEND_PORT;');
    writeFileSync(join(dir, 'src', 'build.ts'), 'import.meta.env.VITE_APP_COMMIT; process.env.RAILWAY_GIT_COMMIT_SHA;');
    writeFileSync(join(dir, 'src', 'ws.test.ts'), 'import.meta.env.VITE_TEST_ONLY;');
    const result = checkAgainstSource({
      example: join(dir, '.env.example'),
      config: [join(dir, 'src')],
      prefix: 'VITE_',
      buildTime: ['VITE_APP_COMMIT'],
    });
    assert.deepEqual(result.errors, []);
  });
});

test('CI mode: --sole-reader fails when a non-test file other than the config module reads process.env', () => {
  withTempFiles((dir) => {
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, '.env.example'), 'PORT=1\n');
    writeFileSync(join(dir, 'src', 'config.ts'), 'process.env.PORT;');
    writeFileSync(join(dir, 'src', 'cli.ts'), 'process.env.PORT;');
    writeFileSync(join(dir, 'src', 'cli.test.ts'), 'process.env.PORT;');
    const { errors } = checkAgainstSource({ example: join(dir, '.env.example'), config: [join(dir, 'src', 'config.ts')], soleReader: join(dir, 'src') });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /cli\.ts/);
  });
});

test('CI mode passes on the real server and client config surfaces', () => {
  const server = checkAgainstSource({
    example: join(REPO_ROOT, 'server/.env.example'),
    config: [join(REPO_ROOT, 'server/src/config.ts')],
    soleReader: join(REPO_ROOT, 'server/src'),
  });
  assert.deepEqual(server.errors, []);
  const client = checkAgainstSource({
    example: join(REPO_ROOT, 'client/.env.example'),
    config: [join(REPO_ROOT, 'client/vite.config.ts'), join(REPO_ROOT, 'client/src')],
    prefix: 'VITE_',
    buildTime: ['VITE_APP_COMMIT'],
  });
  assert.deepEqual(client.errors, []);
});
