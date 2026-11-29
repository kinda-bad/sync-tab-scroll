// Package entry point (Phase 2 in-app authoring; infrastructure.md Upload trust
// surface — "reusing the existing extraction pipeline code, not a second
// implementation"). The server's upload route imports the extraction/publish
// functions through here rather than reaching into individual pipeline
// source files directly.
export { extractLyrics, type SongIdentity } from './extract-lyrics.js';
export { publishSong, mergeMeta, keepLineBreaks, slugify } from './catalog.js';
export type { CatalogMeta, CatalogPartMeta, MergedCatalogMeta } from './catalog.js';
export { createCatalogue, parseCatalogueRecord, rotateCatalogueKey } from './create-catalogue.js';
export type { CatalogueRecord, CatalogueVisibility } from './create-catalogue.js';
export { recordConsent } from './record-consent.js';
export { resolveUnder } from './safe-path.js';

// Building blocks the operator tools (tools/catalog-patches/rebuild-lrc.ts)
// call in the same order extract-lyrics does, through the package entry
// rather than by relative path into src/.
export { loadScore, findLyricsSource, extractSyllables, extractSyllablesFromRawLine, buildTickToMs, buildPlaybackOrder } from './gp-parser.js';
export { readRawLyricsLineAuto } from './extract-lyrics.js';
export { buildLrc } from './lrc-writer.js';
