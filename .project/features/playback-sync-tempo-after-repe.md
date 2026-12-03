---
slug: playback-sync-tempo-after-repe
status: backlogged
logged: 2026-12-01
---

Keep members in sync after a repeat whose tempo differs from the bars that follow it in the written score: playback sync should use the tempo actually playing at a tick, not the tempo of the bar at that offset in written order (user, 2026-12-01).
Why: `playback-sync.ts` (`correctDrift` and `stoppedParkToleranceTicks`) calls `localTempoAtTick(api.score, tick)` with a playback-timeline tick, but that function walks `score.masterBars` in written order. A unit test on PR #112 pins it returning 60 bpm where playback is at 120. The effect on sync is reasoned, not run: the latency projection and the 50 ms drift threshold would be off by the ratio of the two tempos; songs with no tempo change are unaffected. The beat widget already reads the playback-order tempo from the bar map (`BarPlay.tempoChanges` in `bar-tick.ts`), which is the likely source to reuse.
