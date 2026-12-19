# CS-80 panel and sound bank handoff

Development paused on 19 December 2026. [PR #106](https://github.com/cheshmakzanoon-ops/yamaha-cs80/pull/106)
is open on `codex/cs80-studio`. The last code change was
[`3f64d2f`](https://github.com/cheshmakzanoon-ops/yamaha-cs80/commit/3f64d2fa2b2e0ce47f30dfb05c4a4f9ed470f792).
The 32 commits since `68f8191` include 25 paired passes on the interface and
sound. The handoff adds documentation only. The branch has not been merged,
published to GitHub Pages or released as a native build.

## What changed

| Area | Changes | Where to start |
| --- | --- | --- |
| Desktop | Reworked the cabinet, engraved scales, switches, keyboard, memory lid and performance deck. | [Native panel](../tests/golden/main-1600x1000.png) and [editor sources](../src/plugin/) |
| Browser | Added two playable control rows, 22 tone selectors, 61 keys, a spring-return ribbon, live metering, pressure-aware phrases, library filters and narrow-screen controls. | [Panel](CS80-panel.png), [performance controls](WEB_PORT.md#playing) and [phrase scheduling](../web/phrases.js) |
| Sound engine | Shaped how breath, bow and strike sounds develop across registers and respond to touch. The final corrections addressed bass choir bends, surf decay and thunder onset. | [Instrument models](../src/core/InstrumentBody.h) and [expression tests](../tests/FactoryExpressionTests.cpp) |
| Presets | Changed 9,082 settings across 1,021 musical programs, including all 500 Film Scoring programs. Preserved both Init programs, program names, order and host addresses. | [Bank measurements](CS80-bank.csv), [voicing](../src/core/ConcertVoicing.h) and [scoring articulation](../src/core/ScoringArticulation.h) |

**Session compatibility.** Recalling a factory program loads its revised
settings. Updates to the shared instrument models can also change the sound
of a saved session even when its parameter values stay the same.

## Verification at the pause

- All 1,023 programs produced finite audio at 44.1 kHz. The highest measured
  peaks were −3.7 dBFS for the test phrase and −0.9 dBFS for the eight-note
  chord. All 18 musical comparisons passed. See the [listening guide and
  repeatable audio checks](CS80-STUDIO.md#checks-and-limits).
- Linux VST3 and Standalone built. Across development, 45 focused native
  tests passed, along with the 33-phase desktop smoke test and 41 panel
  image checks. These runs covered a subset of the full native suite.
- Seven browser suites and the Chromium panel test passed locally, including
  real audio worklet playback and layouts from 320 to 1,440 pixels.
  GitHub passed the [web build](https://github.com/cheshmakzanoon-ops/yamaha-cs80/actions/runs/50538981955),
  [filter checks](https://github.com/cheshmakzanoon-ops/yamaha-cs80/actions/runs/50538981972)
  and [panel capture](https://github.com/cheshmakzanoon-ops/yamaha-cs80/actions/runs/50538976487).

## Remaining work before release

1. **Reconcile the sanitizer test count.** The [DSP workflow](https://github.com/cheshmakzanoon-ops/yamaha-cs80/actions/runs/50538976500)
   passed its numerical and compatibility checks. All three sanitizer jobs
   [stopped during test enumeration](https://github.com/cheshmakzanoon-ops/yamaha-cs80/actions/runs/50538976500/job/155942250695)
   before running AddressSanitizer or UndefinedBehaviorSanitizer. The
   [partition script](../scripts/ci-sanitizer-shards.py) expects 232 distinct
   tests. With the workflow's CMake flags, local CTest listed 233 at
   `68f8191` and 234 at `3f64d2f`. The only added test was
   `cs80_factory_expression_tests`. Confirm the runner's test list, reconcile
   the count and [partition fixtures](../scripts/test-ci-sanitizer-shards.py),
   then rerun the workflow and verify the three partitions cover every test
   exactly once. Sanitizer coverage remains unverified.
2. **Review native CI.** The [PR build](https://github.com/cheshmakzanoon-ops/yamaha-cs80/actions/runs/50538981970)
   was still testing Linux, Windows and both macOS architectures when this
   note was written. Check the linked run for the final results.
3. **Check real sessions and instruments.** Compare a saved project against
   the previous plugin version. Try polyphonic pressure, sustain and note
   release with a physical MIDI controller. The [eight listening pairs](CS80-comparison.mp3?raw=true)
   compare software revisions at matched loudness. Physical MIDI hardware,
   a vintage CS-80 and acoustic reference recordings were unavailable.
   Exact historical appearance and sound remain unverified.
4. **Decide on release after review.** Merge, Pages publication and native
   release packaging are separate steps. The browser artifact linked above
   belongs to the PR build. [Local build instructions](WEB_PORT.md#build-locally)
   remain available after GitHub artifacts expire.
