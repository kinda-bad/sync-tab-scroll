<script lang="ts">
  import Button from '../Button.svelte';

  // One on/off toggle for every personal or session setting (F021): the
  // label always reads "<name>: On" / "<name>: Off", highlighted while on.
  let {
    label,
    on,
    onclick,
    disabled = false,
  }: {
    label: string;
    on: boolean;
    onclick: () => void;
    disabled?: boolean;
  } = $props();
</script>

<Button variant={on ? 'riot' : 'ghost'} label={`${label}: ${on ? 'On' : 'Off'}`} {disabled} {onclick} />
