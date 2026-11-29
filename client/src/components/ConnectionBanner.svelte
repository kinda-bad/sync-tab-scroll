<script lang="ts">
  import { clientStore } from '../session/store';
</script>

<!-- Gated on the shared WsClient: the banner reflects that one connection's
     health, so it only appears once connect() has created a WsClient. On
     Landing there is none yet and `connectionStatus` sits at its default
     'connecting' — without this gate the banner falsely showed a lost
     connection when nothing was even connecting. -->
{#if $clientStore.wsClient && $clientStore.connectionStatus !== 'connected'}
  <div class="connection-banner" data-testid="connection-banner">
    Connection lost — trying to reconnect…
  </div>
{/if}

<style>
  .connection-banner {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    /* Over the tab and the lyrics ticker, like the toasts (tokens.css). */
    z-index: var(--z-overlay);
    background: var(--riot-dim);
    color: var(--ink);
    border-bottom: 1px solid var(--riot);
    padding: var(--space-2) var(--space-4);
    font-family: var(--font-mono);
    font-size: var(--text-md);
    text-align: center;
  }
</style>
