<script lang="ts">
  // A bar input with its visible "Measure" label (F021), kept together when
  // the control row wraps.
  let {
    id,
    value = $bindable(1),
    ariaLabel,
    max,
    disabled = false,
  }: {
    id: string;
    value?: number;
    ariaLabel: string;
    max?: number;
    disabled?: boolean;
  } = $props();
</script>

<span class="measure-field">
  <label class="field-label" for={id}>Measure</label>
  <input {id} type="number" min="1" {max} step="1" bind:value class="bar-input" aria-label={ariaLabel} {disabled} />
</span>
