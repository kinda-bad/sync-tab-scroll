import type { Session } from '@sync-tab-scroll/shared';

/**
 * How many of the people in the session are ready, counting only those
 * connected (feedback-prod-walkthrough-2026-11-28-4c03 F004): someone who
 * closed their tab or lost signal still holds a seat they can reclaim, but
 * can't confirm ready, so counting them kept "All ready" from ever showing
 * until the host removed them. Shared by the status line, the Bar's
 * readiness fill (App.svelte) and the readiness toasts (session-toasts.ts).
 */
export function readyCount(session: Session): { ready: number; total: number } {
  const here = session.participants.filter((p) => p.connectionStatus === 'connected');
  return { ready: here.filter((p) => p.readiness === 'ready').length, total: here.length };
}

/**
 * The Lobby's one-line status, shown in the Bar beside the join code
 * (ui.md Lobby View, feedback-lobby-info-placement-8e47 F002). Replaces the
 * old "Lobby" heading and hint above the tab, which a top lyrics strip hid
 * (F001). Short on purpose: it shares a phone-width Bar row with the
 * controls, and truncates if it must.
 */
export function lobbyStatus(session: Session | undefined | null, selfId: string | null): string {
  if (!session) return 'Connecting…';
  const isHost = session.hostId === selfId;
  if (!session.selectedSong) return isHost ? 'Pick a song' : 'Waiting for a song';
  const self = session.participants.find((p) => p.id === selfId);
  if (self?.selectedPart == null) return 'Pick your part';
  const { ready, total } = readyCount(session);
  return ready === total ? 'All ready' : `${ready}/${total} ready`;
}
