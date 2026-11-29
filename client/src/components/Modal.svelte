<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    open,
    title,
    dismissible = true,
    onClose,
    align = 'center',
    children,
  }: {
    open: boolean;
    title: string;
    dismissible?: boolean;
    onClose?: () => void;
    /**
     * 'top' pins the panel to the top instead of centering it, for content
     * whose height changes as you type (the song search), so the panel
     * doesn't move under the cursor (feedback-prod-walkthrough-2026-11-28-4c03 F007).
     */
    align?: 'center' | 'top';
    children: Snippet;
  } = $props();

  const titleId = $props.id();

  // A native <dialog> (constitution V, audit B5): show() moves focus into
  // it (to an `autofocus` element if it has one), and close() hands focus
  // back to whatever had it before. Shown non-modally, not with
  // showModal(), because showModal() would make the rest of the page inert
  // and draw the dialog over everything: the Bar must stay on top and
  // usable while a modal is open, e.g. to copy the join code or to close
  // Song & part from its own Bar control (ui.md Modals, Start negotiation).
  // `closedby="closerequest"` lets a non-modal dialog take close requests
  // (Esc, a phone's back gesture) as a `cancel` event, where supported.
  // The element stays mounted and only its content comes and goes. show()
  // runs after the content is in place (so it can take focus); close() runs
  // before it is removed, while focus is still inside, so the browser
  // restores it.
  let dialog: HTMLDialogElement;
  $effect(() => {
    if (open && !dialog.open) dialog.show();
  });
  $effect.pre(() => {
    if (!open && dialog?.open) dialog.close();
  });

  function requestClose() {
    if (dismissible) onClose?.();
  }

  // A close request (Esc, back gesture): the `open` prop stays in charge,
  // so the dialog never closes itself.
  function handleCancel(event: Event) {
    event.preventDefault();
    requestClose();
  }

  // Esc is handled here too, for browsers without `closedby` support; that
  // preventDefault also stops the same key press raising a second, `cancel`,
  // close request. Stopping it here keeps the Menu below (which closes on Esc
  // from anywhere, Menu.svelte) open.
  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    requestClose();
  }

  // Chrome closes a dialog anyway after repeated cancelled close requests;
  // put it back while the caller still has it open.
  function handleClose() {
    if (open) dialog.show();
  }

  // The dialog element itself is the full-screen backdrop; the panel sits
  // inside it, so a click that lands on the dialog itself missed the panel.
  function handleClick(event: MouseEvent) {
    if (event.target === event.currentTarget) requestClose();
  }
</script>

<dialog
  bind:this={dialog}
  class="modal-backdrop"
  class:modal-backdrop--top={align === 'top'}
  aria-labelledby={titleId}
  aria-modal="true"
  closedby="closerequest"
  oncancel={handleCancel}
  onclose={handleClose}
  onkeydown={handleKeydown}
  onclick={handleClick}
>
  {#if open}
    <div class="modal-panel">
      <div class="modal-header">
        <h2 class="modal-title glitch-text" id={titleId}>{title}</h2>
        {#if dismissible}
          <button class="modal-close" onclick={() => onClose?.()} aria-label="Close">×</button>
        {/if}
      </div>
      <div class="modal-body">
        {@render children()}
      </div>
    </div>
  {/if}
</dialog>

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    /* Undo the user-agent <dialog> box: this element is the backdrop. */
    width: auto;
    height: auto;
    max-width: none;
    max-height: none;
    margin: 0;
    border: 0;
    color: inherit;
    background: rgba(0, 0, 0, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    /* Must exceed alphaTab's own internal .at-cursors z-index: 1000 (and
       this app's lyrics-overlay z-index: 1001, see motifs.css) — a modal
       has to stay on top of the persistent tab/lyrics engine regardless.
       It stays below the Bar (1100), which remains usable (e.g. copying the
       join code while Song & part is open). */
    z-index: 1010;
    padding: var(--space-4);
    /* The panel ends above the Bar's real height (Bar.svelte's
       --bar-height-live): at phone widths the Bar wraps onto several rows,
       and it hid a long list's last rows (user, 2026-11-28). */
    padding-bottom: calc(var(--bar-height-live, var(--bar-height)) + var(--space-4));
  }
  .modal-backdrop:not([open]) {
    display: none;
  }
  .modal-backdrop:focus {
    outline: none;
  }
  .modal-backdrop--top {
    align-items: flex-start;
  }
  .modal-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    width: 100%;
    max-width: 32rem;
    /* dvh, not vh: on phones vh includes the collapsed URL-bar area, so a
       vh-sized panel can extend under the browser chrome. Fallback first
       for engines without dvh. */
    max-height: 80vh;
    max-height: 85dvh;
    max-height: 100%;
    display: flex;
    flex-direction: column;
  }
  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-4);
    border-bottom: 1px solid var(--border);
  }
  .modal-title {
    font-family: var(--font-display);
    font-size: 1.25rem;
    letter-spacing: 0.02em;
    margin: 0;
  }
  .modal-close {
    background: none;
    border: none;
    color: var(--ink);
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
    padding: var(--space-1);
  }
  .modal-body {
    padding: var(--space-4);
    overflow-y: auto;
    /* A flex child won't shrink below its content without this, so the
       body never scrolled and a long list ran past the panel's max-height. */
    min-height: 0;
  }
</style>
