<script lang="ts">
  import type { Snippet } from 'svelte';

  // A Settings section's heading, plus its controls and hints (F021).
  // Renders no wrapper of its own, so the heading and hints stay direct
  // children of `.settings-panel` (settings-panel.css). `hostOnly` adds the
  // "Host" badge (settings-menu-reorganization): who can change a control
  // is shown on the control, for everyone. `sub` is a group inside a
  // section (Bars per row › Everyone follows me). `labelFor` makes the
  // heading the label of a single field (Theme).
  let {
    label,
    hostOnly = false,
    sub = false,
    labelFor,
    children,
  }: {
    label: string;
    hostOnly?: boolean;
    sub?: boolean;
    labelFor?: string;
    children?: Snippet;
  } = $props();
</script>

{#snippet heading()}{label}{#if hostOnly}<span class="host-badge" title="Only the host can change this">Host</span>{/if}{/snippet}

{#if labelFor}
  <label class={sub ? 'sub-label' : 'section-label'} for={labelFor}>{@render heading()}</label>
{:else}
  <span class={sub ? 'sub-label' : 'section-label'}>{@render heading()}</span>
{/if}
{@render children?.()}
