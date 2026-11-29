/**
 * Part-name extraction (feedback part-name-instrument-ux F001, ui.md):
 * pure module — no framework imports — mapping a song's raw GP part names
 * (in track order) to `{instrument, detail}` display pairs. The instrument
 * is the prominent element at every render site (part picker, participant
 * list, "Playing: X" label, Tracks tab); the detail (performer name, GP's
 * own qualifier, or a numbering fallback) renders de-emphasized.
 *
 * Rules (plan-settings-ux-bundle-2026-07-19-d27d.md):
 *  - "Name (Instrument)" → instrument prominent, performer as detail;
 *    a numeral qualifier stays on the instrument line ("M. Bellamy
 *    (Guitar I)" → {"Guitar I", "M. Bellamy"}).
 *  - Bare instrument names pass through, trailing roman-numeral/digit
 *    qualifiers included ("Keyboards I" → {"Keyboards I", null}); a comma
 *    qualifier becomes the detail ("Guitar, lead" → {Guitar, "lead"}).
 *    Modifier words stay attached ("Backing Vocals" is one instrument
 *    phrase, not vocals-by-Backing).
 *  - Per-song uniqueness of the instrument name: parts that share one are
 *    numbered on the instrument line in track order, whatever their
 *    details (user, 2026-11-28).
 *  - Unrecognizable names fall back to the raw name whole ({raw, null}).
 *  - Dictionary is deliberately small and grow-as-needed (plan OQ3).
 */

export interface PartDisplayName {
  instrument: string;
  detail: string | null;
}

const INSTRUMENT_WORDS = new Set([
  'guitar',
  'bass',
  'drums',
  'vocals',
  'keys',
  'keyboards',
  'synth',
  'piano',
  'strings',
  'brass',
  'organ',
  'percussion',
  'tambourine',
]);

const SEPARATOR = ' · ';

function isNumeralToken(token: string): boolean {
  // Roman numerals (I, II, III, IV, …) or plain digits.
  return /^[IVX]+$/.test(token) || /^\d+$/.test(token);
}

/** Capitalize a word for display, leaving a numeral qualifier ("II") as is. */
function displayWord(word: string): string {
  return isNumeralToken(word) ? word : capitalizeWord(word);
}

function capitalizeWord(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Parse a phrase as an instrument phrase: strip a comma qualifier
 * ("Guitar, lead"), then require a dictionary word among what remains.
 * Trailing roman-numeral/digit qualifiers ("Keyboards I") stay part of
 * the instrument. Returns null when no instrument is recognizable.
 */
function parseInstrumentPhrase(phrase: string): { instrument: string; qualifier: string | null } | null {
  const [head, ...commaRest] = phrase.split(',');
  const commaQualifier = commaRest.join(',').trim() || null;

  const tokens = head.trim().split(/\s+/).filter(Boolean);
  if (!tokens.some((t) => INSTRUMENT_WORDS.has(t.toLowerCase()))) {
    return null;
  }

  return {
    instrument: tokens.map(displayWord).join(' '),
    qualifier: commaQualifier,
  };
}

function extractOne(raw: string): PartDisplayName {
  const trimmed = raw.trim();

  // "Name (Instrument)" — performer outside, instrument phrase inside.
  const parenMatch = /^(.+?)\s*\(([^)]+)\)$/.exec(trimmed);
  if (parenMatch) {
    const parsed = parseInstrumentPhrase(parenMatch[2].trim());
    if (parsed) {
      const performer = parenMatch[1].trim();
      const detailParts = [performer];
      if (parsed.qualifier) detailParts.push(parsed.qualifier);
      return { instrument: parsed.instrument, detail: detailParts.join(SEPARATOR) };
    }
    return { instrument: trimmed, detail: null };
  }

  // Bare instrument phrase.
  const parsed = parseInstrumentPhrase(trimmed);
  if (parsed) {
    return { instrument: parsed.instrument, detail: parsed.qualifier };
  }

  // Unrecognizable — the raw name whole.
  return { instrument: trimmed, detail: null };
}

/**
 * Map a song's raw part names (in track order) to unique
 * `{instrument, detail}` display pairs.
 */
export function partDisplayNames(rawNames: string[]): PartDisplayName[] {
  const extracted = rawNames.map(extractOne);

  // Per-song uniqueness (user, 2026-11-28): parts that show the same
  // instrument name are numbered on the instrument line, in track order,
  // whatever their details ("Backing Vocals 1" · Alex Turner, "Backing
  // Vocals 2" · Matt Helders).
  const counts = new Map<string, number>();
  for (const p of extracted) counts.set(p.instrument, (counts.get(p.instrument) ?? 0) + 1);
  const seen = new Map<string, number>();
  return extracted.map((p) => {
    if ((counts.get(p.instrument) ?? 0) <= 1) return p;
    const n = (seen.get(p.instrument) ?? 0) + 1;
    seen.set(p.instrument, n);
    return { instrument: `${p.instrument} ${n}`, detail: p.detail };
  });
}

/**
 * Single-string form for plain-text contexts (participant-list sublabels
 * and other places that can't style the detail separately).
 */
export function formatPartDisplayName(p: PartDisplayName): string {
  return p.detail ? `${p.instrument}${SEPARATOR}${p.detail}` : p.instrument;
}
