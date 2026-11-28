<script lang="ts">
  // Settings › View (ui.md Settings): how the tab looks. Self-contained:
  // reads the session from clientStore and sends its own WS messages, so
  // any shell can place it.
  import './settings-panel.css';
  import { clientStore } from '../../store';
  import Button from '../Button.svelte';
  import HorizontalViewSetting from '../HorizontalViewSetting.svelte';
  import { applyTheme, loadStoredTheme, persistTheme, type StoredTheme } from '../../theme';
  import { barsPerRowStore, persistBarsPerRow } from '../../bars-per-row-preference';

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

  // Bars per row (feedback-settings-playback-and-view-tabs-5d21 F004): one
  // set of buttons for your own layout, plus the host's "Everyone follows
  // me" toggle. While it's on (Session.hostBarsPerRow is the host's value),
  // a non-host's buttons are disabled and show the host's choice; their own
  // stored choice is left alone and comes back when the toggle goes off. The
  // host's own changes are re-sent so everyone follows live.
  const BARS_PER_ROW_OPTIONS = [3, 4, 5, 6];
  $: following = session?.hostBarsPerRow ?? null;
  $: followingHost = !isHost && following !== null;
  $: shownBarsPerRow = followingHost ? following!.barsPerRow : $barsPerRowStore;

  function setBarsPerRow(n: number | null) {
    persistBarsPerRow(n);
    if (isHost && following !== null) wsClient?.send({ type: 'bars-per-row-set', hostBarsPerRow: { barsPerRow: n } });
  }

  function toggleEveryoneFollows() {
    wsClient?.send({ type: 'bars-per-row-set', hostBarsPerRow: following === null ? { barsPerRow: $barsPerRowStore } : null });
  }

  const barsLabel = (n: number | null) => (n === null ? 'Auto' : `${n} bars per row`);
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

  <span class="section-label">Bars per row</span>
  <div class="control-row" role="group" aria-label="Bars per row">
    <Button variant={shownBarsPerRow === null ? 'riot' : 'ghost'} label="Auto" disabled={followingHost} onclick={() => setBarsPerRow(null)} />
    {#each BARS_PER_ROW_OPTIONS as n (n)}
      <Button variant={shownBarsPerRow === n ? 'riot' : 'ghost'} label={String(n)} disabled={followingHost} onclick={() => setBarsPerRow(n)} />
    {/each}
  </div>
  {#if followingHost}
    <p class="hint">You're following the host's layout: {barsLabel(following?.barsPerRow ?? null)}. Your own choice comes back when the host turns this off.</p>
  {:else if isHost && following !== null}
    <p class="hint">Everyone follows your bars per row, including each change you make.</p>
  {:else}
    <p class="hint">Only your tab layout changes.</p>
  {/if}
  {#if session && isHost}
    <span class="sub-label">Everyone follows me <span class="host-badge" title="Only the host can change this">Host</span></span>
    <div class="control-row">
      <Button
        variant={following !== null ? 'riot' : 'ghost'}
        label={following !== null ? 'Everyone follows me: On' : 'Everyone follows me: Off'}
        onclick={toggleEveryoneFollows}
      />
    </div>
    <p class="hint">On: everyone else's tab uses your bars per row. Off: each person's own choice comes back.</p>
  {/if}

  <!-- More personal view settings (e.g. Horizontal view) go below this line. -->
  <HorizontalViewSetting />
</div>

<style>
  /* A sub-group inside a section (Bars per row › Everyone follows me). */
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
