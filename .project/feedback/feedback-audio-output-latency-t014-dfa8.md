---
status: planned
created: 2026-07-17
plan: plan-99e6-2026-07-18-6d2b.md
---

# Feedback

## Bugs

- [x] F001 Audio-output-latency ticker offset (originally `feedback-lyrics-timing-tiro-c741.md` F001) remains unconfirmed after `tasks-1619-1185.md`/`plan-1619-2026-07-17-39c6.md`'s T014 research task. Findings from that pass:
  - alphaTab v1.8.3's `AlphaSynthBase` exposes a **public** `get output(): ISynthOutput`, but `ISynthOutput` (the public interface) does not surface `AudioContext`, `outputLatency`, or `baseLatency` — only `sampleRate`, `open`/`play`/`pause`/`destroy`/`addSamples`/etc.
  - At runtime on web targets, the concrete instance behind that interface (`AlphaSynthWebAudioOutputBase`, `alphaTab.core.mjs` ~line 24820) does hold a `context: AudioContext | null` field, but it's **private and unexposed** — reachable only via an unsupported cast (`(api.player.output as any).context.outputLatency`) into alphaTab's internal implementation, not a documented/stable API. It could change or be renamed in a future alphaTab release without notice.
  - The empirical half of T014 (reading `outputLatency` live across at least one Bluetooth and one wired/built-in-speaker output device, to check whether it correlates with the reported "~2 syllables ahead" lead on "Time Is Running Out") **could not be performed** in the worktree environment this research ran in — no interactive browser, no way to enumerate/switch real audio output devices.
  - The plan's own Technical Approach section already notes the hypothesis wasn't reproducible against local low-latency output on the original dev machine (ticker/engine-tick/audible-onset agreed within ~25-40ms); only an untested Bluetooth-output theory (≈300-500ms latency ≈ 960 ticks at 118bpm, matching "2 syllables ahead" almost exactly) remains open.

  **Recommended next step**, when someone has real multi-device browser access: (1) decide whether relying on the unsupported `output.context` internal is acceptable given its fragility across alphaTab versions (or find/request a stable API from alphaTab upstream instead); (2) if acceptable, actually measure `outputLatency`/`baseLatency` live across a Bluetooth and a wired/built-in device and check the correlation before implementing any compensation in `client/src/lyrics-overlay.ts`'s tick-compare logic. Per `tasks-1619-1185.md`'s T015 (gated on T014), no fix was implemented this pass — the hypothesis stayed unconfirmed rather than forcing an unverified change.

## Measurements (2026-11-30)

The empirical half of T014, run by the user with a local build carrying a
temporary `?latency-probe` panel (never merged; it read the browser's
reported output delay and could hold the recording's playhead back by N ms).
Readings were saved in the Sound Delay Bench page
(https://claude.ai/artifact/L4rQ5uEq6H3RYP7cqbSmKW). Both setups: Mac, Brave
(Chrome 158), song Teenagers.

| Test | Mac built-in speakers | Mac + EarFun Air Pro 4 (Bluetooth, connected ~15 min) |
|---|---|---|
| Browser-reported output delay (`baseLatency` + `outputLatency`) | 37 ms | 294 ms |
| Web Audio click and flash: hold-back that made them one event | 0 ms | 50 ms |
| Audio-player click and flash: hold-back that made them one event | 0 ms | 10 ms |
| sts recording mode: playhead hold-back that looked right | 10 ms ("roughly") | 30 ms ("roughly") |
| sts synth mode: cursor against the synth's notes | in time | in time (estimate 10 ms) |

Probe readings: built-in `outputLatency` 24–32 ms at 48 kHz; EarFun
`outputLatency` 288 ms at 44.1 kHz, the same value on the synth's own
`AudioContext`.

What this shows:

- With this Bluetooth pair, sts looked within 10–30 ms of the sound in both
  modes. The 300–500 ms lead of the Bluetooth theory above did not appear.
- The browser reported 294 ms for the EarFun, but the raw Web Audio test
  needed only 50 ms. The readings don't say why, so the reported value is
  not a safe amount to subtract as it stands.

Not measured: the phone (speaker or Bluetooth), the other earbuds (Nothing
Ear (a), Galaxy Buds2, Soundcore Liberty 5 Pro), a just-connected round, and
wired headphones. Both sts recording readings were marked "roughly".
