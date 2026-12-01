/**
 * Every personal, this-device-only preference (ui.md Settings), each a
 * `persisted()` store (persisted.ts, constitution Principle I). The server
 * knows about none of them. Components bind to these stores, and the
 * engine, the lyrics ticker and the horizontal lyrics band subscribe to
 * them; nothing else reads or writes the keys below. The storage keys and
 * stored formats are the ones each setting has always used, so a user's
 * settings carry over.
 */
import { derived, get, type Readable, type Writable } from 'svelte/store';
import type { CatalogPart, HostBarsPerRow } from '@sync-tab-scroll/shared';
import { enumCodec, nullableNumberCodec, nullableOnOffCodec, onOffCodec, persisted, stringSetCodec } from './persisted';

// --- Lyrics ticker (Settings › Lyrics) ---

/**
 * Whether the in-tab lyrics ticker is shown (menu-consolidation). It used
 * to be the Bar's lyrics toggle; as a setting it persists. Default shown.
 * Only the in-tab ticker and the horizontal view's in-tab band follow it:
 * the Lyrics part's own lyrics always show.
 */
export const lyricsVisible = persisted('sync-tab-scroll:lyrics-visible', onOffCodec, { default: true });

export const LYRICS_TICKER_FONT_SIZES = ['small', 'medium', 'large', 'huge'] as const;
export type LyricsTickerFontSize = (typeof LYRICS_TICKER_FONT_SIZES)[number];
/** The ticker's (and the in-tab band's) font step (lyrics.css and horizontal-view.css map it to rem). */
export const lyricsTickerFontSize = persisted('sync-tab-scroll:lyrics-ticker-font-size', enumCodec(LYRICS_TICKER_FONT_SIZES), {
  default: 'large',
});

export const LYRICS_TICKER_POSITIONS = ['top', 'bottom'] as const;
export type LyricsTickerPosition = (typeof LYRICS_TICKER_POSITIONS)[number];
/** Whether the ticker fixes to the top or the bottom of the viewport (feature lyrics-ticker-position-preference). Default top since 2026-11-29. */
export const lyricsTickerPosition = persisted('sync-tab-scroll:lyrics-ticker-position', enumCodec(LYRICS_TICKER_POSITIONS), {
  default: 'top',
});

export const LYRICS_TICKER_ANCHORS = ['center', 'left'] as const;
export type LyricsTickerAnchor = (typeof LYRICS_TICKER_ANCHORS)[number];
/** Where the highlighted syllable sits in the strip (lyrics-ticker-scroll-modes): `left` shows more of what's coming. */
export const lyricsTickerAnchor = persisted('sync-tab-scroll:lyrics-ticker-anchor', enumCodec(LYRICS_TICKER_ANCHORS), {
  default: 'center',
});

export const LYRICS_TICKER_SCROLLS = ['glide', 'constant', 'edge', 'line'] as const;
export type LyricsTickerScroll = (typeof LYRICS_TICKER_SCROLLS)[number];
/**
 * How the strip moves (lyrics-ticker-scroll-modes): `glide` (the default
 * since 2026-11-28: the horizontal view's lyrics band in the strip),
 * `constant` (every syllable), `edge` (pages near an edge) or `line` (one
 * lyric line at a time).
 */
export const lyricsTickerScroll = persisted('sync-tab-scroll:lyrics-ticker-scroll', enumCodec(LYRICS_TICKER_SCROLLS), {
  default: 'glide',
});

/**
 * What the ticker and the horizontal band draw at each measure boundary
 * (ui.md "Measure markers"): the bar line and the bar number, two settings
 * (feedback-settings-playback-and-view-tabs-5d21 F005), both default on
 * since 2026-11-29 (owner: defaults match the band's own setup).
 * Before the split one toggle drove both; each falls back to it.
 */
const LEGACY_MEASURE_MARKERS_KEY = 'sync-tab-scroll:lyrics-measure-markers';
export const measureBarLine = persisted('sync-tab-scroll:lyrics-measure-bar-line', onOffCodec, {
  default: true,
  legacyKey: LEGACY_MEASURE_MARKERS_KEY,
});
export const measureBarNumber = persisted('sync-tab-scroll:lyrics-measure-bar-number', onOffCodec, {
  default: true,
  legacyKey: LEGACY_MEASURE_MARKERS_KEY,
});

/** Which parts of a measure marker are drawn. */
export interface MeasureMarkers {
  barLine: boolean;
  barNumber: boolean;
}

export const measureMarkers: Readable<MeasureMarkers> = derived([measureBarLine, measureBarNumber], ([barLine, barNumber]) => ({ barLine, barNumber }));

/** True when a marker draws anything at all. */
export function anyMeasureMarker(markers: MeasureMarkers): boolean {
  return markers.barLine || markers.barNumber;
}

// --- Audio (Settings › Audio) ---

/**
 * The metronome (ui.md Settings › Audio): each participant's own alphaTab
 * instance clicks locally. Two settings (feedback-settings-playback-and-
 * view-tabs-5d21 F007): the visual one (the Bar's beat widget pulsing) and
 * the audible one (alphaTab's `metronomeVolume`), both default off. Before
 * the split one toggle drove both; each falls back to it.
 */
const LEGACY_METRONOME_KEY = 'sync-tab-scroll:metronome';
export const visualMetronome = persisted('sync-tab-scroll:metronome-visual', onOffCodec, { default: false, legacyKey: LEGACY_METRONOME_KEY });
export const audibleMetronome = persisted('sync-tab-scroll:metronome-audible', onOffCodec, { default: false, legacyKey: LEGACY_METRONOME_KEY });

/**
 * Mute sound (ui.md Bar, user 2026-11-30: "make it easy to mute the audio
 * in the app"): one Bar button silencing everything this device plays, the
 * recording, the synth and the metronome, without touching any part's own
 * mute. Default off; kept across reloads like the other Audio settings.
 */
export const soundMuted = persisted('sync-tab-scroll:sound-muted', onOffCodec, { default: false });

/** What a track's default mute is worked out from: its part in the song. */
export type MutePart = Pick<CatalogPart, 'trackIndex' | 'unused'>;

/**
 * Whether a track starts muted when this device has no mute choice of its
 * own for it: a part the band doesn't play (`CatalogPart.unused`) does.
 * `meta.json` is hand-edited and passed through unchecked, so any truthy
 * value counts, the same test the part lists group by (unused-parts.ts).
 */
export function mutedByDefault(parts: readonly MutePart[], trackIndex: number): boolean {
  return parts.some((p) => p.trackIndex === trackIndex && !!p.unused);
}

/**
 * "Mute this part" (ui.md Settings › Audio): every participant plays the
 * full mix locally, so a mute only silences the track for the muter. Keyed
 * per (song, track): a mute of one song's "Bass" must not carry over to
 * another song's differently-indexed track. Only this device's own choice
 * is stored; with none, the track's default comes from `parts`
 * (mutedByDefault), worked out by each store this returns, so it doesn't
 * depend on which caller asked first.
 */
export function trackMute(songId: string, trackIndex: number, parts: readonly MutePart[]): Writable<boolean> {
  const stored = persisted<boolean | null>(`sync-tab-scroll:mute:${songId}:${trackIndex}`, nullableOnOffCodec, { default: null });
  const fallback = mutedByDefault(parts, trackIndex);
  const value = derived(stored, (muted) => muted ?? fallback);
  return {
    subscribe: value.subscribe,
    set: (muted) => stored.set(muted),
    update: (fn) => stored.set(fn(get(value))),
  };
}

/** Mute state of each of a song's parts, by track index. */
export function trackMutes(songId: string, parts: readonly MutePart[]): Readable<Record<number, boolean>> {
  return derived(
    parts.map((p) => trackMute(songId, p.trackIndex, parts)),
    (values) => Object.fromEntries(parts.map((p, n) => [p.trackIndex, values[n]])),
  );
}

// --- View (Settings › View) ---

/**
 * Bars per row of the paged view; `null` is Auto (alphaTab's own wrap).
 * While the host's "Everyone follows me" is on (`Session.hostBarsPerRow`,
 * feedback-settings-playback-and-view-tabs-5d21 F004) the host's choice
 * shadows it, without changing it (`effectiveBarsPerRow`).
 */
export const barsPerRow = persisted('sync-tab-scroll:bars-per-row', nullableNumberCodec, { default: null });

/** The bars per row this participant's tab uses: the host's while everyone follows the host, otherwise their own. `null` is Auto. */
export function effectiveBarsPerRow(hostBarsPerRow: HostBarsPerRow | null, own: number | null): number | null {
  return hostBarsPerRow ? hostBarsPerRow.barsPerRow : own;
}

/**
 * The horizontal view (feature horizontal-scroll-view): one long staff
 * scrolling past a fixed playhead, lyrics in a band above. Default off.
 * Flipping it rebuilds the engine in the other layout (App.svelte).
 */
export const horizontalView = persisted('sync-tab-scroll:horizontal-view', onOffCodec, { default: false });

// --- Song & part modal ---

/** Catalogue sections of the song list this device has collapsed (feedback song-catalog-picker-unwieldy-7c3e F002). Default none. */
export const collapsedCatalogues = persisted('sync-tab-scroll:collapsed-catalogues', stringSetCodec, { default: new Set<string>() });
