<script lang="ts">
  import Landing from '../views/Landing.svelte';
  import { get } from 'svelte/store';
  import { accountStore, type AccountStatus } from '../account/account';
  import { pendingInvite } from '../account/invite';

  // Drive the singleton account store so the Landing view renders the account
  // menu in the requested state (ui.md Account & Sign-In — the menu renders on
  // Landing, not only the Bar).
  export let status: AccountStatus = 'signed-out';
  export let displayName: string | null = null;
  export let invite: string | null = null;

  $: accountStore.set({ ...get(accountStore), status, displayName });
  $: pendingInvite.set(invite);
</script>

<Landing />
