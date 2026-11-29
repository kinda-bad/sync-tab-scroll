/**
 * The Menu's sections (menu-consolidation, ui.md Menu): Settings' five
 * sections by what the user is trying to do (People, Playback, View,
 * Lyrics, Audio), then Help and About. One definition of each name, so the
 * Menu, the Settings panel and the Help/About panel can't drift apart
 * (Principle VI).
 */
export const SETTINGS_SECTIONS = ['people', 'playback', 'view', 'lyrics', 'audio'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type HelpAboutSection = 'help' | 'about';

export type MenuSection = SettingsSection | HelpAboutSection;

export const MENU_SECTIONS: readonly { id: MenuSection; label: string }[] = [
  { id: 'people', label: 'People' },
  { id: 'playback', label: 'Playback' },
  { id: 'view', label: 'View' },
  { id: 'lyrics', label: 'Lyrics' },
  { id: 'audio', label: 'Audio' },
  { id: 'help', label: 'Help' },
  { id: 'about', label: 'About' },
];

export function isSettingsSection(section: MenuSection): section is SettingsSection {
  return (SETTINGS_SECTIONS as readonly MenuSection[]).includes(section);
}

/** For a value read back from outside the type system (a history entry's state). */
export function isMenuSection(value: unknown): value is MenuSection {
  return MENU_SECTIONS.some((s) => s.id === value);
}
