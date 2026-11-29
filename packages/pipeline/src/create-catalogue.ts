#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { promisify } from 'node:util';
import { runCli } from '@sync-tab-scroll/shared/cli';
import { CATALOGUE_KEY_HASH_BYTES, SLUG_MAX_LENGTH, isValidCatalogueSlug } from '@sync-tab-scroll/shared';
import { resolveUnder } from './safe-path.js';

export type CatalogueVisibility = 'public' | 'private';

/**
 * The on-disk `catalogue.json` gate record of a private catalogue
 * (datamodel.md Catalogue Activation Key): the one definition of its shape,
 * written here and read by the server's catalog loader (constitution VI).
 */
export interface CatalogueRecord {
  /** Display name. */
  name: string;
  /** Random per-catalogue salt, hex. */
  salt: string;
  /** `scrypt(key, salt, 64)`, hex. The raw key is never written. */
  hash: string;
  /** Monotonic key generation; absent on records written before epochs existed, which read as `1`. */
  epoch?: number;
}

const HEX = /^(?:[0-9a-f]{2})+$/i;

/**
 * Parses and validates a `catalogue.json` (constitution IX: the file is
 * operator-edited input). Throws an Error naming the first problem. A record
 * that parses but has the wrong shape could never be unlocked, so callers
 * treat it like unparseable JSON rather than serving the catalogue.
 */
export function parseCatalogueRecord(text: string): CatalogueRecord {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('not a JSON object');
  const { name, salt, hash, epoch } = value as Record<string, unknown>;
  if (typeof name !== 'string' || name === '') throw new Error('"name" must be a non-empty string');
  if (typeof salt !== 'string' || !HEX.test(salt)) throw new Error('"salt" must be a hex string');
  if (typeof hash !== 'string' || !HEX.test(hash) || hash.length !== CATALOGUE_KEY_HASH_BYTES * 2) {
    throw new Error(`"hash" must be ${CATALOGUE_KEY_HASH_BYTES} bytes of hex`);
  }
  if (epoch !== undefined && !(Number.isInteger(epoch) && (epoch as number) >= 1)) throw new Error('"epoch" must be a positive integer');
  return epoch === undefined ? { name, salt, hash } : { name, salt, hash, epoch: epoch as number };
}

const scrypt = promisify(crypto.scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;

function serializeRecord(record: CatalogueRecord): string {
  return JSON.stringify(record, null, 2) + '\n';
}

/**
 * Creates a catalogue directory under `catalogRoot` (pipeline.md's Inputs &
 * Outputs On Disk). A `private` catalogue writes a `catalogue.json` gate
 * record (datamodel.md Catalogue Activation Key) holding the display
 * `name`, a random per-catalogue `salt`, and `scrypt(key, salt, 64)` — the
 * raw activation key itself is never written to disk, only hashed. A
 * `public` catalogue creates the directory alone, with no `catalogue.json`
 * (the loader treats the absence of that record as the public signal —
 * datamodel.md Catalogue).
 *
 * Asynchronous throughout (async `scrypt` and `fs`): besides the operator
 * CLI, the server's `POST /catalogues` route calls this in its request path,
 * where a synchronous scrypt would block every other request.
 */
export async function createCatalogue(catalogRoot: string, slug: string, name: string, visibility: CatalogueVisibility, key?: string): Promise<void> {
  // Constitution IX: the slug names a directory, so it must pass the shared
  // allow-list, and the resolved directory must stay under catalogRoot.
  if (!isValidCatalogueSlug(slug)) {
    throw new Error(`Invalid catalogue slug "${slug}": use lowercase letters, digits and hyphens (at most ${SLUG_MAX_LENGTH}), not "default"`);
  }
  const catalogueDir = resolveUnder(catalogRoot, slug);
  if (visibility === 'private' && !key) {
    throw new Error('A private catalogue requires an activation key');
  }
  await fs.promises.mkdir(catalogueDir, { recursive: true });

  if (visibility === 'public' || !key) return;

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scrypt(key, salt, CATALOGUE_KEY_HASH_BYTES)).toString('hex');

  // epoch starts at 1 (datamodel.md Catalogue Activation Key); rotating the key
  // bumps it, stranding memberships redeemed under an older epoch (§13 S5).
  const record: CatalogueRecord = { name, salt, hash, epoch: 1 };
  await fs.promises.writeFile(path.join(catalogueDir, 'catalogue.json'), serializeRecord(record), 'utf8');
}

/**
 * Rotates a private catalogue's activation key (datamodel.md; §13 S5):
 * regenerates `salt`/`hash` for `newKey` and **bumps `epoch`** (an absent epoch
 * on a legacy record is treated as `1`, so it becomes `2`). Bumping the epoch is
 * what actually revokes previously-redeemed leaked-key access — a durable
 * `CatalogueMembership` granted under the old epoch no longer matches. Throws if
 * the catalogue doesn't exist or is public (no key record to rotate).
 */
export function rotateCatalogueKey(catalogRoot: string, slug: string, newKey: string): void {
  // Containment only, not the slug allow-list: an operator may rotate a
  // catalogue created before the allow-list existed.
  const catalogueJsonPath = path.join(resolveUnder(catalogRoot, slug), 'catalogue.json');
  if (!fs.existsSync(catalogueJsonPath)) {
    throw new Error(`No private catalogue.json to rotate at ${catalogueJsonPath} (a public catalogue has no key).`);
  }
  const existing = parseCatalogueRecord(fs.readFileSync(catalogueJsonPath, 'utf8'));

  // Sync scrypt is fine here: rotation runs only from the operator CLI.
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(newKey, salt, CATALOGUE_KEY_HASH_BYTES).toString('hex');
  const record: CatalogueRecord = { name: existing.name, salt, hash, epoch: (existing.epoch ?? 1) + 1 };
  fs.writeFileSync(catalogueJsonPath, serializeRecord(record), 'utf8');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  // `rotate` subcommand: create-catalogue rotate <catalogRoot> <slug> <newKey>
  if (args[0] === 'rotate') {
    const [, catalogRoot, slug, newKey] = args;
    if (!catalogRoot || !slug || !newKey) {
      console.error('Usage: create-catalogue rotate <catalogRoot> <slug> <newKey>');
      process.exit(1);
    }
    rotateCatalogueKey(catalogRoot, slug, newKey);
    console.log(`Rotated activation key for catalogue ${slug} (${catalogRoot}) — epoch bumped, old key-grants stranded`);
    return;
  }

  const [catalogRoot, slug, name, visibilityArg, key] = args;
  if (!catalogRoot || !slug || !name || (visibilityArg !== 'public' && visibilityArg !== 'private')) {
    console.error('Usage: create-catalogue <catalogRoot> <slug> <name> <public|private> [key]');
    console.error('       create-catalogue rotate <catalogRoot> <slug> <newKey>');
    process.exit(1);
  }
  if (visibilityArg === 'private' && !key) {
    console.error('A private catalogue requires an activation key: create-catalogue <catalogRoot> <slug> <name> private <key>');
    process.exit(1);
  }
  await createCatalogue(catalogRoot, slug, name, visibilityArg, key);
  console.log(`Created ${visibilityArg} catalogue ${slug} (${catalogRoot})`);
}

runCli(import.meta.url, main);
