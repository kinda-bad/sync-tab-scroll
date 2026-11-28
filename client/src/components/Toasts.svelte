<script lang="ts">
  import { toastStore } from '../toast-store';
</script>

<!-- A polite live region: a new or replaced toast is announced once,
     without interrupting (session-toasts.ts, menu-consolidation). -->
<div class="toasts" role="status" aria-live="polite">
  {#each $toastStore as toast (toast.id)}
    <div class="toast">{toast.message}</div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    /* Clears the persistent Bar (brand.md) — toasts stack above it, not
       underneath or overlapping. */
    bottom: calc(var(--bar-height-live, var(--bar-height)) + var(--space-6));
    /* Bottom-left: the desktop Menu is a right-side panel, and a toast
       about a setting should stay visible beside it (menu-consolidation). */
    left: var(--space-4);
    display: flex;
    flex-direction: column-reverse;
    gap: var(--space-2);
    /* Must exceed alphaTab's own internal .at-cursors z-index: 1000 (and
       this app's lyrics-overlay z-index: 1001, see motifs.css) — toasts
       have to stay on top of the persistent tab/lyrics engine regardless. */
    z-index: 1010;
    max-width: min(20rem, calc(100vw - 2 * var(--space-4)));
  }

  .toast {
    background: var(--surface);
    color: var(--ink);
    border: 1px solid var(--border);
    border-left: 3px solid var(--riot);
    padding: var(--space-3) var(--space-4);
    font-family: var(--font-mono);
    font-size: 0.8125rem;
  }
</style>
