<script lang="ts">
  import { clientStore, isHost, partNames, selectedSong, selfParticipant } from '../session/store';
  import { resetPlaybackProgress } from '../playback/playback-progress';
  import Modal from './Modal.svelte';
  import PickerRow from './PickerRow.svelte';
  import Button from './Button.svelte';
  import TextInput from './TextInput.svelte';
  import { activationKeyError } from '../ui/input-validation';
  import { filterSongs, normalizeForSearch } from '../catalog/song-search';
  import { collapsedCatalogues } from '../preferences/preferences';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';

  import type { SelectedPart } from '@sync-tab-scroll/shared';

  let { open, dismissible, onClose }: { open: boolean; dismissible: boolean; onClose?: () => void } = $props();

  // "Change song" needs to show the catalog picker again without touching
  // `session.selectedSong` until the host actually picks something —
  // selectSong(session.selectedSong) was a same-song no-op (song-select.ts
  // skips the part/readiness reset for the already-selected song), so it
  // never actually showed the list. Local-only, not synced: reset whenever
  // a real pick is made or the modal is closed, so reopening later starts
  // back at the "song selected" summary rather than wherever it was left.
  let browsingCatalog = $state(false);

  // A different song mid-song (playback running or paused) is a full stop
  // and reset for everyone (song-select.ts stops playback; there is no
  // position to resume in the new song), so the host confirms first. Holds
  // the song awaiting that confirm; local-only, cleared on any outcome.
  // Feedback feedback-song-part-control-during-playb-dba8 F002.
  let pendingSongId = $state<string | null>(null);

  // Host-only standalone activation-key entry: whether the key field is open,
  // and its in-progress value. Not attached to any catalogue group — the host
  // no longer picks which locked catalogue to unlock (locked catalogues are
  // never sent to the client), they just type a key and the server resolves it
  // (ui.md, infrastructure.md). Reset on submit.
  let showUnlock = $state(false);
  let keyInput = $state('');
  // Non-authoritative inline feedback (T004/T005) — shown once the field is
  // blurred, mirroring the server's reject rules; UX only.
  let keyError = $state<string | null>(null);
  function handleKeyBlur() {
    keyError = activationKeyError(keyInput);
  }

  const session = $derived($clientStore.session);
  const wsClient = $derived($clientStore.wsClient);
  const catalog = $derived($clientStore.catalog);
  const catalogues = $derived($clientStore.catalogues);

  // The server only ever sends catalogues this session may see (public +
  // already-unlocked — infrastructure.md `visibleCatalog`), so grouping and the
  // song lists work off the visible set directly; there is no locked group.
  // Only group under catalogue headers when more than one visible catalogue
  // exists (ui.md) — a lone default catalogue keeps today's flat list.
  const grouped = $derived(catalogues.length > 1);
  const groups = $derived(
    catalogues.map((c) => ({
      catalogue: c,
      songs: catalog.filter((s) => s.catalogueId === c.id),
    })),
  );

  // Song search (feedback song-catalog-picker-unwieldy-7c3e F003): local
  // only, cleared on a pick or close like browsingCatalog. Groups with no
  // matching song are hidden while searching.
  let searchQuery = $state('');
  const searching = $derived(normalizeForSearch(searchQuery) !== '');
  const visibleSongs = $derived(filterSongs(catalog, searchQuery));
  const visibleGroups = $derived(
    groups.map((g) => ({ ...g, songs: filterSongs(g.songs, searchQuery) })).filter((g) => !searching || g.songs.length > 0),
  );
  const matchCountText = $derived(
    !searching ? '' : visibleSongs.length === 0 ? 'No songs match' : `${visibleSongs.length} ${visibleSongs.length === 1 ? 'song matches' : 'songs match'}`,
  );

  // Collapsed catalogue sections (F002), remembered per browser. Every
  // section starts expanded until the user collapses it.
  function handleSectionToggle(catalogueId: string, open: boolean) {
    // A search force-opens sections; that isn't the user's choice.
    if (searching) return;
    if (open === !$collapsedCatalogues.has(catalogueId)) return;
    const next = new Set($collapsedCatalogues);
    if (open) next.delete(catalogueId);
    else next.add(catalogueId);
    collapsedCatalogues.set(next);
  }

  const playbackActive = $derived(session?.playbackState.status !== undefined && session.playbackState.status !== 'stopped');
  const pendingSong = $derived(catalog.find((s) => s.id === pendingSongId));

  function selectSong(songId: string) {
    // Re-selecting the current song is a server no-op, so it never warns.
    if (playbackActive && songId !== session?.selectedSong) {
      pendingSongId = songId;
      return;
    }
    sendSongSelect(songId);
  }

  function sendSongSelect(songId: string) {
    // A song switch from Playback is a Stop (song-select.ts), so reset the
    // hazard strip's progress the way the bar's Stop does (App.svelte
    // stopPlayback), or the next Start briefly shows the old song's value.
    if (playbackActive) resetPlaybackProgress();
    wsClient?.send({ type: 'song-select', songId });
    browsingCatalog = false;
    searchQuery = '';
    pendingSongId = null;
  }

  function submitUnlock(event: SubmitEvent) {
    event.preventDefault();
    // Key only — the server resolves which locked catalogue it matches
    // (infrastructure.md). Success/failure is handled server-side: a correct
    // key re-broadcasts session-state + a wider catalog (the newly-unlocked
    // group appears); a key matching nothing comes back as an error toast
    // (ws-client.ts), same terse pattern as every other error here (ui.md).
    wsClient?.send({ type: 'catalogue-unlock', key: keyInput });
    keyInput = '';
    keyError = null;
    showUnlock = false;
  }

  // Parts the band doesn't play (`CatalogPart.unused`, owner request
  // 2026-11-30) sit in a collapsed section below the rest, which starts open
  // only when this participant's own part is one of them. Each keeps its
  // index in availableParts, which $partNames follows.
  const indexedParts = $derived((session?.availableParts ?? []).map((part, i) => ({ part, i })));
  const playedParts = $derived(indexedParts.filter(({ part }) => !part.unused));
  const unusedParts = $derived(indexedParts.filter(({ part }) => part.unused));
  const ownPartUnused = $derived(unusedParts.some(({ part }) => part.trackIndex === $selfParticipant?.selectedPart));

  function selectPart(part: SelectedPart) {
    wsClient?.send({ type: 'part-select', part });
    handleClose();
  }

  function handleClose() {
    browsingCatalog = false;
    searchQuery = '';
    pendingSongId = null;
    onClose?.();
  }
</script>

<Modal {open} {dismissible} onClose={handleClose} title="Song & part" align={session && !pendingSongId && (!session.selectedSong || browsingCatalog) ? 'top' : 'center'}>
  {#if session}
    {#if pendingSongId}
      <div class="confirm-switch" role="alert">
        <p>Switching to <strong>{pendingSong?.name ?? pendingSongId}</strong> stops playback for everyone and clears every part.</p>
        <div class="confirm-actions">
          <Button variant="ghost" label="Cancel" onclick={() => (pendingSongId = null)} />
          <Button variant="riot" label="Stop and switch" onclick={() => sendSongSelect(pendingSongId!)} />
        </div>
      </div>
    {:else if !session.selectedSong || browsingCatalog}
      <div class="catalog">
        <!-- Search (F003): open to everyone, since everyone can browse. -->
        <div class="catalog-search">
          <TextInput type="search" label="Search songs" placeholder="Title or artist" bind:value={searchQuery} focusOnOpen />
          <p class="match-count" role="status">{matchCountText}</p>
        </div>

        {#if !grouped}
          {#if visibleSongs.length > 0}
            <section class="catalog-section" data-testid="catalog-section">
              <span class="section-label catalog-heading" data-testid="catalog-heading">Catalog</span>
              <ul class="list">
                {#each visibleSongs as song (song.id)}
                  <PickerRow
                    label={song.name}
                    sublabel={song.artist}
                    current={song.id === session.selectedSong}
                    currentSelectable
                    onselect={$isHost ? () => selectSong(song.id) : undefined}
                  />
                {/each}
              </ul>
            </section>
          {/if}
        {:else}
          <!--
            Collapsible sections (F002): native <details>/<summary>
            (constitution V). Re-keyed when a search starts or ends: a search
            force-opens every section with matches without saving that, and
            the fresh elements then start from the saved state again.
          -->
          {#key searching}
            {#each visibleGroups as group (group.catalogue.id)}
              <details
                class="catalog-section"
                data-testid="catalog-section"
                open={searching || !$collapsedCatalogues.has(group.catalogue.id)}
                ontoggle={(e) => handleSectionToggle(group.catalogue.id, e.currentTarget.open)}
              >
                <summary class="section-label catalog-heading" data-testid="catalog-heading">
                  <ChevronRight size={14} aria-hidden="true" class="chevron" />
                  {group.catalogue.name}
                </summary>
                <ul class="list">
                  {#each group.songs as song (song.id)}
                    <PickerRow
                      label={song.name}
                      sublabel={song.artist}
                      current={song.id === session.selectedSong}
                      currentSelectable
                      onselect={$isHost ? () => selectSong(song.id) : undefined}
                    />
                  {/each}
                </ul>
              </details>
            {/each}
          {/key}
        {/if}

        {#if $isHost}
          <!--
            One persistent, standalone activation-key control (host-only). Locked
            catalogues are never sent to the client, so there is nothing to attach
            a per-group unlock to — the host types a key and the server resolves
            which locked catalogue it matches (ui.md, infrastructure.md). On
            success the wider catalog broadcast makes the newly-unlocked group
            appear above.
          -->
          <div class="unlock-control">
            {#if showUnlock}
              <form class="unlock-form" onsubmit={submitUnlock}>
                <TextInput label="Activation key" bind:value={keyInput} placeholder="Enter activation key" error={keyError} onblur={handleKeyBlur} />
                <Button type="submit" variant="riot" label="Unlock" disabled={!!keyError} />
              </form>
            {:else}
              <Button variant="ghost" label="Enter activation key" onclick={() => { showUnlock = true; keyInput = ''; keyError = null; }} />
            {/if}
          </div>
        {/if}
      </div>
    {:else}
      <div class="song-row">
        <div>
          <span class="section-label">Song</span>
          <p class="song-name glitch-text">{$selectedSong?.name ?? session.selectedSong}</p>
        </div>
        {#if $isHost}
          <Button variant="ghost" label="Change song" onclick={() => (browsingCatalog = true)} />
        {/if}
      </div>

      <span class="section-label">Your part</span>
      <ul class="list">
        {#each playedParts as { part, i } (part.trackIndex)}
          <PickerRow
            label={$partNames[i]?.instrument ?? part.instrumentName}
            sublabel={$partNames[i]?.detail ?? undefined}
            current={$selfParticipant?.selectedPart === part.trackIndex}
            onselect={() => selectPart(part.trackIndex)}
          />
        {/each}
        <PickerRow
          label="Lyrics"
          current={$selfParticipant?.selectedPart === 'lyrics'}
          disabled={!$selectedSong?.lyricsLrc}
          onselect={() => selectPart('lyrics')}
        />
      </ul>
      {#if unusedParts.length > 0}
        {#key session.selectedSong}
          <details class="unused-parts" data-testid="unused-parts" open={ownPartUnused}>
            <summary class="section-label catalog-heading">
              <ChevronRight size={14} aria-hidden="true" class="chevron" />
              Not played by the band ({unusedParts.length})
            </summary>
            <ul class="list">
              {#each unusedParts as { part, i } (part.trackIndex)}
                <PickerRow
                  label={$partNames[i]?.instrument ?? part.instrumentName}
                  sublabel={$partNames[i]?.detail ?? undefined}
                  current={$selfParticipant?.selectedPart === part.trackIndex}
                  onselect={() => selectPart(part.trackIndex)}
                />
              {/each}
            </ul>
          </details>
        {/key}
      {/if}
    {/if}
  {/if}
</Modal>

<style>
  .section-label {
    display: block;
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-dim);
    margin: var(--space-4) 0 var(--space-2);
  }
  .section-label:first-child {
    margin-top: 0;
  }

  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--border);
  }

  .song-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .song-name {
    font-family: var(--font-display);
    font-size: var(--text-xl);
    margin: 0;
  }

  /* F001: one flex column with one gap, so every heading gets the same
     space above (the gap) and below (its own margin), whatever precedes it. */
  .catalog {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }

  .catalog .catalog-heading {
    margin: 0 0 var(--space-2);
  }

  .catalog-search {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .match-count {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--ink-dim);
  }

  summary.catalog-heading {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    cursor: pointer;
    list-style: none;
  }

  summary.catalog-heading::-webkit-details-marker {
    display: none;
  }

  summary.catalog-heading:hover {
    color: var(--ink);
  }

  summary.catalog-heading:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }

  summary.catalog-heading :global(.chevron) {
    flex-shrink: 0;
    transition: transform 0.12s ease;
  }

  details[open] > summary.catalog-heading :global(.chevron) {
    transform: rotate(90deg);
  }

  @media (prefers-reduced-motion: reduce) {
    summary.catalog-heading :global(.chevron) {
      transition: none;
    }
  }

  .unused-parts {
    margin-top: var(--space-4);
  }

  .unused-parts .list {
    opacity: 0.7;
  }

  .confirm-switch p {
    margin: 0 0 var(--space-4);
  }

  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  .unlock-form {
    display: flex;
    align-items: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }

  .unlock-form :global(.field) {
    flex: 1;
  }
</style>
