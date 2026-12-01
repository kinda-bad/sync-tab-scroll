import { describe, expect, it } from 'vitest';
import { arrowSeekAction } from './arrow-seek';

const key = (k: string, over: Partial<{ shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; repeat: boolean; target: EventTarget | null }> = {}) => ({
  key: k,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  target: null,
  ...over,
});
const ready = { isHost: true, running: false, hasMap: true, modalOpen: false, phoneMenuOpen: false, picking: false };

/** A stand-in element (vitest has no DOM); see owns-key.test.ts. */
const input = { tagName: 'INPUT', type: 'number', isContentEditable: false, closest: () => null } as unknown as EventTarget;
const strip = { tagName: 'DIV', isContentEditable: false, closest: (s: string) => (s.includes('.playback-strip') || s.includes('slider') ? {} : null) } as unknown as EventTarget;

describe('arrowSeekAction', () => {
  it('does nothing during a pick from the tab', () => {
    expect(arrowSeekAction(key('ArrowRight'), { ...ready, picking: true })).toBeNull();
    expect(arrowSeekAction(key('ArrowLeft', { shiftKey: true }), { ...ready, picking: true })).toBeNull();
  });
  it('Left and Right step by bar, Shift across the whole song', () => {
    expect(arrowSeekAction(key('ArrowLeft'), ready)).toEqual({ direction: 'left', wholeSong: false });
    expect(arrowSeekAction(key('ArrowRight'), ready)).toEqual({ direction: 'right', wholeSong: false });
    expect(arrowSeekAction(key('ArrowRight', { shiftKey: true }), ready)).toEqual({ direction: 'right', wholeSong: true });
  });
  it('ignores other keys and Alt, Ctrl or Meta', () => {
    expect(arrowSeekAction(key('ArrowUp'), ready)).toBeNull();
    expect(arrowSeekAction(key(' '), ready)).toBeNull();
    for (const mod of ['altKey', 'ctrlKey', 'metaKey'] as const) expect(arrowSeekAction(key('ArrowLeft', { [mod]: true }), ready)).toBeNull();
  });
  it('lets a held key repeat', () => {
    expect(arrowSeekAction(key('ArrowRight', { repeat: true }), ready)).toEqual({ direction: 'right', wholeSong: false });
  });
  it('is for the host, while not running, with a loaded song', () => {
    expect(arrowSeekAction(key('ArrowLeft'), { ...ready, isHost: false })).toBeNull();
    expect(arrowSeekAction(key('ArrowLeft'), { ...ready, running: true })).toBeNull();
    expect(arrowSeekAction(key('ArrowLeft'), { ...ready, hasMap: false })).toBeNull();
  });
  it('leaves the arrows to a field that uses them', () => {
    expect(arrowSeekAction(key('ArrowLeft', { target: input }), ready)).toBeNull();
  });
  it('does nothing with a modal or the phone Menu page open, but seeks with the desktop Menu panel open', () => {
    expect(arrowSeekAction(key('ArrowLeft'), { ...ready, modalOpen: true })).toBeNull();
    expect(arrowSeekAction(key('ArrowLeft'), { ...ready, phoneMenuOpen: true })).toBeNull();
    // The desktop panel is a non-modal dialog: neither flag is set for it.
    expect(arrowSeekAction(key('ArrowLeft'), ready)).not.toBeNull();
  });
  it('works with the position strip focused', () => {
    expect(arrowSeekAction(key('ArrowRight', { target: strip }), ready)).toEqual({ direction: 'right', wholeSong: false });
  });
});
