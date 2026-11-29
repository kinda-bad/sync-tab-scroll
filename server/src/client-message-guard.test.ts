import { describe, expect, it } from 'vitest';
import type { ClientMessage } from '@sync-tab-scroll/shared';
import { parseClientMessage } from './client-message-guard.js';

// F006 / constitution IX: every inbound WS message is checked against its
// named ClientMessage shape once, before any handler sees it.

const VALID: ClientMessage[] = [
  { type: 'session-create', displayName: 'Ann' },
  { type: 'session-join', code: 'ABCD', displayName: 'Ann' },
  { type: 'session-join', code: 'ABCD', displayName: 'Ann', participantId: 'p-1' },
  { type: 'part-select', part: 2 },
  { type: 'part-select', part: 'lyrics' },
  { type: 'part-select', part: null },
  { type: 'readiness-update', readiness: 'loaded' },
  { type: 'ready-set', ready: true },
  { type: 'start-confirmation-answer', proceed: false },
  { type: 'host-remove-participant', participantId: 'p-2' },
  { type: 'playback-control', action: 'start' },
  { type: 'playback-control', action: 'seek', tickPosition: 960 },
  { type: 'lobby-cursor-set', tickPosition: 0 },
  { type: 'lobby-cursor-set', tickPosition: null },
  { type: 'spotlight-mode-set', enabled: true },
  { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: 4 } },
  { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: null } },
  { type: 'bars-per-row-set', hostBarsPerRow: null },
  { type: 'early-stop-set', tickPosition: 1920.5 },
  { type: 'early-stop-set', tickPosition: null },
  { type: 'start-marker-set', bar: 3 },
  { type: 'start-marker-set', bar: null },
  { type: 'count-in-set', enabled: false },
  { type: 'playback-source-set', source: 'recording' },
  { type: 'song-select', songId: 'creep' },
  { type: 'catalogue-unlock', key: 'k' },
  { type: 'playback-tick-report', tickPosition: 12 },
  { type: 'host-delegate', targetParticipantId: 'p-3' },
  { type: 'request-host' },
  { type: 'host-request-decline' },
];

const INVALID: unknown[] = [
  null,
  42,
  'session-create',
  [],
  {},
  { type: 'no-such-type' },
  { type: 7 },
  { type: 'session-create' },
  { type: 'session-create', displayName: 5 },
  { type: 'session-join', code: 'ABCD' },
  { type: 'session-join', code: 'ABCD', displayName: 'Ann', participantId: 9 },
  { type: 'part-select' },
  { type: 'part-select', part: 'drums' },
  { type: 'part-select', part: -1 },
  { type: 'part-select', part: 1.5 },
  { type: 'readiness-update', readiness: 'bored' },
  { type: 'ready-set', ready: 'yes' },
  { type: 'start-confirmation-answer' },
  { type: 'host-remove-participant', participantId: null },
  { type: 'playback-control', action: 'rewind' },
  { type: 'playback-control', action: 'seek', tickPosition: '10' },
  { type: 'playback-control', action: 'seek', tickPosition: -5 },
  { type: 'lobby-cursor-set' },
  { type: 'lobby-cursor-set', tickPosition: { x: 1 } },
  { type: 'spotlight-mode-set', enabled: 1 },
  { type: 'bars-per-row-set', hostBarsPerRow: 4 },
  { type: 'bars-per-row-set', hostBarsPerRow: {} },
  { type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: '4' } },
  { type: 'early-stop-set', tickPosition: -1 },
  { type: 'start-marker-set', bar: '3' },
  { type: 'start-marker-set' },
  { type: 'count-in-set', enabled: null },
  { type: 'playback-source-set', source: 'radio' },
  { type: 'song-select', songId: 1 },
  { type: 'catalogue-unlock', key: ['k'] },
  { type: 'playback-tick-report', tickPosition: null },
  { type: 'host-delegate' },
];

describe('parseClientMessage', () => {
  it.each(VALID.map((m) => [JSON.stringify(m), m] as const))('accepts %s', (_label, message) => {
    expect(parseClientMessage(message)).toEqual(message);
  });

  it.each(INVALID.map((m) => [JSON.stringify(m), m] as const))('rejects %s', (_label, message) => {
    expect(parseClientMessage(message)).toBeNull();
  });

  it('does not treat inherited object keys as message types', () => {
    expect(parseClientMessage({ type: 'toString' })).toBeNull();
    expect(parseClientMessage({ type: '__proto__' })).toBeNull();
  });
});
