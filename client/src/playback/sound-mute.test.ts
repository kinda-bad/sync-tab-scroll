import { describe, expect, it } from 'vitest';
import type { AlphaTabApi } from '@coderline/alphatab';
import { applySoundMuted } from './sound-mute';

describe('applySoundMuted', () => {
  it('zeroes and restores the master volume', () => {
    const api = { masterVolume: 1, player: null } as unknown as AlphaTabApi;
    applySoundMuted(api, true);
    expect(api.masterVolume).toBe(0);
    applySoundMuted(api, false);
    expect(api.masterVolume).toBe(1);
  });

  it("also mutes the recording's audio element, which iOS won't turn down by volume", () => {
    const audioElement = { muted: false };
    const api = { masterVolume: 1, player: { output: { audioElement } } } as unknown as AlphaTabApi;
    applySoundMuted(api, true);
    expect(audioElement.muted).toBe(true);
    applySoundMuted(api, false);
    expect(audioElement.muted).toBe(false);
  });

  it('works on a synth output, which has no audio element', () => {
    const api = { masterVolume: 1, player: { output: {} } } as unknown as AlphaTabApi;
    expect(() => applySoundMuted(api, true)).not.toThrow();
    expect(api.masterVolume).toBe(0);
  });
});
