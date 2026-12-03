import { describe, expect, it } from 'vitest';
import { ownsKey } from './owns-key';

/** A stand-in element: vitest runs without a DOM, and ownsKey reads only these. */
function el(tagName: string, opts: { type?: string; role?: string; editable?: boolean; inside?: string[] } = {}) {
  return {
    tagName,
    type: opts.type,
    isContentEditable: opts.editable ?? false,
    getAttribute: (name: string) => (name === 'role' ? (opts.role ?? null) : null),
    // Matches when any selector in the list names something in `inside` (ancestors, the element included).
    closest: (selector: string) => (selector.split(',').some((s) => (opts.inside ?? []).includes(s.trim())) ? {} : null),
  } as unknown as EventTarget;
}

describe('ownsKey', () => {
  it('text entry owns every key, Space and the arrows alike', () => {
    for (const key of [' ', 'ArrowLeft', 'ArrowRight']) {
      expect(ownsKey(el('INPUT', { type: 'text' }), key)).toBe(true);
      expect(ownsKey(el('INPUT', { type: 'number' }), key)).toBe(true);
      expect(ownsKey(el('INPUT', { type: 'range' }), key)).toBe(true);
      expect(ownsKey(el('TEXTAREA'), key)).toBe(true);
      expect(ownsKey(el('SELECT'), key)).toBe(true);
      expect(ownsKey(el('DIV', { editable: true }), key)).toBe(true);
    }
  });

  it('a button-like input or a plain element owns nothing', () => {
    for (const key of [' ', 'ArrowLeft']) {
      expect(ownsKey(el('INPUT', { type: 'button' }), key)).toBe(false);
      expect(ownsKey(el('BUTTON'), key)).toBe(false);
      expect(ownsKey(el('BODY'), key)).toBe(false);
      expect(ownsKey(null, key)).toBe(false);
    }
  });

  it('widgets that use the arrows own them, but not Space', () => {
    for (const role of ['slider', 'listbox', 'menu', 'menubar', 'radiogroup', 'tablist']) {
      const inWidget = el('LI', { inside: [`[role="${role}"]`] });
      expect(ownsKey(inWidget, 'ArrowRight'), role).toBe(true);
      expect(ownsKey(inWidget, ' '), role).toBe(false);
    }
  });

  it('the horizontal view’s scroll band owns the arrows', () => {
    const band = el('DIV', { inside: ['.engine-containers.horizontal .tab-scroll'] });
    expect(ownsKey(band, 'ArrowLeft')).toBe(true);
    expect(ownsKey(band, ' ')).toBe(false);
  });

  it('the position strip’s own slider does not: the arrow-key seek rules apply on it', () => {
    const strip = el('DIV', { role: 'slider', inside: ['[role="slider"]', '.playback-strip'] });
    expect(ownsKey(strip, 'ArrowLeft')).toBe(false);
  });
});
