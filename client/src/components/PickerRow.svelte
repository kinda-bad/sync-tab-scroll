<script context="module" lang="ts">
  let nextId = 0;
</script>

<script lang="ts">
  // A list row that is itself the tap target (feedback
  // song-catalog-picker-unwieldy-7c3e F004): the song and part pickers in the
  // Song & part modal. ListRow stays the label-plus-trailing-control row for
  // everything else (participants, authoring).
  //
  // - `onselect` set: the whole row is one <button>, named after `label`,
  //   with `sublabel` as its description.
  // - `onselect` unset: plain, non-interactive text (e.g. a non-host's view
  //   of the song list).
  // - `current`: highlighted and announced as the current item. With
  //   `selectable` false it renders no button at all (the selected part:
  //   "highlight the whole row and make it not clickable", user 2026-11-27).
  import Check from '@lucide/svelte/icons/check';

  export let label: string;
  export let sublabel: string | undefined = undefined;
  export let onselect: (() => void) | undefined = undefined;
  export let current = false;
  // Whether a current row stays a button (the current song can still be
  // re-picked to leave the catalog, a server no-op); a current part can't.
  export let currentSelectable = false;
  export let disabled = false;

  const descId = `picker-row-desc-${nextId++}`;
  $: interactive = !!onselect && (!current || currentSelectable);
</script>

<li class="row" class:current aria-current={current && !interactive ? 'true' : undefined}>
  {#if interactive}
    <button
      type="button"
      class="row-body row-button"
      aria-label={label}
      aria-describedby={sublabel ? descId : undefined}
      aria-current={current ? 'true' : undefined}
      {disabled}
      onclick={onselect}
    >
      <span class="row-text">
        <span class="row-label">{label}</span>
        {#if sublabel}<span class="row-sublabel" id={descId}>{sublabel}</span>{/if}
      </span>
      {#if current}<Check size={16} aria-hidden="true" />{/if}
    </button>
  {:else}
    <div class="row-body">
      <span class="row-text">
        <span class="row-label">{label}</span>
        {#if sublabel}<span class="row-sublabel">{sublabel}</span>{/if}
      </span>
      {#if current}<Check size={16} aria-hidden="true" />{/if}
    </div>
  {/if}
</li>

<style>
  .row {
    list-style: none;
    border-bottom: 1px solid var(--border);
  }

  .row.current {
    background: var(--riot-dim);
  }

  .row-body {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    width: 100%;
    min-width: 0;
    padding: var(--space-2) var(--space-3);
    color: var(--ink);
  }

  .row-button {
    font: inherit;
    text-align: left;
    background: transparent;
    border: 0;
    cursor: pointer;
    transition: background-color 0.12s ease;
  }

  .row-button:hover:not(:disabled) {
    background: var(--surface-raised);
  }

  .row-button:active:not(:disabled) {
    background: var(--riot-dim);
  }

  .row.current .row-button:hover:not(:disabled) {
    background: transparent;
  }

  .row-button:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .row-button:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .row-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .row-label {
    font-family: var(--font-mono);
    font-size: var(--text-base);
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-sublabel {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--ink-dim);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-body :global(svg) {
    flex-shrink: 0;
  }
</style>
