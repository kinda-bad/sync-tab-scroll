<script lang="ts">
  import { onDestroy } from 'svelte';

  // The Bar identity area's join code (feedback-join-code-click-to-copy-4971
  // F001): clicking copies Session.code to the clipboard and shows a
  // transient inline "Copied!". Without the Clipboard API (e.g. a
  // non-secure context) the code is still shown and selectable by hand.
  let { code }: { code: string } = $props();

  const COPIED_MS = 1500;
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  async function copy() {
    await navigator.clipboard.writeText(code);
    copied = true;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied = false), COPIED_MS);
  }

  onDestroy(() => clearTimeout(copiedTimer));
</script>

<button type="button" class="bar-code" aria-label="Copy join code {code}" title="Copy join code" onclick={copy}>
  <span class="bar-code-label">Join code:{' '}</span>{code}{#if copied}<span class="bar-code-copied">Copied!</span>{/if}
</button>

<style>
  /* The join code is the one identity element that must never truncate
     (ui.md: participants read it off this bar to invite others) — it's
     short and fixed-length; let the song title/artist give way instead. */
  .bar-code {
    flex-shrink: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    background: none;
    border: none;
    padding: 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  @media (max-width: 639.98px) {
    /* The label stays in the accessible name ("Copy join code ABCD"). */
    .bar-code-label {
      display: none;
    }
  }
  .bar-code-copied {
    margin-left: 0.4em;
    color: var(--riot);
    font-weight: 600;
  }
</style>
