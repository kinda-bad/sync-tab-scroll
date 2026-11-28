import type { CatalogSong, Participant, Session } from '@sync-tab-scroll/shared';
import type { ViewState } from './store';
import { barAtTick, type BarTickMap } from './bar-tick';
import type { ToastOptions } from './toast-store';

/**
 * Toasts for what other people change (menu-consolidation, user
 * 2026-11-28: "I think toasts when lobby status or settings change would be
 * nice in addition"): readiness, joins and leaves, the host's song pick, and
 * the host's shared settings. Your own changes never toast back to you; you
 * can see the result. Built by diffing consecutive session-state snapshots
 * (the store is the only source, Principle I), so there's no new wire
 * message.
 */

export interface ToastContext {
  selfId: string | null;
  catalog: CatalogSong[];
  /** The loaded song's bars, to name bars instead of ticks; null before a song loads here. */
  bars: BarTickMap | null;
  view: ViewState;
}

export type ToastPush = (message: string, options?: ToastOptions) => void;

/** A burst of readies within this window becomes one "3 of 4 ready" toast. */
export const READINESS_BURST_MS = 2000;
/** Short-lived: these are news, not errors. */
export const SESSION_TOAST_MS = 3000;

function listNames(names: string[]): string {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} people`;
}

function rosterMessage(prev: Session, next: Session, selfId: string | null): string | null {
  const before = new Set(prev.participants.map((p) => p.id));
  const after = new Set(next.participants.map((p) => p.id));
  const joined = next.participants.filter((p) => !before.has(p.id) && p.id !== selfId).map((p) => p.displayName);
  const left = prev.participants.filter((p) => !after.has(p.id) && p.id !== selfId).map((p) => p.displayName);
  const parts: string[] = [];
  if (joined.length > 0) parts.push(`${listNames(joined)} joined`);
  if (left.length > 0) parts.push(`${listNames(left)} left`);
  return parts.length > 0 ? parts.join(', ') : null;
}

function readinessChanges(prev: Session, next: Session, selfId: string | null): Participant[] {
  const before = new Map(prev.participants.map((p) => [p.id, p]));
  return next.participants.filter((p) => {
    const old = before.get(p.id);
    return p.id !== selfId && old !== undefined && (old.readiness === 'ready') !== (p.readiness === 'ready');
  });
}

function barOf(bars: BarTickMap | null, tick: number): number | null {
  return bars ? barAtTick(bars, tick) : null;
}

/** One message per shared setting the host changed, keyed by setting. */
function settingMessages(prev: Session, next: Session, bars: BarTickMap | null): { key: string; message: string }[] {
  const out: { key: string; message: string }[] = [];
  if (prev.startMarkerBar !== next.startMarkerBar) {
    out.push({
      key: 'setting:start-marker',
      message: next.startMarkerBar === null ? 'Host cleared the start marker' : `Host set the start marker to bar ${next.startMarkerBar}`,
    });
  }
  if (prev.earlyStopTick !== next.earlyStopTick) {
    // The early stop tick is the END of its bar, so name the bar before it.
    const bar = next.earlyStopTick === null ? null : barOf(bars, next.earlyStopTick - 1);
    out.push({
      key: 'setting:early-stop',
      message: next.earlyStopTick === null ? 'Host cleared the early stop' : bar !== null ? `Host set the early stop to bar ${bar}` : 'Host set an early stop point',
    });
  }
  if (prev.lobbyCursorTick !== next.lobbyCursorTick) {
    const bar = next.lobbyCursorTick === null ? null : barOf(bars, next.lobbyCursorTick);
    out.push({
      key: 'setting:lobby-cursor',
      message: next.lobbyCursorTick === null ? 'Host cleared the lobby cursor' : bar !== null ? `Host moved the lobby cursor to bar ${bar}` : 'Host moved the lobby cursor',
    });
  }
  if (prev.spotlightMode !== next.spotlightMode) {
    out.push({ key: 'setting:spotlight', message: `Host turned Spotlight ${next.spotlightMode ? 'on' : 'off'}` });
  }
  // "Everyone follows me" (settings tidy-up F004): null is off; on, it
  // carries the host's own choice, where a null barsPerRow is Auto.
  const before = prev.hostBarsPerRow;
  const after = next.hostBarsPerRow;
  if (before?.barsPerRow !== after?.barsPerRow || (before === null) !== (after === null)) {
    const rows = (n: number | null) => (n === null ? 'Auto' : String(n));
    out.push({
      key: 'setting:bars-per-row',
      message:
        after === null
          ? 'Host gave everyone their own bars per row back'
          : before === null
            ? `Everyone now follows the host's bars per row (${rows(after.barsPerRow)})`
            : after.barsPerRow === null
              ? "Host set everyone's bars per row to Auto"
              : `Host set everyone to ${after.barsPerRow} bars per row`,
    });
  }
  if (prev.countInEnabled !== next.countInEnabled) {
    out.push({ key: 'setting:count-in', message: `Host turned the count-in ${next.countInEnabled ? 'on' : 'off'}` });
  }
  if (prev.playbackSource !== next.playbackSource) {
    out.push({ key: 'setting:audio-source', message: `Host switched to the ${next.playbackSource === 'recording' ? 'recording' : 'synth'}` });
  }
  return out;
}

/**
 * Feeds consecutive session snapshots in; pushes toasts out. Holds only
 * the previous snapshot and the readiness burst window — derived
 * bookkeeping, not app state.
 */
export function createSessionToaster(push: ToastPush, now: () => number = () => Date.now()) {
  let prev: Session | undefined;
  let readinessBurstUntil = -Infinity;

  function toast(key: string, message: string) {
    push(message, { key, durationMs: SESSION_TOAST_MS });
  }

  function update(next: Session | undefined, ctx: ToastContext): void {
    const before = prev;
    // The store also ticks for playback progress; only a new session
    // snapshot can change anything here.
    if (next === before) return;
    prev = next;
    // First snapshot after a join or reconnect, or a different session:
    // nothing changed from this participant's point of view.
    if (!before || !next || before.code !== next.code) return;
    // Removed from the session: ws-client.ts has its own toast for that.
    if (!next.participants.some((p) => p.id === ctx.selfId)) return;

    const roster = rosterMessage(before, next, ctx.selfId);
    if (roster) toast('roster', roster);

    const isHost = next.hostId === ctx.selfId;
    const songChanged = before.selectedSong !== next.selectedSong;
    const playbackChanged = before.playbackState.status !== next.playbackState.status;

    if (songChanged) {
      // A song pick clears every part, and may set the start marker from
      // the song's default: those follow from the pick, so they get no
      // toasts of their own.
      if (!isHost && next.selectedSong) {
        const name = ctx.catalog.find((s) => s.id === next.selectedSong)?.name;
        toast('song', name ? `Host picked ${name}` : 'Host picked a new song');
      }
      return;
    }
    // Starting playback resets the lobby cursor and Spotlight; stopping
    // returns everyone to the Lobby. Not settings changes.
    if (playbackChanged) return;

    if (ctx.view === 'lobby') {
      const changed = readinessChanges(before, next, ctx.selfId);
      if (changed.length > 0) {
        const ready = next.participants.filter((p) => p.readiness === 'ready').length;
        const total = next.participants.length;
        const t = now();
        let message: string;
        if (ready === total) message = "Everyone's ready";
        else if (changed.length > 1 || t < readinessBurstUntil) message = `${ready} of ${total} ready`;
        else message = changed[0].readiness === 'ready' ? `${changed[0].displayName} is ready` : `${changed[0].displayName} is no longer ready`;
        readinessBurstUntil = t + READINESS_BURST_MS;
        toast('readiness', message);
      }
    }

    // A host change turns "Everyone follows me" off on its own: not news
    // from the host.
    if (!isHost && before.hostId === next.hostId) {
      for (const { key, message } of settingMessages(before, next, ctx.bars)) toast(key, message);
    }
  }

  return { update };
}
