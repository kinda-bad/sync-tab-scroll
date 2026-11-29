import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function parseKeys(path) {
  if (!existsSync(path)) return null;
  return new Set(
    readFileSync(path, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.split('=')[0].trim()),
  );
}

/**
 * Compares an app's .env against its committed .env.example. An absent
 * .env passes trivially (a fresh clone genuinely has no .env — it's
 * git-ignored — so there's nothing to drift against); CI uses
 * `checkAgainstSource` instead, which never passes vacuously.
 */
export function diffEnvKeys(envPath, examplePath) {
  const envKeys = parseKeys(envPath);
  const exampleKeys = parseKeys(examplePath) ?? new Set();

  if (envKeys === null) {
    return { missingFromEnv: [], missingFromExample: [] };
  }

  return {
    missingFromEnv: [...exampleKeys].filter((k) => !envKeys.has(k)),
    missingFromExample: [...envKeys].filter((k) => !exampleKeys.has(k)),
  };
}

const SOURCE_FILE = /\.(ts|mts|js|mjs|svelte)$/;
const TEST_FILE = /\.(test|spec|ct\.spec|type-test)\.[a-z]+$/;
const ENV_READ = /(?:process\.env|import\.meta\.env)\.([A-Z_][A-Z0-9_]*)/g;
const PROCESS_ENV = /process\.env\b/;

/** Non-test source files at `path` (a file, or a directory walked recursively, skipping node_modules and dist). */
function sourceFiles(path) {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === 'dist' ? [] : sourceFiles(full);
    return SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name) ? [full] : [];
  });
}

/**
 * CI mode (constitution Principle VIII): compares an app's committed
 * `.env.example` with the env keys its config actually reads, since CI has no
 * `.env`. Fails, rather than passing vacuously, when the example or a config
 * path is missing or the config reads no keys at all.
 *
 * - `config`: files or directories whose `process.env.X` / `import.meta.env.X`
 *   reads define the app's config surface.
 * - `prefix`: only keys with this prefix count (the client's `VITE_`, since
 *   Vite only exposes those to the app).
 * - `buildTime`: keys the build injects itself, never set in `.env` (the
 *   client's `VITE_APP_COMMIT`, which vite.config.ts fills in from git).
 * - `soleReader`: a source directory in which no non-test file other than the
 *   `config` files may read `process.env` (only the config module reads it).
 */
export function checkAgainstSource({ example, config, prefix = '', buildTime = [], soleReader }) {
  const errors = [];
  const exampleKeys = parseKeys(example);
  if (exampleKeys === null) errors.push(`${example} does not exist`);

  const configFiles = [];
  for (const path of config) {
    if (!existsSync(path)) errors.push(`config path ${path} does not exist`);
    else configFiles.push(...sourceFiles(path));
  }

  const read = new Set();
  for (const file of configFiles) {
    for (const [, key] of readFileSync(file, 'utf8').matchAll(ENV_READ)) {
      if (key.startsWith(prefix) && !buildTime.includes(key)) read.add(key);
    }
  }
  if (configFiles.length > 0 && read.size === 0) errors.push(`no env keys read in ${config.join(', ')}: nothing to compare ${example} with`);

  if (exampleKeys !== null && read.size > 0) {
    const notInExample = [...read].filter((k) => !exampleKeys.has(k));
    const notRead = [...exampleKeys].filter((k) => !read.has(k));
    if (notInExample.length > 0) errors.push(`read by config but missing from ${example}: ${notInExample.join(', ')}`);
    if (notRead.length > 0) errors.push(`in ${example} but never read by config: ${notRead.join(', ')}`);
  }

  if (soleReader) {
    const configSet = new Set(configFiles.map((f) => resolve(f)));
    for (const file of sourceFiles(soleReader)) {
      if (!configSet.has(resolve(file)) && PROCESS_ENV.test(readFileSync(file, 'utf8'))) {
        errors.push(`${relative(process.cwd(), file)} reads process.env; only the config module may (constitution Principle VIII)`);
      }
    }
  }

  return { errors };
}

function parseSourceArgs(args) {
  const opts = { config: [], buildTime: [] };
  for (let i = 0; i < args.length; i += 2) {
    const [flag, value] = [args[i], args[i + 1]];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === '--example') opts.example = value;
    else if (flag === '--config') opts.config.push(value);
    else if (flag === '--prefix') opts.prefix = value;
    else if (flag === '--build-time') opts.buildTime.push(...value.split(','));
    else if (flag === '--sole-reader') opts.soleReader = value;
    else throw new Error(`unknown flag ${flag}`);
  }
  if (!opts.example || opts.config.length === 0) throw new Error('--example and at least one --config are required');
  return opts;
}

const USAGE = `Usage:
  check-env-parity.mjs <.env path> <.env.example path>
  check-env-parity.mjs --example <.env.example> --config <file|dir> [--config ...]
                       [--prefix VITE_] [--build-time KEY,...] [--sole-reader <src dir>]`;

function main() {
  const args = process.argv.slice(2);
  if (args[0]?.startsWith('--')) {
    let opts;
    try {
      opts = parseSourceArgs(args);
    } catch (err) {
      console.error(`${err.message}\n${USAGE}`);
      process.exit(2);
    }
    const { errors } = checkAgainstSource(opts);
    if (errors.length === 0) process.exit(0);
    console.error(`Env config mismatch for ${opts.example}:`);
    for (const e of errors) console.error(`  ${e}`);
    process.exit(1);
  }

  const [envPath, examplePath] = args;
  if (!envPath || !examplePath) {
    console.error(USAGE);
    process.exit(2);
  }

  const { missingFromEnv, missingFromExample } = diffEnvKeys(envPath, examplePath);

  if (missingFromEnv.length === 0 && missingFromExample.length === 0) {
    process.exit(0);
  }

  console.error(`Key shape mismatch between ${envPath} and ${examplePath}:`);
  if (missingFromEnv.length > 0) {
    console.error(`  In ${examplePath} but missing from ${envPath}: ${missingFromEnv.join(', ')}`);
  }
  if (missingFromExample.length > 0) {
    console.error(`  In ${envPath} but missing from ${examplePath}: ${missingFromExample.join(', ')}`);
  }
  process.exit(1);
}

// Entry check: a local copy of @sync-tab-scroll/shared/cli's isMain. This
// script runs from the repo root before anything is built (pre-commit, and
// CI's env-parity step), and the root package doesn't depend on the
// workspace packages, so it can't import the shared TS helper.
function isMain() {
  try {
    return !!process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isMain()) {
  main();
}
