import { enumCodec, persisted } from './persisted';

/** Every `data-theme` value (brand.md, Themes): riot keeps the bare `dark`/`light`. */
export const THEMES = ['dark', 'light', 'cyberpunk-dark', 'cyberpunk-light', 'mono-dark', 'mono-light'] as const;
export type Theme = (typeof THEMES)[number];

/**
 * The personal theme preference (ui.md Settings › View), one of the
 * persisted preferences (persisted.ts). Default dark. The document palette
 * follows it (`startDocumentTheme`), and so does the live engine's tab
 * notation (playback-engine.ts subscribes), per brand.md's "toggling theme
 * anywhere in the app switches both at once."
 */
export const themePreference = persisted('sync-tab-scroll:theme', enumCodec(THEMES), { default: 'dark' });

/** Sets the document-level CSS palette (styles/tokens.css reads `[data-theme='...']`). */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

/** Keeps the document palette on the theme preference; returns the disposer. main.ts runs it for the page's lifetime. */
export function startDocumentTheme(): () => void {
  return themePreference.subscribe(applyTheme);
}
