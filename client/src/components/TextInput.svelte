<script lang="ts">
  let {
    label,
    value = $bindable(''),
    placeholder = '',
    uppercase = false,
    type = 'text',
    required = false,
    error = null,
    onblur,
    focusOnOpen = false,
  }: {
    label: string;
    value?: string;
    placeholder?: string;
    uppercase?: boolean;
    type?: 'text' | 'search';
    required?: boolean;
    /**
     * Non-authoritative inline validation feedback (T004/T005) — a caller-
     * computed message (or null) shown under the field; purely UX, the actual
     * enforcement always stays server-side (infrastructure.md Input Validation).
     */
    error?: string | null;
    onblur?: () => void;
    /**
     * Focus the field when it appears, but only with a precise pointer (mouse
     * or trackpad): on a touch screen focusing would pop up the keyboard
     * over the list (feedback-prod-walkthrough-2026-11-28-4c03 F007).
     */
    focusOnOpen?: boolean;
  } = $props();

  // `autofocus`, not a focus() call on mount: inside a Modal the <dialog>
  // is shown after its content mounts, and show() moves focus to the
  // dialog's autofocus element (Modal.svelte).
  const autofocus = $derived(focusOnOpen && window.matchMedia('(pointer: fine)').matches);
</script>

<label class="field">
  <span class="field-label">{label}</span>
  <!-- Opt-in (focusOnOpen), and only with a precise pointer: see above. -->
  <!-- svelte-ignore a11y_autofocus -->
  <input
    {type}
    {autofocus}
    bind:value
    {placeholder}
    {required}
    class="field-input"
    class:uppercase
    class:has-error={!!error}
    {onblur}
  />
  {#if error}
    <span class="field-error">{error}</span>
  {/if}
</label>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .field-label {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--ink-dim);
  }

  .field-input {
    font-family: var(--font-mono);
    font-size: var(--text-lg);
    padding: var(--space-2) var(--space-3);
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--ink);
  }

  .field-input.uppercase {
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }

  .field-input::placeholder {
    color: var(--ink-dim);
  }

  .field-input:focus {
    outline: none;
    border-color: var(--focus);
  }

  .field-input.has-error {
    border-color: var(--riot);
  }

  .field-error {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    color: var(--riot);
  }
</style>
