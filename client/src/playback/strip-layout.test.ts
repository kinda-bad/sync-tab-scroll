import { describe, expect, it } from 'vitest';
import { stripLabelLayout } from './strip-layout';

const W = 40; // a "0:00" chip

describe('stripLabelLayout', () => {
  it('centers the current time on the fill’s edge and clamps it inside the strip', () => {
    expect(stripLabelLayout(360, [{ kind: 'current', anchor: 180, width: W }]).current).toEqual({ left: 160, visible: true });
    expect(stripLabelLayout(360, [{ kind: 'current', anchor: 5, width: W }]).current).toEqual({ left: 0, visible: true });
    expect(stripLabelLayout(360, [{ kind: 'current', anchor: 355, width: W }]).current).toEqual({ left: 320, visible: true });
  });

  it('puts the length at the right edge', () => {
    expect(stripLabelLayout(1280, [{ kind: 'length', anchor: 1280, width: W }]).length).toEqual({ left: 1240, visible: true });
  });

  it('hides the length while the current time overlaps it, at 360px and at desktop width', () => {
    for (const width of [360, 1280]) {
      const near = stripLabelLayout(width, [
        { kind: 'current', anchor: width - 30, width: W },
        { kind: 'length', anchor: width, width: W },
      ]);
      expect(near.current?.visible).toBe(true);
      expect(near.length?.visible).toBe(false);
      const far = stripLabelLayout(width, [
        { kind: 'current', anchor: width / 4, width: W },
        { kind: 'length', anchor: width, width: W },
      ]);
      expect(far.length?.visible).toBe(true);
    }
  });

  it('puts a marker chip beside its tick, flipping left near the right edge', () => {
    const right = stripLabelLayout(360, [{ kind: 'start', anchor: 100, width: W }]);
    expect(right.start).toEqual({ left: 103, visible: true });
    const flipped = stripLabelLayout(360, [{ kind: 'stop', anchor: 340, width: W }]);
    expect(flipped.stop).toEqual({ left: 297, visible: true });
  });

  it('hides a marker chip the current time or the hover preview overlaps', () => {
    const underCurrent = stripLabelLayout(360, [
      { kind: 'current', anchor: 110, width: W },
      { kind: 'start', anchor: 100, width: W },
    ]);
    expect(underCurrent.start?.visible).toBe(false);
    const underPreview = stripLabelLayout(360, [
      { kind: 'current', anchor: 0, width: W },
      { kind: 'preview', anchor: 200, width: 140 },
      { kind: 'stop', anchor: 210, width: W },
    ]);
    expect(underPreview.stop?.visible).toBe(false);
    expect(underPreview.preview?.visible).toBe(true);
  });

  it('shows only the early stop’s chip when two marker chips overlap', () => {
    const both = stripLabelLayout(1280, [
      { kind: 'start', anchor: 600, width: W },
      { kind: 'stop', anchor: 620, width: W },
    ]);
    expect(both.start?.visible).toBe(false);
    expect(both.stop?.visible).toBe(true);
  });

  it('a marker chip that would cover the length hides the length instead', () => {
    const l = stripLabelLayout(360, [
      { kind: 'length', anchor: 360, width: W },
      { kind: 'stop', anchor: 330, width: W },
    ]);
    expect(l.stop?.visible).toBe(true);
    expect(l.length?.visible).toBe(false);
  });

  it('leaves out chips it wasn’t given', () => {
    expect(stripLabelLayout(360, [{ kind: 'current', anchor: 0, width: W }]).length).toBeUndefined();
  });
});
