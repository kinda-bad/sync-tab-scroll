import { describe, expect, it } from 'vitest';
import { menuMustClose, songPartAutoOpens, songPartDismissalScope, songPartOpenPauses } from './overlay-rules';

describe('songPartAutoOpens', () => {
  it('opens in the Lobby while the song or this participant part is missing', () => {
    expect(songPartAutoOpens({ view: 'lobby', selectedSong: null, hasPart: false })).toBe(true);
    expect(songPartAutoOpens({ view: 'lobby', selectedSong: 'creep', hasPart: false })).toBe(true);
    expect(songPartAutoOpens({ view: 'lobby', selectedSong: 'creep', hasPart: true })).toBe(false);
  });

  it('never opens on its own outside the Lobby', () => {
    expect(songPartAutoOpens({ view: 'playback', selectedSong: 'creep', hasPart: false })).toBe(false);
    expect(songPartAutoOpens({ view: 'landing', selectedSong: null, hasPart: false })).toBe(false);
  });
});

describe('songPartOpenPauses', () => {
  it('pauses only when the host opens it during running playback', () => {
    expect(songPartOpenPauses({ isHost: true, view: 'playback', running: true })).toBe(true);
    expect(songPartOpenPauses({ isHost: false, view: 'playback', running: true })).toBe(false);
    expect(songPartOpenPauses({ isHost: true, view: 'playback', running: false })).toBe(false);
    expect(songPartOpenPauses({ isHost: true, view: 'lobby', running: false })).toBe(false);
  });
});

describe('menuMustClose', () => {
  it('closes the Menu on Landing (no Bar) and while a start-negotiation modal is open', () => {
    expect(menuMustClose({ showBar: false, startConfirmationOpen: false, hostStartPendingOpen: false })).toBe(true);
    expect(menuMustClose({ showBar: true, startConfirmationOpen: true, hostStartPendingOpen: false })).toBe(true);
    expect(menuMustClose({ showBar: true, startConfirmationOpen: false, hostStartPendingOpen: true })).toBe(true);
    expect(menuMustClose({ showBar: true, startConfirmationOpen: false, hostStartPendingOpen: false })).toBe(false);
  });
});

describe('songPartDismissalScope', () => {
  it('ties a dismissal to the current song in the current session', () => {
    const a = songPartDismissalScope({ sessionCode: 'ABCD', selectedSong: 'song-a' });
    expect(songPartDismissalScope({ sessionCode: 'ABCD', selectedSong: 'song-a' })).toBe(a);
    expect(songPartDismissalScope({ sessionCode: 'ABCD', selectedSong: 'song-b' })).not.toBe(a);
    expect(songPartDismissalScope({ sessionCode: 'ABCD', selectedSong: null })).not.toBe(a);
    expect(songPartDismissalScope({ sessionCode: 'WXYZ', selectedSong: 'song-a' })).not.toBe(a);
  });

  it('has no scope without a session', () => {
    expect(songPartDismissalScope({ sessionCode: null, selectedSong: null })).toBeNull();
  });
});
