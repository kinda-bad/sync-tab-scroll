<script lang="ts">
  // Settings › People (ui.md Settings): who's here, readiness, and host
  // transfer. Self-contained: reads the session from clientStore and sends
  // its own WS messages, so any shell can place it.
  import './settings-panel.css';
  import { onDestroy } from 'svelte';
  import { clientStore } from '../../store';
  import Button from '../Button.svelte';
  import ReadinessBadge from '../ReadinessBadge.svelte';
  import ListRow from '../ListRow.svelte';
  import { partDisplayNames, formatPartDisplayName } from '../../part-display-name';

  $: session = $clientStore.session;
  $: wsClient = $clientStore.wsClient;
  $: isHost = session?.hostId === $clientStore.selfParticipantId;

  // Instrument-prominent part labels (ui.md part-name display rule),
  // derived for the whole part list at once, since uniqueness/numbering is
  // a per-song property. Index-aligned with session.availableParts.
  $: partNames = partDisplayNames((session?.availableParts ?? []).map((p) => p.instrumentName));

  function delegateHost(targetParticipantId: string) {
    wsClient?.send({ type: 'host-delegate', targetParticipantId });
  }

  // Remove asks once more before it acts (feedback-prod-walkthrough-
  // 2026-11-28-4c03 F005): one tap used to drop someone at once, and on a
  // phone Remove sits right beside Make host. The first tap turns the row's
  // buttons into "Confirm remove" and "Cancel"; the question goes away on
  // its own after a few seconds.
  const CONFIRM_REMOVE_MS = 5000;
  let confirmingRemoveId: string | null = null;
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;

  function askToRemove(participantId: string) {
    clearTimeout(confirmTimer);
    confirmingRemoveId = participantId;
    confirmTimer = setTimeout(() => (confirmingRemoveId = null), CONFIRM_REMOVE_MS);
  }

  function cancelRemove() {
    clearTimeout(confirmTimer);
    confirmingRemoveId = null;
  }

  function removeParticipant(participantId: string) {
    cancelRemove();
    wsClient?.send({ type: 'host-remove-participant', participantId });
  }

  onDestroy(() => clearTimeout(confirmTimer));

  function requestHost() {
    wsClient?.send({ type: 'request-host' });
  }

  function declineHostRequest() {
    wsClient?.send({ type: 'host-request-decline' });
  }
</script>

<div class="settings-panel">
  {#if session}
    <span class="section-label">Participants</span>
    <ul class="list">
      {#each session.participants as p (p.id)}
        {@const isSelf = p.id === $clientStore.selfParticipantId}
        {@const isPendingRow = session.pendingHostRequest === p.id}
        {@const partLabel =
          p.selectedPart === 'lyrics'
            ? 'Lyrics'
            : p.selectedPart === null
              ? undefined
              : ((idx) => (idx >= 0 && partNames[idx] ? formatPartDisplayName(partNames[idx]) : undefined))(
                session.availableParts.findIndex((ap) => ap.trackIndex === p.selectedPart),
              )}
        <!-- T003: "HOST" text badge → ListRow's crown icon (host prop). -->
        <ListRow label={p.displayName} sublabel={partLabel} host={p.role === 'host'}>
          {#if isPendingRow && isHost}
            <Button variant="ghost" label="Decline" onclick={declineHostRequest} />
          {:else if isPendingRow}
            <span class="hint">Requesting host</span>
          {:else}
            <ReadinessBadge readiness={p.readiness} connected={p.connectionStatus === 'connected'} />
          {/if}
          {#if isHost && !isSelf}
            {#if confirmingRemoveId === p.id}
              <Button variant="riot" label="Confirm remove" onclick={() => removeParticipant(p.id)} />
              <Button variant="ghost" label="Cancel" onclick={cancelRemove} />
            {:else}
              <Button variant="ghost" label="Make host" onclick={() => delegateHost(p.id)} />
              <Button variant="ghost" label="Remove" onclick={() => askToRemove(p.id)} />
            {/if}
          {/if}
          {#if !isHost && isSelf}
            <Button variant="ghost" label="Request to become host" disabled={session.pendingHostRequest !== null} onclick={requestHost} />
          {/if}
        </ListRow>
      {/each}
    </ul>
  {:else}
    <p class="hint">Connecting…</p>
  {/if}
</div>
