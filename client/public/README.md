# Vendored static assets

Everything in this directory is served as-is from the site root. The two
asset directories are unmodified copies of files that ship inside
`@coderline/alphatab`'s npm package (constitution Quality Standards: vendored
code records its provenance).

| Directory | Upstream source | Version | License |
|-----------|-----------------|---------|---------|
| `font/` | `@coderline/alphatab` `dist/font/` (the Bravura SMuFL music font by Steinberg) | alphaTab 1.9.0; Bravura version in `font/Bravura-FONTLOG.txt` | SIL OFL 1.1 (`font/Bravura-OFL.txt`) |
| `soundfont/` | `@coderline/alphatab` `dist/soundfont/` (`sonivox.sf2`, based on the Sonivox EAS synthesizer) | alphaTab 1.9.0 | Apache 2.0 (`soundfont/LICENSE`) |

Both were byte-identical to alphaTab 1.9.0's `dist/font/` and
`dist/soundfont/` on 2026-11-28. When alphaTab is upgraded, compare them
again and copy over any file that changed:

```sh
A=$(realpath client/node_modules/@coderline/alphatab)/dist
diff -r "$A/font" client/public/font
diff "$A/soundfont/sonivox.sf2" client/public/soundfont/sonivox.sf2
```

alphaTab reads them from `/font/` (`settings.core.fontDirectory`) and
`/soundfont/sonivox.sf2` (`settings.player.soundFont`), both set in
`client/src/tab/tab-renderer.ts`'s `createTabRenderer`. The alphaTab Vite plugin
is configured with `assetOutputDir: false` so it doesn't copy them a second
time (`.project/artifacts/infrastructure.md`, Font & Worker Setup). alphaTab's
worker and audio worklet are not vendored: the plugin emits them as build
chunks.
