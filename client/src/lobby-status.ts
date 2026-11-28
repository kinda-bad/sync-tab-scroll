import type { Session } from '@sync-tab-scroll/shared';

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
  const ready = session.participants.filter((p) => p.readiness === 'ready').length;
  const total = session.participants.length;
  return ready === total ? 'All ready' : `${ready}/${total} ready`;
}
