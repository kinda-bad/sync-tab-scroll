<script lang="ts">
  // A bar input with its visible "Measure" label (F021), kept together when
  // the control row wraps. Given `onPick`, it also offers picking the bar
  // from the tab (pick-measure-from-tab, ui.md "Pick from the tab").
  import Button from '../Button.svelte';
  import Crosshair from '@lucide/svelte/icons/crosshair';

  let {
    id,
    value = $bindable(1),
    ariaLabel,
    max,
    disabled = false,
    onPick,
    pickLabel = '',
    pickDisabled = false,
  }: {
    id: string;
    value?: number;
    ariaLabel: string;
    max?: number;
    disabled?: boolean;
    onPick?: () => void;
    pickLabel?: string;
    pickDisabled?: boolean;
  } = $props();
</script>

<span class="measure-field">
  <label class="field-label" for={id}>Measure</label>
  <input {id} type="number" min="1" {max} step="1" bind:value class="bar-input" aria-label={ariaLabel} {disabled} />
  {#if onPick}
    <Button variant="ghost" label={pickLabel} tooltip="Click a bar in the tab" iconOnly icon={Crosshair} disabled={disabled || pickDisabled} onclick={onPick} />
  {/if}
</span>
