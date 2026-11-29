<script lang="ts">
  // Settings › View (ui.md Settings): how the tab looks. Self-contained:
  // reads the session from clientStore and sends its own WS messages, so
  // any shell can place it.
  import './settings-panel.css';
  import { clientStore, isHost } from '../../session/store';
  import Button from '../Button.svelte';
  import HorizontalViewSetting from '../HorizontalViewSetting.svelte';
  import SettingSection from './SettingSection.svelte';
  import ToggleButton from './ToggleButton.svelte';
  import { themePreference, type Theme } from '../../preferences/theme';
  import { barsPerRow } from '../../preferences/preferences';

  const session = $derived($clientStore.session);
  const wsClient = $derived($clientStore.wsClient);

  const THEME_FAMILIES = ['riot', 'cyberpunk', 'mono'] as const;
  type ThemeFamily = (typeof THEME_FAMILIES)[number];
  const THEME_FAMILY_LABELS: Record<ThemeFamily, string> = { riot: 'Riot', cyberpunk: 'Cyberpunk', mono: 'Mono' };

  // Two orthogonal controls (ui.md Preferences, brand.md Themes) combine
  // into the one flat `Theme`/`data-theme` value, the theme preference
  // (theme.ts) — derived from it, never a second source of truth
  // (constitution Principle I). The document and the live tab follow it.
  const themeFamily: ThemeFamily = $derived($themePreference.startsWith('cyberpunk') ? 'cyberpunk' : $themePreference.startsWith('mono') ? 'mono' : 'riot');
  const themeMode: 'dark' | 'light' = $derived($themePreference.endsWith('dark') ? 'dark' : 'light');

  function setTheme(family: ThemeFamily, mode: 'dark' | 'light'): void {
    themePreference.set(family === 'riot' ? mode : (`${family}-${mode}` as Theme));
  }

  // A dropdown listing every theme (feedback-settings-playback-and-view-
  // tabs-5d21 F003): you see the choices and go straight to one, where the
  // old cycling button made you click through them.
  function onThemeFamilyChange(event: Event) {
    setTheme((event.currentTarget as HTMLSelectElement).value as ThemeFamily, themeMode);
  }

  function toggleThemeMode() {
    setTheme(themeFamily, themeMode === 'dark' ? 'light' : 'dark');
  }

  // Bars per row (feedback-settings-playback-and-view-tabs-5d21 F004): one
  // set of buttons for your own layout, plus the host's "Everyone follows
  // me" toggle. While it's on (Session.hostBarsPerRow is the host's value),
  // a non-host's buttons are disabled and show the host's choice; their own
  // stored choice is left alone and comes back when the toggle goes off. The
  // host's own changes are re-sent so everyone follows live.
  const BARS_PER_ROW_OPTIONS = [3, 4, 5, 6];
  const following = $derived(session?.hostBarsPerRow ?? null);
  const followingHost = $derived(!$isHost && following !== null);
  const shownBarsPerRow = $derived(followingHost ? following!.barsPerRow : $barsPerRow);

  function setBarsPerRow(n: number | null) {
    barsPerRow.set(n);
    if ($isHost && following !== null) wsClient?.send({ type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: n } });
  }

  function toggleEveryoneFollows() {
    wsClient?.send({ type: 'bars-per-row-set', hostBarsPerRow: following === null ? { barsPerRow: $barsPerRow } : null });
  }

  const barsLabel = (n: number | null) => (n === null ? 'Auto' : `${n} bars per row`);
</script>

<div class="settings-panel">
  <SettingSection label="Theme" labelFor="settings-theme">
    <div class="control-row">
      <select id="settings-theme" class="select" value={themeFamily} onchange={onThemeFamilyChange}>
        {#each THEME_FAMILIES as family (family)}
          <option value={family}>{THEME_FAMILY_LABELS[family]}</option>
        {/each}
      </select>
      <Button variant="ghost" label={themeMode === 'dark' ? 'Light mode' : 'Dark mode'} onclick={toggleThemeMode} />
    </div>
  </SettingSection>

  <SettingSection label="Bars per row">
    <div class="control-row" role="group" aria-label="Bars per row">
      <Button variant={shownBarsPerRow === null ? 'riot' : 'ghost'} label="Auto" disabled={followingHost} onclick={() => setBarsPerRow(null)} />
      {#each BARS_PER_ROW_OPTIONS as n (n)}
        <Button variant={shownBarsPerRow === n ? 'riot' : 'ghost'} label={String(n)} disabled={followingHost} onclick={() => setBarsPerRow(n)} />
      {/each}
    </div>
    {#if followingHost}
      <p class="hint">You're following the host's layout: {barsLabel(following?.barsPerRow ?? null)}. Your own choice comes back when the host turns this off.</p>
    {:else if $isHost && following !== null}
      <p class="hint">Everyone follows your bars per row, including each change you make.</p>
    {:else}
      <p class="hint">Only your tab layout changes.</p>
    {/if}
    {#if session && $isHost}
      <SettingSection label="Everyone follows me" hostOnly sub>
        <div class="control-row">
          <ToggleButton label="Everyone follows me" on={following !== null} onclick={toggleEveryoneFollows} />
        </div>
        <p class="hint">On: everyone else's tab uses your bars per row. Off: each person's own choice comes back.</p>
      </SettingSection>
    {/if}
  </SettingSection>

  <!-- More personal view settings (e.g. Horizontal view) go below this line. -->
  <HorizontalViewSetting />
</div>

