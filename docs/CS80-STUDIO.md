# CS-80 Reference · panel and sound bank

[Listen to the 64-second comparison](CS80-comparison.mp3?raw=true) · [Open the complete bank index](CS80-bank.csv) · [See the native instrument](../tests/golden/main-1600x1000.png)

[Development handoff, test results and remaining work](CS80-HANDOFF.md)

![Browser panel while Brass Swell I is playing, with both ranks, the illuminated output meter, touch ribbon and five-octave keyboard](CS80-panel.png)

## Listen in pairs

Each pair starts with the previous bank at `68f8191`. Four seconds later
the revised instrument plays the same notes, velocities and pressure curve.
Start at **0:32** for the most pronounced changes. The three effects that
follow used to share much of their character with gongs or risers.

| Original | Revised | Program | What to listen for |
| --- | --- | --- | --- |
| 0:00 | 0:04 | Brass Swell I | The two filters reach their crests at different times as pressure rises. |
| 0:08 | 0:12 | Nordic Felt Piano | The upper hammer sound falls away early and the damped strings leave space between notes. |
| 0:16 | 0:20 | Highland Mist Flute | Air arrives ahead of the sustained pitch. |
| 0:24 | 0:28 | Noir Saxophone Shadow | A conical reed leads into a separately voiced brass bell response. |
| 0:32 | 0:36 | Sonar Ping Abyss | A rounded upper ping gives way to distant reflections. |
| 0:40 | 0:44 | Abyssal Depth Charge | The low hit arrives immediately and fades while the key stays down. |
| 0:48 | 0:52 | Anvil Clang Impact | A sharp contact excites uneven metal partials. |
| 0:56 | 1:00 | Ghost Ship Brass | A second horn enters late with a slight pitch offset. |

The audio comes from the C++ engine at 44.1 kHz in stereo. Each clip has
a short fade at the cut. The two sides of each pair use constant gain to
match integrated loudness, with room for peaks. The MP3 contains no added
instruments, EQ, compression or reverb. Use the bank index to compare
the unadjusted output levels.

## Play the panel

Open the program display and type **Highland Mist**. Press Enter, then
**Play phrase**. Try **Moonlit Flute Theme** next and compare how fast
the breath turns into a pitched note. The browser chooses parts by role,
register, envelope and arpeggiator state. For example, a held chord feeds
an active arpeggiator and a single low strike gives a sub impact room to fade.

On the main panel, the first two rows control the two ranks. Play a chord
and move **I / II** to hear each rank in isolation. Lean into one note,
then slide along the ribbon. Release the ribbon to return to the original
pitch. The coloured tone selectors recall the first 22 factory addresses.
[Browser controls and local build instructions](WEB_PORT.md)

The desktop editor keeps its memory lid, two signal paths, performance deck
and rear-panel controls. Look for the fine indexing on the rotary controls,
the switch positions and the key fronts at [compact size](../tests/golden/main-1120x700.png).

## What changed in the bank

Revision **2026.12.19** keeps the order, names, categories and host addresses
of 222 original, 301 curated and 500 Film Scoring programs. A comparison of
the 228 stored parameters per program found 9,082 changed values across
1,021 programs. **Init Patch** and **Init Circuit** kept their previous values.
Recalling a factory program uses the revised settings. The shared instrument
body model also affects saved sounds that use those bodies.

The engine varies the upper partials as a breath, bow or strike develops.
The original and curated banks receive a final pass after the source cards
have been assembled. Scoring voices also get role-specific filters, envelope
timing, register, touch response and room settings. These edits happen when
the bank is built. The audio callback does no preset-name matching.

## Checks and limits

[The bank index](CS80-bank.csv) lists each host index, the corresponding
one-based browser number, the number of changed settings and three measurements
from the [library audit](../tests/LibraryAuditTests.cpp). At 44.1 kHz every
program produced finite audio. The loudest phrase peak was **−3.7 dBFS**.
The loudest 50 ms RMS window per program ranged from **−29.9 to −16.6 dBFS**.
The highest sample peak in the eight-note test was **−0.9 dBFS**.
These are measurements of the test phrases. Playing technique and edits
can change the level.

The [expression tests](../tests/FactoryExpressionTests.cpp) found 1,023
different parameter sets with master volume excluded. They check 18 musical
contrasts. For example, a harder felt-piano strike raised level by 8.48 dB,
the koto scored 9.14 dB above the harp on attack brightness, and the
depth charge fell by 20.75 dB while held. Brightness compares the energy
of sample-to-sample changes with the energy of the sound itself.

For bass choir notes, breath recedes after the initial attack so it
leaves the quieter upper vowel harmonics exposed. The [low choir pitch-bend
test](../tests/LowChoirSpectrumTests.cpp) measured 0.30 dB worst-case
upper-harmonic error after a bend, down from 1.41 dB on the previous bank.
The test compares a bent note to a note started directly at the destination
pitch across 44.1, 48 and 96 kHz.

These checks measure differences between synthesized voices.
The comparison uses no recordings of a vintage CS-80
or of the acoustic instruments suggested by the program names.

## Repeating the audio checks

With a C++20 toolchain and CMake, run the following from the repository root.

```sh
cmake -S . -B build-audio -DCS80_BUILD_PLUGIN=OFF -DCS80_BUILD_TESTS=ON -DCMAKE_BUILD_TYPE=Release
cmake --build build-audio --target cs80_library_audit_tests cs80_factory_expression_tests --parallel
ctest --test-dir build-audio --output-on-failure -R '^cs80_(library_audit|factory_expression)_tests$'
```

Set `CS80_LIBRARY_AUDIT_VERBOSE=1` to print one row per program. For a
focused render, pass two zero-based indices to the audit executable, for
example `--check-range 958 970`. The end index is exclusive.
