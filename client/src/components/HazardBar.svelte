<script lang="ts">
  /**
   * The signature fill device (brand.md) — riot's diagonal hazard-tape
   * stripes, cyberpunk's LED marquee or mono's flat accent fill, chosen by
   * CSS per data-theme from the classes below. Here it shows aggregate
   * readiness in the top strip until a song is loaded; song position is
   * PlaybackStrip.svelte, which shares the same fill classes (brand.md
   * Signature element).
   */
  export let fill: number = 0; // 0–1
  export let label: string | undefined = undefined;
</script>

<div class="hazard-bar hazard-stripes led-marquee plain-fill" style="--hazard-fill: {Math.max(0, Math.min(1, fill))}" role="progressbar" aria-valuenow={Math.round(fill * 100)} aria-valuemin={0} aria-valuemax={100}>
  {#if label}
    <span class="hazard-bar-label">{label}</span>
  {/if}
</div>

<style>
  .hazard-bar {
    position: relative;
    box-sizing: border-box;
    height: var(--strip-height);
    border: 1px solid var(--border);
  }

  .hazard-bar-label {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--ink);
    mix-blend-mode: difference;
  }
</style>
