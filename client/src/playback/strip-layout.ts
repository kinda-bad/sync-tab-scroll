/** The position strip's label chips (ui.md Position strip). */
export type StripChipKind = 'current' | 'preview' | 'length' | 'start' | 'stop';

/** A chip to place: where it is anchored on the strip (px from the left) and how wide it is. */
export interface StripChipInput {
  kind: StripChipKind;
  anchor: number;
  width: number;
}

/** Where a chip goes (px from the strip's left) and whether it shows. */
export interface StripChipPlacement {
  left: number;
  visible: boolean;
}

/** Gap between a marker's tick and its chip, in px. */
const MARKER_GAP = 3;

/**
 * Places the strip's chips and settles collisions (ui.md Position strip):
 *
 * - the current time and the hover preview are centered on their anchors,
 *   clamped inside the strip, and always show;
 * - the length sits at the right edge;
 * - a marker's chip sits just right of its tick, or just left of it when
 *   there's no room (at the right edge, or over the length);
 * - the current time and the preview hide any chip they overlap; of two
 *   overlapping marker chips only the early stop's shows; a marker chip
 *   that still covers the length hides the length.
 *
 * Pure, so the rules are unit-tested without a browser.
 */
export function stripLabelLayout(width: number, chips: readonly StripChipInput[]): Partial<Record<StripChipKind, StripChipPlacement>> {
  const clampLeft = (left: number, w: number) => Math.max(0, Math.min(width - w, left));
  const byKind = new Map(chips.map((c) => [c.kind, c]));
  const out: Partial<Record<StripChipKind, StripChipPlacement & { width: number }>> = {};

  for (const kind of ['current', 'preview'] as const) {
    const c = byKind.get(kind);
    if (c) out[kind] = { left: clampLeft(c.anchor - c.width / 2, c.width), visible: true, width: c.width };
  }
  const length = byKind.get('length');
  if (length) out.length = { left: clampLeft(width - length.width, length.width), visible: true, width: length.width };

  for (const kind of ['start', 'stop'] as const) {
    const c = byKind.get(kind);
    if (!c) continue;
    const rightSide = { left: c.anchor + MARKER_GAP, width: c.width, visible: true };
    const fitsRight = rightSide.left + c.width <= width && !(out.length && overlaps(rightSide, out.length));
    const left = fitsRight ? rightSide.left : c.anchor - MARKER_GAP - c.width;
    out[kind] = { left: clampLeft(left, c.width), visible: true, width: c.width };
  }

  // Collisions, in order of priority.
  for (const winner of ['current', 'preview'] as const) {
    const w = out[winner];
    if (!w) continue;
    for (const loser of ['length', 'start', 'stop'] as const) {
      const l = out[loser];
      if (l?.visible && overlaps(w, l)) l.visible = false;
    }
  }
  if (out.start?.visible && out.stop?.visible && overlaps(out.start, out.stop)) out.start.visible = false;
  for (const marker of ['start', 'stop'] as const) {
    const m = out[marker];
    if (m?.visible && out.length?.visible && overlaps(m, out.length)) out.length.visible = false;
  }

  const result: Partial<Record<StripChipKind, StripChipPlacement>> = {};
  for (const [kind, p] of Object.entries(out) as [StripChipKind, StripChipPlacement & { width: number }][]) result[kind] = { left: p.left, visible: p.visible };
  return result;
}

function overlaps(a: { left: number; width: number }, b: { left: number; width: number }): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width;
}
