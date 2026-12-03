/** Inputs that act like buttons: a key on them is a click, not typing. */
const BUTTON_LIKE_INPUTS = ['button', 'submit', 'reset', 'image'];

/** Widgets that move with the arrow keys themselves (ARIA roles). */
const ARROW_WIDGETS = ['slider', 'listbox', 'menu', 'menubar', 'radiogroup', 'tablist'].map((role) => `[role="${role}"]`).join(', ');

/** The horizontal view's band, which scrolls the one-line staff (styles/horizontal-view.css). */
const HORIZONTAL_SCROLL_BAND = '.engine-containers.horizontal .tab-scroll';

/** The position strip (PlaybackStrip.svelte): a slider that follows the app's own arrow-key rules. */
const POSITION_STRIP = '.playback-strip';

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** What ownsKey reads off a target. Duck-typed, so it works on any element (and in tests without a DOM). */
interface KeyTarget {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

/**
 * Whether a key belongs to the focused element rather than to the app's
 * own shortcuts (Space, ui/space-toggle.ts; the arrows, ui/arrow-seek.ts).
 * Text entry (text and number fields, sliders and other non-button inputs,
 * textareas, selects, editable content) owns every key. The arrows are also
 * owned by widgets that move with them (sliders, lists, menus, radio groups,
 * tab lists) and by the horizontal view's scrolling band, except the
 * position strip, which uses the app's arrow rules (ui.md Arrow keys).
 */
export function ownsKey(target: EventTarget | null, key: string): boolean {
  if (!target || typeof target !== 'object') return false;
  const t = target as KeyTarget;
  const tag = t.tagName?.toUpperCase();
  if (t.isContentEditable) return true;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !BUTTON_LIKE_INPUTS.includes(t.type ?? 'text');
  if (!ARROWS.includes(key) || typeof t.closest !== 'function') return false;
  if (t.closest(POSITION_STRIP)) return false;
  return t.closest(ARROW_WIDGETS) != null || t.closest(HORIZONTAL_SCROLL_BAND) != null;
}
