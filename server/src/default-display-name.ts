// Default display name (feature default-display-name): a participant who
// starts or joins a session without typing a name is called "Bill", and each
// further unnamed participant in the same session gets the next Roman
// numeral: "Bill II", "Bill III", ... The server picks the name (not the
// client) because only it sees the whole session, so two people joining at
// once can't both become "Bill II".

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

/** The nth default name: 1 → "Bill", 2 → "Bill II", 3 → "Bill III". */
export function nthDefaultName(n: number): string {
  return n === 1 ? DEFAULT_DISPLAY_NAME : `${DEFAULT_DISPLAY_NAME} ${toRoman(n)}`;
}

/** True when the typed name is empty or only whitespace. */
export function isBlankDisplayName(input: string): boolean {
  return input.trim().length === 0;
}

/**
 * The first default name no one in the session already has. Everyone listed
 * counts, including disconnected participants who may still reclaim their
 * seat, and someone who typed "Bill" themselves. A name freed by a removed
 * participant is reused.
 */
export function nextDefaultDisplayName(takenNames: Iterable<string>): string {
  const taken = new Set(takenNames);
  let n = 1;
  while (taken.has(nthDefaultName(n))) n++;
  return nthDefaultName(n);
}
