import type { ClientMessage, HostBarsPerRow, ReadinessStatus, SelectedPart, Session } from '@sync-tab-scroll/shared';

// Runtime guard for inbound WebSocket messages (constitution IX;
// feedback-code-audit-2026-11-28-0502 F006). `dispatch` runs it once, so a
// frame that doesn't match its named `ClientMessage` shape gets an `error`
// reply and never reaches a handler.
//
// It checks shape only: field presence, JSON types and literal unions.
// Domain rules (a display name's characters, a start marker of at least 1,
// a join code's format) stay with the handler that owns them, which can
// now assume a well-formed message.
//
// Hand-written rather than a schema library (Principle V: nothing already
// in the dependencies fits, and 21 small guards don't justify adding one).
// The `GUARDS` map is keyed by every `ClientMessage['type']`, and the
// literal-union tables below are `Record<Union, true>`, so adding a message
// type or a union member without a guard fails to compile.

type MessageType = ClientMessage['type'];
type MessageOf<K extends MessageType> = Extract<ClientMessage, { type: K }>;
type Fields = Record<string, unknown>;
type Guard = (m: Fields) => boolean;

const READINESS: Record<ReadinessStatus, true> = { 'no-part': true, loading: true, loaded: true, ready: true };
const PLAYBACK_ACTIONS: Record<MessageOf<'playback-control'>['action'], true> = { start: true, pause: true, resume: true, stop: true, seek: true };
const PLAYBACK_SOURCES: Record<Session['playbackSource'], true> = { synth: true, recording: true };

const isString = (v: unknown): v is string => typeof v === 'string';
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A MIDI tick position: a finite, non-negative number. */
const isTick = (v: unknown): v is number => isNumber(v) && v >= 0;
const isNullableTick = (v: unknown): v is number | null => v === null || isTick(v);
const oneOf =
  <T extends string>(table: Record<T, true>) =>
  (v: unknown): v is T =>
    isString(v) && Object.hasOwn(table, v);

const isSelectedPart = (v: unknown): v is SelectedPart => v === null || v === 'lyrics' || (Number.isInteger(v) && (v as number) >= 0);
const isHostBarsPerRow = (v: unknown): v is HostBarsPerRow | null =>
  v === null || (typeof v === 'object' && !Array.isArray(v) && 'barsPerRow' in v && (v.barsPerRow === null || isNumber(v.barsPerRow)));

const GUARDS: { [K in MessageType]: Guard } = {
  'session-create': (m) => isString(m.displayName),
  'session-join': (m) => isString(m.code) && isString(m.displayName) && (m.participantId === undefined || isString(m.participantId)),
  'part-select': (m) => isSelectedPart(m.part),
  'readiness-update': (m) => oneOf(READINESS)(m.readiness),
  'ready-set': (m) => isBoolean(m.ready),
  'start-confirmation-answer': (m) => isBoolean(m.proceed),
  'host-remove-participant': (m) => isString(m.participantId),
  'playback-control': (m) => oneOf(PLAYBACK_ACTIONS)(m.action) && (m.tickPosition === undefined || isTick(m.tickPosition)),
  'lobby-cursor-set': (m) => isNullableTick(m.tickPosition),
  'spotlight-mode-set': (m) => isBoolean(m.enabled),
  'bars-per-row-set': (m) => isHostBarsPerRow(m.hostBarsPerRow),
  'early-stop-set': (m) => isNullableTick(m.tickPosition),
  'start-marker-set': (m) => m.bar === null || isNumber(m.bar),
  'count-in-set': (m) => isBoolean(m.enabled),
  'playback-source-set': (m) => oneOf(PLAYBACK_SOURCES)(m.source),
  'song-select': (m) => isString(m.songId),
  'catalogue-unlock': (m) => isString(m.key),
  'playback-tick-report': (m) => isTick(m.tickPosition),
  'host-delegate': (m) => isString(m.targetParticipantId),
  'request-host': () => true,
  'host-request-decline': () => true,
};

/** Returns `raw` as a `ClientMessage` when it matches its type's shape, else `null`. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const m = raw as Fields;
  if (!isString(m.type) || !Object.hasOwn(GUARDS, m.type)) return null;
  return GUARDS[m.type as MessageType](m) ? (raw as ClientMessage) : null;
}
