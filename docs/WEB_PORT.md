# CS-80 Reference — WebAssembly edition

[Open the browser instrument](https://cheshmakzanoon-ops.github.io/yamaha-cs80/)

The web edition compiles this repository's existing C++ circuit engine into
WebAssembly. It shares the desktop engine and the current factory sound bank;
its browser interface and audio-host adapter live in `web/`.

## Playing

1. Click the illuminated program display to browse the library. Type a
   name, category or playing technique, or choose one of nine Film Scoring roles.
   Enter selects the first match. The arrows step through the filtered list.
2. Press **Play phrase** to hear the selected sound with an appropriate part.
   The keys follow the phrase. **Start audio** lets you play directly. Either
   button provides the gesture required by the browser.
3. Strike near the front edge of a key for a louder attack. Slide towards the
   front to increase pressure. On a computer keyboard, A/S/D/F/G/H/J/K play
   white notes and W/E/T/Y/U play black notes. Hold Shift to lean into a note.
   Text fields keep their usual keyboard shortcuts.
4. Touch anywhere on the ribbon to set the starting pitch. Drag from that
   point and release to return to pitch. Ribbon motion is temporary.
5. Drag a panel slider vertically. Shift-drag for smaller steps. Double-click
   to restore the recalled value or the default on an unnamed patch. On a
   narrow screen, use **VCO**, **VCF**, **VCA**, **Touch** or **Tones** to
   select a section for both ranks. Use the keyboard arrows to reach other keys.
6. **MIDI** asks for input access. Supporting browsers can pass notes,
   velocity, sustain, pitch bend, pressure, MPE and bank/program selection
   to the core. Availability depends on the browser and operating system.
7. **Panic** or Escape stops voices, clears queued notes and cuts effect tails.
   Leaving the page or disconnecting MIDI releases held input.
8. **Save** and **Open** in the library transfer browser patches as JSON.
   These are separate from JUCE/VST host state and native preset files.

The **Studio** tab provides 16 modulation routes and three multi-segment
envelopes, each with up to 32 points. Choose source, optional via source,
destination, and layer target, then press **Apply routing & envelopes** to
commit the complete configuration. Amount sliders take effect immediately.
Envelope editors include segment curvature, loop points, trigger modes, and
seconds or beat-based timing. Session tempo accepts **20–400 BPM** and drives
beat-synced envelopes and tempo-synced effects; the arpeggiator has its own rate.

Studio also imports a Scala `.scl` scale and optional `.kbm` keyboard mapping,
up to 64 KiB per file. Audio pauses and held notes stop during import, then
resumes if it was running. Files are processed in the browser.

Version 2 browser patches save all parameter values, modulation routing and
envelopes, the complete tuning table, session tempo, factory preset identity,
and playback volume. The engine validates the complete patch before changing
its musical state; playback volume is restored after a successful import.
Older version 1 patches load with default routing/envelopes, a 12-note equal
temperament table, and 120 BPM. Apply Studio edits before saving: unapplied
editor drafts are not part of the instrument state.

## Engine and feature boundary

The build links these original core translation units:

- `src/core/Engine.cpp`
- `src/core/EngineWscHeld.cpp`
- `src/core/FactoryPresets.cpp`
- `src/core/Ig00156Batch.cpp`

`web/bridge/cs80_web.cpp` provides the owning instance and a small checked C ABI.
The web host applies the desktop product's circuit-engine policy
(`sourcePerformance=1`, `parityMode=0`) at every parameter/preset boundary.
The default program is the first curated patch, index 222.

The shared core supplies all 1,023 factory programs, 228 parameter definitions,
dual synthesis ranks, physical body models, arpeggiation, modulation, chorus,
and the four-slot effects rack. Eight voices and the unison modes use one
instrument. Sixteen-voice mode uses the same two-engine routing helper and
shared note-release clock as the desktop processor; it does not duplicate every
incoming note on both engines.

Factory and MIDI program recalls preserve the native instrument's physical
setup settings, including controller curves, ribbon mapping, tuning source,
foot controls, listening output, quality, and drift model. Routing, envelopes,
tuning tables, and session tempo also survive a sound change. Loading a complete
browser patch deliberately restores its saved setup values.

The browser uses a new accessible, responsive interface. Native DAW automation,
native plugin hosting, and OS-level MTS-ESP shared-library communication are
desktop features. External audio modulation is not currently connected to a
browser audio input. The interface explains unsupported controls instead of
pretending that changing a number connects the missing source.

## Audio architecture

The page downloads and compiles `cs80.wasm`, then supplies the compiled module
to a handwritten `AudioWorkletProcessor`. The processor owns one non-shared WASM
memory and renders the original core directly into interleaved stereo blocks.
It splits scheduled notes at sample boundaries and deinterleaves the output
into Web Audio channels. Rendering supports variable callback sizes.

The build does not require `SharedArrayBuffer`, pthreads, Emscripten WASM
Workers, cross-origin isolation headers, or a service worker that changes
response headers. It can be served as ordinary static files on GitHub Pages.
WASM memory is fixed at 256 MiB and allocated before playback. DSP buffers and
input scratch storage are allocated during initialization, outside `process()`.

All assets use relative URLs, including the worklet and generated module, so
the repository subpath `/yamaha-cs80/` is supported.

## Performance

This port retains the circuit model. It does not substitute sampled sounds or
a simplified oscillator. Its cost therefore depends on the preset, effects,
number of held and releasing notes, device CPU, and browser.

At the requested 48 kHz audio rate, Eco and Standard use the core's measured
2× oversampling factor; HQ uses 8× and is substantially more demanding.
Sixteen voices means two complete instruments and can exceed the real-time
budget on slower hardware. Use Standard, fewer simultaneous notes, or fewer
effects if playback crackles. Actual performance must be checked on the intended
device; no factory sound or voice count is guaranteed to remain glitch-free
across all browsers and hardware.

The build uses link-time optimization (`-flto`) while retaining
`-ffp-contract=off` and `-fno-fast-math`. This enables whole-program optimization
without relaxing the engine's floating-point arithmetic rules. It does not
remove the CPU cost of the circuit model or make sixteen voices inexpensive.

The output control is a browser playback gain after the core. Parameter values
and factory presets otherwise come from the compiled source. Native and WASM
floating-point libraries may differ in their final bits; cross-platform
bit-identical output is not assumed.

## Build locally

Install Git, Python 3.10 or later, Node.js 22 or later, and the official
[Emscripten SDK](https://emscripten.org/docs/getting_started/downloads.html).
The deployment workflow pins Emscripten **7.0.1**.

```sh
git clone https://github.com/emscripten-core/emsdk.git
./emsdk/emsdk install 7.0.1
./emsdk/emsdk activate 7.0.1
source ./emsdk/emsdk_env.sh

python3 scripts/build-web.py
node web/tests/smoke.mjs web/dist
node web/tests/advanced.mjs web/dist
node web/tests/patch-format.mjs web/dist
node web/tests/phrases.mjs web/dist
node web/tests/worklet.mjs
node web/tests/audio-client.mjs
node web/tests/app-state.mjs
python3 -m http.server 8080 --directory web/dist
```

Open `http://localhost:8080/`. Opening `index.html` directly as a `file:` URL is
not supported because ES modules and AudioWorklet require an HTTP origin.
The build needs no JUCE checkout and no npm package installation. It leaves
native CMake targets and release archives unchanged.

`--emxx /absolute/path/to/em++` selects a compiler without changing the shell
environment; `--out /absolute/output/directory` selects the static destination.
An existing output directory must carry this builder's ownership marker before
the build will replace it.

For an optional end-to-end check, keep the local server running and use
an environment with Playwright and Chromium installed. Run
`node scripts/test-web-panel.cjs http://localhost:8080/`. Set
`CHROMIUM_PATH` to use a system Chromium binary. The test starts the actual
AudioWorklet, checks the output meter, plays and releases notes, exercises
the ribbon and tone selectors, and switches sections at phone and desktop sizes.

## Publication and provenance

`.github/workflows/web-pages.yml` builds and validates relevant pushes to
`main`, validates pull requests without deployment, and supports manual runs.
After successful validation it uploads an Actions artifact and publishes the
same static directory with GitHub's Pages actions. Repository Pages settings
must use **GitHub Actions** as their publishing source.

`build-info.json` records the source commit, compiler version, flags, input
fingerprint, and whether the local source contained uncommitted changes.
`metadata.json` is extracted from the compiled WASM, so the browser's catalog
and parameter roster cannot silently drift from the engine.

The website links to its corresponding source commit and includes the
repository's AGPL v3 license. Future engine or preset changes trigger a fresh
web build rather than leaving an unrelated precompiled engine in the site.

## Verification

The WASM smoke test exercises real audio from the beginning and end of the
original, curated, and Film Scoring banks; parameter boundaries; invalid and
nonfinite imports; MIDI bank/program changes; 16-voice routing; release and
panic behavior; and initialization at 44.1 and 48 kHz. It checks finite,
nonzero stereo output and fixed non-shared memory.

The advanced WASM test exercises all modulation routes and maximum-size
envelopes, Scala 19 EDO, KBM mappings with excluded keys, tuning-table bounds,
tempo, and atomic patch round trips. Invalid updates must preserve the existing
state. The patch-format test checks complete JSON round trips, version 1
upgrades, muted playback volume, custom patches, and malformed input.

The separate worklet test uses a DSP double to observe exact scheduled-event
positions, variable block sizes, note cancellation, malformed messages, and
failure silencing. The audio client test covers startup, pause/resume, context
disposal, processor failure, retries, stale messages, and pending requests.
These layers test different failure modes; mocked host tests do not replace
the actual C++/WASM rendering test.
