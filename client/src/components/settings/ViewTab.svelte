<script lang="ts">
  // Settings › View (ui.md Settings): how the tab looks. Self-contained:
  // reads the session from clientStore and sends its own WS messages, so
  // any shell can place it.
  import './settings-panel.css';
  import { clientStore } from '../../store';
  import Button from '../Button.svelte';
  import HorizontalViewSetting from '../HorizontalViewSetting.svelte';
  import { applyTheme, loadStoredTheme, persistTheme, type StoredTheme } from '../../theme';
  import { loadStoredBarsPerRow, persistBarsPerRow } from '../../bars-per-row-preference';

  $: session = $clientStore.session;
  $: wsClient = $clientStore.wsClient;
  $: isHost = session?.hostId === $clientStore.selfParticipantId;

  let theme: StoredTheme = loadStoredTheme() ?? 'dark';
  const THEME_FAMILIES = ['riot', 'cyberpunk', 'mono'] as const;
  type ThemeFamily = (typeof THEME_FAMILIES)[number];
  const THEME_FAMILY_LABELS: Record<ThemeFamily, string> = { riot: 'Riot', cyberpunk: 'Cyberpunk', mono: 'Mono' };

  // Two orthogonal controls (ui.md Preferences, brand.md Themes) combine
  // into the one flat `StoredTheme`/`data-theme` value `theme.ts` actually
  // persists and `applyTheme()` consumes — derived from it on mount/every
  // change, never a second source of truth (constitution Principle I).
  $: themeFamily = (theme.startsWith('cyberpunk') ? 'cyberpunk' : theme.startsWith('mono') ? 'mono' : 'riot') as ThemeFamily;
  $: themeMode = (theme.endsWith('dark') ? 'dark' : 'light') as 'dark' | 'light';

  function setTheme(family: ThemeFamily, mode: 'dark' | 'light'): void {
    theme = family === 'riot' ? mode : (`${family}-${mode}` as StoredTheme);
    applyTheme(theme);
    persistTheme(theme);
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

  let barsPerRow: number | null = loadStoredBarsPerRow();
  function setBarsPerRow(n: number | null) {
    barsPerRow = n;
    persistBarsPerRow(n);
  }

  // Host-mandated bars-per-row layout (host-mandated-bars-per-row-layout):
  // same host-only WS-set pattern as spotlightMode/countInEnabled.
  const BARS_PER_ROW_OPTIONS = [3, 4, 5, 6];
  function setHostBarsPerRow(barsPerRow: number | null) {
    wsClient?.send({ type: 'bars-per-row-set', barsPerRow });
  }
</script>

<div class="settings-panel">
  <label class="section-label" for="settings-theme">Theme</label>
  <div class="control-row">
    <select id="settings-theme" class="select" value={themeFamily} onchange={onThemeFamilyChange}>
      {#each THEME_FAMILIES as family (family)}
        <option value={family}>{THEME_FAMILY_LABELS[family]}</option>
      {/each}
    </select>
    <Button variant="ghost" label={themeMode === 'dark' ? 'Light mode' : 'Dark mode'} onclick={toggleThemeMode} />
  </div>

  <!-- Bars per row: the personal choice and the host's pin for everyone,
       in one group (host-mandated-bars-per-row-layout). -->
  <span class="section-label">Bars per row</span>
  <span class="sub-label">Just you</span>
  <div class="control-row" role="group" aria-label="Your bars per row">
    <Button variant={barsPerRow === null ? 'riot' : 'ghost'} label="Auto" onclick={() => setBarsPerRow(null)} />
    {#each BARS_PER_ROW_OPTIONS as n (n)}
      <Button variant={barsPerRow === n ? 'riot' : 'ghost'} label={String(n)} onclick={() => setBarsPerRow(n)} />
    {/each}
  </div>
  {#if session && session.hostBarsPerRow !== null}
    <p class="hint">
      {isHost ? "You've" : 'The host has'} pinned everyone to {session.hostBarsPerRow} bars per row. Your own choice comes back once {isHost ? 'you clear it' : 'they clear it'}.
    </p>
  {:else}
    <p class="hint">Only your tab layout changes.</p>
  {/if}
  {#if session && isHost}
    <span class="sub-label">For everyone <span class="host-badge" title="Only the host can change this">Host</span></span>
    <div class="control-row" role="group" aria-label="Everyone's bars per row">
      <Button variant={session.hostBarsPerRow === null ? 'riot' : 'ghost'} label="Auto" onclick={() => setHostBarsPerRow(null)} />
      {#each BARS_PER_ROW_OPTIONS as n (n)}
        <Button variant={session.hostBarsPerRow === n ? 'riot' : 'ghost'} label={String(n)} onclick={() => setHostBarsPerRow(n)} />
      {/each}
    </div>
    <p class="hint">Pins every participant's tab layout to a fixed number of bars per row, overriding each participant's own choice. "Auto" gives everyone their own choice back.</p>
  {/if}

  <!-- More personal view settings (e.g. Horizontal view) go below this line. -->
  <HorizontalViewSetting />
</div>

<style>
  /* A sub-group inside a section (Bars per row › For everyone). */
  .sub-label {
    display: block;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-dim);
    margin: var(--space-3) 0 var(--space-2);
  }
</style>
