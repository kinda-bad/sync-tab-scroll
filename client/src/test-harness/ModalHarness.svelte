<script lang="ts">
  import Modal from '../components/Modal.svelte';

  let { dismissible = true, initiallyOpen = false }: { dismissible?: boolean; initiallyOpen?: boolean } = $props();
  // svelte-ignore state_referenced_locally
  let open = $state(initiallyOpen);
  let closes = $state(0);
</script>

<button type="button" onclick={() => (open = true)}>Open</button>
<button type="button" data-testid="outside">Outside</button>
<p data-testid="closes">{closes}</p>

<Modal
  {open}
  {dismissible}
  title="Test dialog"
  onClose={() => {
    closes += 1;
    open = false;
  }}
>
  <p>Body</p>
  <button type="button">Inside</button>
</Modal>
