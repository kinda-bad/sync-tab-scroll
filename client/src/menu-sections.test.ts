import { describe, expect, it } from 'vitest';
import { MENU_SECTIONS, SETTINGS_SECTIONS, isMenuSection, isSettingsSection } from './menu-sections';

describe('menu sections', () => {
  it('lists the five Settings sections first, then Help and About', () => {
    expect(MENU_SECTIONS.map((s) => s.id)).toEqual([...SETTINGS_SECTIONS, 'help', 'about']);
  });

  it('tells a Settings section from Help and About', () => {
    for (const id of SETTINGS_SECTIONS) expect(isSettingsSection(id)).toBe(true);
    expect(isSettingsSection('help')).toBe(false);
    expect(isSettingsSection('about')).toBe(false);
  });

  it('recognizes a section name read back from history state', () => {
    expect(isMenuSection('lyrics')).toBe(true);
    expect(isMenuSection('list')).toBe(false);
    expect(isMenuSection(undefined)).toBe(false);
  });
});
