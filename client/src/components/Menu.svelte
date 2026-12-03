<script lang="ts" module>
  export type { MenuSection } from '../ui/menu-sections';
  /** The Menu's element id, for the Bar's Menu button's aria-controls. */
  export const MENU_ID = 'app-menu';
</script>

<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import SettingsModal from './SettingsModal.svelte';
  import HelpAboutSections from './HelpAboutSections.svelte';
  import AccountMenu from './AccountMenu.svelte';
  import { phoneLayout } from '../ui/layout-breakpoint';
  import { accountStore, signIn, signOut, authoringModalOpen } from '../account/account';
  import { cancelMeasurePick, measurePick } from '../playback/measure-pick';
  import { MENU_SECTIONS as SECTIONS, isMenuSection, isSettingsSection, type MenuSection } from '../ui/menu-sections';
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Power from '@lucide/svelte/icons/power';

  // The Menu (menu-consolidation, ui.md Menu): Settings' five sections,
  // Help, About and Leave session behind one Bar button.
  // - Desktop: a non-modal side panel ending above the Bar, with the
  //   section list as a sidebar, so the tab (and the Bar's transport) stay
  //   visible while settings are tuned by watching the result.
  // - Phone: a full page over everything, the Bar included. It opens on the
  //   section list; a section opens as its own page with a back arrow.
  // The system back gesture walks back through it: opening pushes one
  // history entry, and on a phone opening a section pushes a second. Every
  // close from inside the app unwinds the entries it pushed.
  //
  // Both layouts are one native <dialog> (F041, like Modal.svelte), shown
  // with show(), not showModal(): showModal()'s top layer would draw over
  // the body-portaled Tooltip (z-index above the phone page) and make it
  // inert. So the phone page keeps its own aria-modal and Tab trap (ui.md
  // Menu). No `closedby`: a close request (a phone's back gesture) must
  // stay a history back, so a section page goes back to the list rather
  // than closing the Menu; Esc is handled by the keydown handler below.
  let { open, onClose, onLeave }: { open: boolean; onClose: () => void; onLeave: () => void } = $props();

  // The section the desktop sidebar shows; People first, as Settings was.
  let active = $state<MenuSection>('people');
  // The section page open on a phone; null shows the list.
  let phoneSection = $state<MenuSection | null>(null);
  // History entries this Menu pushed and still owns (not rendered).
  let depth = 0;
  let wasOpen = false;
  let returnFocusTo: HTMLElement | null = null;
  let panelEl = $state<HTMLDialogElement | undefined>();
  let headingEl = $state<HTMLHeadingElement | undefined>();

  const phone = $derived($phoneLayout);
  // Phone with no section open shows the list instead of a section.
  const shown = $derived(phone ? phoneSection : active);
  const shownLabel = $derived(SECTIONS.find((s) => s.id === shown)?.label ?? '');

  // Tracks `open` only: opened()/closed() read and write other state.
  $effect.pre(() => {
    const isOpen = open;
    untrack(() => handleOpenChange(isOpen));
  });

  function handleOpenChange(isOpen: boolean) {
    if (isOpen === wasOpen) return;
    wasOpen = isOpen;
    if (isOpen) opened();
    else closed();
  }

  async function opened() {
    // Before show(), which moves focus into the dialog.
    returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    phoneSection = null;
    history.pushState({ stsMenu: 'list' }, '');
    depth = 1;
    await tick();
    if (panelEl && !panelEl.open) panelEl.show();
    sectionButton(phone ? SECTIONS[0].id : active)?.focus();
  }

  function closed() {
    // A pick from the tab fills an input in here: it ends with the Menu.
    cancelMeasurePick();
    if (depth > 0) {
      const n = depth;
      depth = 0;
      history.go(-n);
    }
    // Still mounted here ($effect.pre runs before the block is removed).
    if (panelEl?.open) panelEl.close();
    if (returnFocusTo?.isConnected) returnFocusTo.focus();
    returnFocusTo = null;
  }

  function sectionButton(sectionId: MenuSection): HTMLButtonElement | null {
    return panelEl?.querySelector<HTMLButtonElement>(`[data-section="${sectionId}"]`) ?? null;
  }

  async function openSection(sectionId: MenuSection) {
    active = sectionId;
    if (!phone) return;
    phoneSection = sectionId;
    history.pushState({ stsMenu: sectionId }, '');
    depth = 2;
    await tick();
    headingEl?.focus();
  }

  /** The back arrow is the same as the system back gesture. */
  function back() {
    history.back();
  }

  function onPopState(event: PopStateEvent) {
    if (!open) return;
    // Back during a pick from the tab ends the pick, then walks back as usual.
    cancelMeasurePick();
    const state = (event.state as { stsMenu?: string } | null)?.stsMenu;
    if (!state) {
      depth = 0;
      onClose();
    } else if (state === 'list') {
      depth = 1;
      const left = phoneSection;
      phoneSection = null;
      if (left) tick().then(() => sectionButton(left)?.focus());
    } else if (isMenuSection(state)) {
      depth = 2;
      phoneSection = state;
      active = state;
    }
  }

  function trapFocus(event: KeyboardEvent) {
    if (!phone || event.key !== 'Tab' || !panelEl) return;
    const focusables = [...panelEl.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(
      (el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0,
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const current = document.activeElement;
    const inside = current instanceof HTMLElement && panelEl.contains(current);
    if (event.shiftKey && (current === first || !inside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (current === last || !inside)) {
      event.preventDefault();
      first.focus();
    }
  }

  // Esc closes from anywhere while open (the desktop panel is non-modal, so
  // focus may be in the Bar). A Modal above it stops its own keydowns.
  function onWindowKeydown(event: KeyboardEvent) {
    // During a pick from the tab, Escape cancels the pick instead
    // (MeasurePickBanner.svelte).
    if (!open || event.key !== 'Escape' || event.defaultPrevented || $measurePick) return;
    onClose();
  }

  function leave() {
    // Close first, so the history entries are unwound before the view changes.
    onClose();
    onLeave();
  }

  function openAuthoring() {
    onClose();
    authoringModalOpen.set(true);
  }

  onMount(() => {
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  });
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#if open}
  <dialog
    bind:this={panelEl}
    id={MENU_ID}
    class="menu"
    class:phone
    aria-label="Menu"
    aria-modal={phone ? 'true' : undefined}
    hidden={$measurePick !== null}
    tabindex="-1"
    onkeydown={trapFocus}
  >
    <div class="menu-header">
      {#if phone && phoneSection}
        <button type="button" class="icon-button" aria-label="Back to menu" onclick={back}>
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <h2 class="menu-title glitch-text" tabindex="-1" bind:this={headingEl}>{shownLabel}</h2>
      {:else}
        <span class="menu-title glitch-text" aria-hidden="true">Menu</span>
      {/if}
      <button type="button" class="icon-button menu-close" aria-label="Close menu" onclick={() => onClose()}>×</button>
    </div>

    <div class="menu-body">
      {#if !phone || !phoneSection}
        <div class="menu-sidebar">
          <nav aria-label="Menu sections">
            <ul class="section-list">
              {#each SECTIONS as section (section.id)}
                <li>
                  <button
                    type="button"
                    class="section-button"
                    data-section={section.id}
                    aria-current={!phone && active === section.id ? 'page' : undefined}
                    onclick={() => openSection(section.id)}
                  >
                    {section.label}{#if phone}<ChevronRight size={18} aria-hidden="true" />{/if}
                  </button>
                </li>
              {/each}
            </ul>
          </nav>
          <div class="menu-footer">
            <div class="account">
              <AccountMenu
                status={$accountStore.status}
                displayName={$accountStore.displayName}
                onSignIn={signIn}
                onSignOut={signOut}
                ownedCatalogueIds={$accountStore.ownedCatalogueIds}
                onOpenAuthoring={openAuthoring}
              />
            </div>
            <button type="button" class="leave-button" onclick={leave}>
              <Power size={16} aria-hidden="true" />
              Leave session
            </button>
          </div>
        </div>
      {/if}

      {#if shown}
        <section class="menu-content" aria-label={phone ? undefined : shownLabel}>
          {#if !phone}
            <h2 class="section-title">{shownLabel}</h2>
          {/if}
          {#if isSettingsSection(shown)}
            <SettingsModal activeTab={shown} />
          {:else}
            <HelpAboutSections section={shown} />
          {/if}
        </section>
      {/if}
    </div>
  </dialog>
{/if}

<style>
  /* Desktop: a side panel from just under the position strip down to the
     Bar's real top (--bar-height-live), so the Bar's transport is never
     under it. Above the lyrics strip, below modals, toasts and the
     connection banner, so a start-negotiation modal or a toast is never
     hidden behind it (tokens.css stacking order). */
  .menu {
    position: fixed;
    top: var(--strip-height);
    right: 0;
    bottom: var(--bar-height-live, var(--bar-height));
    /* Undo the user-agent <dialog> box (inset-inline: 0, fit-content
       size, auto margin, padding, border, Canvas colors). */
    left: auto;
    height: auto;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: none;
    color: var(--ink);
    width: min(38rem, calc(100vw - 4rem));
    z-index: var(--z-menu);
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border-left: 1px solid var(--border);
    box-shadow: -0.5rem 0 1.5rem rgba(0, 0, 0, 0.35);
  }

  /* Phone: a full page over everything, the Bar included; below the
     Tooltip. */
  .menu.phone {
    inset: 0;
    width: auto;
    z-index: var(--z-menu-phone);
    border-left: none;
    box-shadow: none;
  }

  .menu:focus {
    outline: none;
  }

  /* Hidden, still open, during a pick from the tab (pick-measure-from-tab):
     .menu's display: flex would otherwise beat the [hidden] default. */
  .menu[hidden] {
    display: none;
  }

  .menu-header {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--border);
  }

  .menu-title {
    flex: 1;
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: 400;
    letter-spacing: 0.02em;
  }

  .menu-title:focus {
    outline: none;
  }

  .icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 2.75rem;
    min-height: 2.75rem;
    background: none;
    border: none;
    color: var(--ink);
    cursor: pointer;
  }

  .menu-close {
    font-size: var(--text-2xl);
    line-height: 1;
  }

  .icon-button:focus-visible,
  .section-button:focus-visible,
  .leave-button:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: -2px;
  }

  .menu-body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 10rem minmax(0, 1fr);
  }

  .menu.phone .menu-body {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }

  .menu-sidebar {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: 0;
    overflow-y: auto;
    border-right: 1px solid var(--border);
  }

  .menu.phone .menu-sidebar {
    border-right: none;
    flex: 1;
    overflow-y: visible;
  }

  .section-list {
    list-style: none;
    margin: 0;
    padding: var(--space-2) 0;
  }

  .section-button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-height: 2.75rem;
    padding: var(--space-2) var(--space-4);
    background: none;
    border: none;
    border-left: 3px solid transparent;
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: var(--text-md);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    text-align: left;
    cursor: pointer;
  }

  .section-button:hover {
    background: var(--bg);
  }

  .section-button[aria-current='page'] {
    border-left-color: var(--riot);
    background: var(--bg);
  }

  .menu.phone .section-button {
    min-height: 3.25rem;
    font-size: var(--text-lg);
    border-bottom: 1px solid var(--border);
  }

  .menu-footer {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
    padding: var(--space-4);
    border-top: 1px solid var(--border);
  }

  .account {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }

  .account:empty {
    display: none;
  }

  .leave-button {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 2.75rem;
    padding: var(--space-2) var(--space-3);
    background: none;
    border: 1px solid var(--border);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: pointer;
  }

  .leave-button:hover {
    border-color: var(--hazard);
    color: var(--hazard);
  }

  .menu-content {
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-4);
  }

  .section-title {
    margin: 0 0 var(--space-4);
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 400;
    letter-spacing: 0.02em;
  }
</style>
