---
slug: strip-pick-cancel-press-detect
status: backlogged
logged: 2026-12-01
---

Have whatever cancels a measure pick tell the position strip which press did it, so a press that cancels a pick doesn't also seek without the strip having to work that out itself (user, 2026-12-01).
Why: `PlaybackStrip.svelte` compares the press's `event.timeStamp` with a `performance.now()` it records when the `measurePick` store goes null. That works, but it depends on `MeasurePickBanner.svelte`'s listener running in the capture phase and on two clocks lining up, and it is the strip's only store import. Likely shape: `measure-pick.ts` or the banner records the cancelling event and the strip asks about it, or `App.svelte` passes the answer in as a prop. Found in the review of PR #112.
