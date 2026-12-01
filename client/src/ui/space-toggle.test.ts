import { describe, expect, it } from 'vitest';
import { spaceAction } from './space-toggle';

const space = { code: 'Space', key: ' ', repeat: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, target: null };
const playing = { isHost: true, view: 'playback' as const, running: true, songSelected: true, dialogOpen: false };

describe('spaceAction', () => {
  it('pauses and resumes for the host in Playback', () => {
    expect(spaceAction(space, playing)).toBe('pause');
    expect(spaceAction(space, { ...playing, running: false })).toBe('resume');
  });
  it('starts from the Lobby once a song is selected', () => {
    expect(spaceAction(space, { ...playing, view: 'lobby', running: false })).toBe('start');
    expect(spaceAction(space, { ...playing, view: 'lobby', running: false, songSelected: false })).toBe(null);
  });
  it('ignores other keys, repeats and modifiers', () => {
    expect(spaceAction({ ...space, code: 'Enter', key: 'Enter' }, playing)).toBe(null);
    expect(spaceAction({ ...space, repeat: true }, playing)).toBe(null);
    for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) {
      expect(spaceAction({ ...space, [mod]: true }, playing)).toBe(null);
    }
  });
  it('is for the host, with no dialog open, in the Lobby or Playback', () => {
    expect(spaceAction(space, { ...playing, isHost: false })).toBe(null);
    expect(spaceAction(space, { ...playing, dialogOpen: true })).toBe(null);
    expect(spaceAction(space, { ...playing, view: 'landing' })).toBe(null);
  });
});
