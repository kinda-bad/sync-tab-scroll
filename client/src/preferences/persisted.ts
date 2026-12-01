/**
 * The one persisted-preference factory (constitution Principle I, 1.8.0).
 * Every personal, this-device-only setting is a `persisted()` store: the
 * store is the value's single source, and the only code that touches
 * `localStorage` is `readStorage`/`writeStorage` below. Consumers
 * (components, the engine, the lyrics overlay and band) subscribe to the
 * store; none reads storage itself, and none hand-pairs a save with an
 * apply.
 *
 * The store follows Svelte's store contract (`subscribe`/`set`/`update`),
 * so a component reads it as `$store` and plain TS calls `.subscribe`.
 * While it has subscribers it holds the value in memory; when the first
 * subscriber arrives it re-reads storage, so a value written while nobody
 * listened (another tab, a test) is picked up.
 *
 * Calling `persisted()` twice with the same key returns the same store, so
 * a key has exactly one store however many modules ask for it.
 */
import { get, writable, type Readable, type Writable } from 'svelte/store';

/** How a value is stored: `decode` returns `undefined` for a missing or invalid raw value (the default then applies); `encode` returning `null` removes the key. */
export interface Codec<T> {
  decode(raw: string): T | undefined;
  encode(value: T): string | null;
}

export interface PersistedOptions<T> {
  default: T;
  /**
   * A key an older version stored this value under. When `key` holds
   * nothing, the legacy key's value is read instead; the first write to
   * this store writes `key` and removes the legacy key. When several
   * stores share a legacy key (one setting split in two), that first write
   * also writes each sibling's migrated value into the sibling's own key,
   * so retiring the legacy key loses nobody's setting.
   */
  legacyKey?: string;
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    // Accessing localStorage itself throws when site data is blocked.
    return undefined;
  }
}

function readStorage(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** False when storage is unavailable, blocked or full; the store then keeps the value in memory for this visit. */
function writeStorage(key: string, raw: string | null): boolean {
  const s = storage();
  if (!s) return false;
  try {
    if (raw === null) s.removeItem(key);
    else s.setItem(key, raw);
    return true;
  } catch {
    return false;
  }
}

interface Entry {
  store: Writable<unknown>;
  key: string;
  /** Writes the store's current value into its own key if that key is still empty. */
  claimLegacy(): void;
}

const stores = new Map<string, Entry>();
/** Stores by the legacy key they migrate from: one old setting may have been split into several. */
const legacyGroups = new Map<string, Entry[]>();

export function persisted<T>(key: string, codec: Codec<T>, options: PersistedOptions<NoInfer<T>>): Writable<T> {
  const existing = stores.get(key);
  if (existing) return existing.store as Writable<T>;

  const { legacyKey } = options;
  // Set when a write couldn't reach storage: the value for this visit.
  let unsaved: { value: T } | undefined;

  function decode(raw: string | null): T | undefined {
    return raw === null ? undefined : codec.decode(raw);
  }

  function read(): T {
    if (unsaved) return unsaved.value;
    return decode(readStorage(key)) ?? (legacyKey ? decode(readStorage(legacyKey)) : undefined) ?? options.default;
  }

  const inner = writable<T>(read(), (set) => {
    set(read());
  });

  function set(value: T): void {
    const saved = writeStorage(key, codec.encode(value));
    unsaved = saved ? undefined : { value };
    if (saved && legacyKey && readStorage(legacyKey) !== null) {
      // Retiring the legacy key: every other store split from it keeps the
      // value it migrated, by writing that into its own key first.
      for (const sibling of legacyGroups.get(legacyKey) ?? []) if (sibling.key !== key) sibling.claimLegacy();
      writeStorage(legacyKey, null);
    }
    inner.set(value);
  }

  const store: Writable<T> = {
    subscribe: inner.subscribe,
    set,
    update(fn) {
      set(fn(get(store)));
    },
  };
  const entry: Entry = {
    store: store as Writable<unknown>,
    key,
    claimLegacy() {
      if (readStorage(key) === null) writeStorage(key, codec.encode(read()));
    },
  };
  stores.set(key, entry);
  if (legacyKey) legacyGroups.set(legacyKey, [...(legacyGroups.get(legacyKey) ?? []), entry]);
  return store;
}

/** `'on'`/`'off'`, the shape every boolean preference has always been stored in. */
export const onOffCodec: Codec<boolean> = {
  decode: (raw) => (raw === 'on' ? true : raw === 'off' ? false : undefined),
  encode: (value) => (value ? 'on' : 'off'),
};

/** `onOffCodec`, with `null` for no choice made: writing `null` removes the key. */
export const nullableOnOffCodec: Codec<boolean | null> = {
  decode: (raw) => onOffCodec.decode(raw),
  encode: (value) => (value === null ? null : onOffCodec.encode(value)),
};

/** One of a fixed set of strings, stored as itself. */
export function enumCodec<T extends string>(values: readonly T[]): Codec<T> {
  return {
    decode: (raw) => ((values as readonly string[]).includes(raw) ? (raw as T) : undefined),
    encode: (value) => value,
  };
}

/** A finite number, or `null` (stored as no key at all). */
export const nullableNumberCodec: Codec<number | null> = {
  decode: (raw) => {
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  },
  encode: (value) => (value === null ? null : String(value)),
};

/** A set of strings, stored as a JSON array. Anything else decodes as invalid. */
export const stringSetCodec: Codec<Set<string>> = {
  decode: (raw) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return undefined;
      return new Set(parsed.filter((id): id is string => typeof id === 'string'));
    } catch {
      return undefined;
    }
  },
  encode: (value) => JSON.stringify([...value]),
};

/**
 * Subscribes to a store's later changes only: `fn` skips the value the
 * store holds at subscription (the caller has already read it with
 * `get`). Returns the unsubscriber, which the caller's own dispose runs
 * (constitution Principle X).
 */
export function onChange<T>(store: Readable<T>, fn: (value: T) => void): () => void {
  let initial = true;
  const unsubscribe = store.subscribe((value) => {
    if (!initial) fn(value);
  });
  initial = false;
  return unsubscribe;
}
