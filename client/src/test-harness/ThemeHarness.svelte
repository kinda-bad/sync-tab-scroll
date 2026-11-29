<script lang="ts">
  import { onMount } from 'svelte';
  import { applyTheme, startDocumentTheme, themePreference } from '../preferences/theme';

  onMount(() => {
    (
      window as unknown as {
        __theme: { applyTheme: typeof applyTheme; startDocumentTheme: typeof startDocumentTheme; themePreference: typeof themePreference };
      }
    ).__theme = { applyTheme, startDocumentTheme, themePreference };
  });
</script>

<div data-testid="theme-harness"></div>
