import { readable } from 'svelte/store';

/**
 * Below this width the Menu is a full page with a section list; at and
 * above it, a side panel with a section sidebar (menu-consolidation).
 * 640px is the narrowest width where a ~36rem panel still leaves some tab
 * beside it (guess, 2026-11-28). A store, not only CSS, because focus
 * trapping and history depth differ between the two layouts.
 */
export const PHONE_LAYOUT_MAX_WIDTH = 639.98;

export const phoneLayout = readable(false, (set) => {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  const query = window.matchMedia(`(max-width: ${PHONE_LAYOUT_MAX_WIDTH}px)`);
  set(query.matches);
  const onChange = (e: MediaQueryListEvent) => set(e.matches);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
});
