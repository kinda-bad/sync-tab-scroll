import { describe, expect, it } from 'vitest';
import * as at from '@coderline/alphatab';
import { createTabSettings } from './tab-renderer';

describe('createTabSettings', () => {
  it('builds the shipped synth settings: SVG, no workers, page layout, the Sonivox sound font', () => {
    const settings = createTabSettings({ viewportWidth: 1280 });
    expect(settings.core.engine).toBe('svg');
    expect(settings.core.fontDirectory).toBe('/font/');
    expect(settings.core.useWorkers).toBe(false);
    expect(settings.display.layoutMode).toBe(at.LayoutMode.Page);
    expect(settings.player.enablePlayer).toBe(true);
    expect(settings.player.playerMode).not.toBe(at.PlayerMode.EnabledBackingTrack);
    expect(settings.player.soundFont).toBe('/soundfont/sonivox.sf2');
    expect(settings.notation.elements.get(at.NotationElement.ScoreTitle)).toBe(false);
  });

  it('plays a backing track and loads no sound font in recording mode', () => {
    const settings = createTabSettings({ viewportWidth: 1280, recording: true });
    expect(settings.player.playerMode).toBe(at.PlayerMode.EnabledBackingTrack);
    expect(settings.player.soundFont).toBeNull();
  });

  it('sets bars per row in the paged view only', () => {
    expect(createTabSettings({ viewportWidth: 1280, barsPerRow: 4 }).display.barsPerRow).toBe(4);
    expect(createTabSettings({ viewportWidth: 1280, barsPerRow: null }).display.barsPerRow).toBe(-1);
  });
});
