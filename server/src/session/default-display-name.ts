// Display names within a session (features default-display-name and
// unique-display-names).
//
// A participant who starts or joins a session without typing a name is called
// "Bill", and each further unnamed participant gets the next Roman numeral:
// "Bill II", "Bill III", ...
//
// No two participants in a session share a name. A typed name that someone
// already has gets a numeral too: if it already ends in one ("Ann II"), the
// numeral goes up ("Ann III"); otherwise " II" is added ("Ann" → "Ann II").
// Names are compared ignoring case and surrounding spaces, so "ann" clashes
// with "Ann".
//
// The server picks the name (not the client) because only it sees the whole
// session, so two people joining at once can't end up with the same name.

import { DISPLAY_NAME_MAX_LENGTH } from '../input-validation.js';

export const DEFAULT_DISPLAY_NAME = 'Bill';

const NUMERALS: [number, string][] = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

/** Roman numeral for a positive integer (1 → "I", 4 → "IV", 14 → "XIV"). */
export function toRoman(n: number): string {
  let out = '';
  let rest = n;
  for (const [value, numeral] of NUMERALS) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

/**
 * The value of an upper-case Roman numeral written the standard way ("XIV" →
 * 14), or null for anything else, including non-standard forms like "IIII"
 * or "IC" and lower case.
 */
export function fromRoman(numeral: string): number | null {
  if (!/^[MDCLXVI]+$/.test(numeral)) return null;
  let rest = numeral;
  let n = 0;
  for (const [value, symbol] of NUMERALS) {
    while (rest.startsWith(symbol)) {
      n += value;
      rest = rest.slice(symbol.length);
    }
  }
  // Round-tripping rejects non-standard spellings that the greedy read above
  // would still add up.
  return rest === '' && toRoman(n) === numeral ? n : null;
}

/** The nth default name: 1 → "Bill", 2 → "Bill II", 3 → "Bill III". */
export function nthDefaultName(n: number): string {
  return withNumeral(DEFAULT_DISPLAY_NAME, n);
}

/** True when the typed name is empty or only whitespace. */
export function isBlankDisplayName(input: string): boolean {
  return input.trim().length === 0;
}

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/** `base` with numeral n: 1 is the bare base, 2 adds " II", and so on. */
function withNumeral(base: string, n: number): string {
  if (n === 1) return base;
  const suffix = ` ${toRoman(n)}`;
  // Stay inside the length limit by shortening the base, not the numeral.
  const room = DISPLAY_NAME_MAX_LENGTH - suffix.length;
  return `${base.length > room ? base.slice(0, room).trimEnd() : base}${suffix}`;
}

/**
 * Split a name into its base and trailing Roman numeral: "Ann III" → ["Ann",
 * 3], "Louis XIV" → ["Louis", 14]. A name without one counts as numeral 1:
 * "Ann" → ["Ann", 1]. The numeral must follow a space, so "XIV" alone or
 * "Max" is not split.
 */
export function splitNumeral(name: string): [string, number] {
  const match = /^(.*\S) +(\S+)$/.exec(name.trim());
  if (match) {
    const n = fromRoman(match[2]);
    if (n !== null) return [match[1], n];
  }
  return [name.trim(), 1];
}

/**
 * `name` itself if no one in `takenNames` has it, otherwise the next free
 * numbered form: "Ann" → "Ann II", "Ann II" → "Ann III", skipping any that are
 * also taken. Everyone listed counts, including disconnected participants who
 * may still reclaim their seat.
 */
export function uniqueDisplayName(name: string, takenNames: Iterable<string>): string {
  const taken = new Set(Array.from(takenNames, nameKey));
  if (!taken.has(nameKey(name))) return name;
  const [base, start] = splitNumeral(name);
  let n = start + 1;
  while (taken.has(nameKey(withNumeral(base, n)))) n++;
  return withNumeral(base, n);
}

/**
 * The first default name no one in the session already has: "Bill", then
 * "Bill II", "Bill III"... A name freed by a removed participant is reused.
 */
export function nextDefaultDisplayName(takenNames: Iterable<string>): string {
  return uniqueDisplayName(DEFAULT_DISPLAY_NAME, takenNames);
}
