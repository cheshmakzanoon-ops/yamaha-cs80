#!/usr/bin/env node
// Exercise the compiled core's session configuration and atomic patch ABI.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.argv.length !== 3) throw new Error('Usage: node web/tests/advanced.mjs <build-directory>');
const directory = resolve(process.argv[2]);
const compiled = await WebAssembly.compile(await readFile(join(directory, 'cs80.wasm')));
const { default: createCS80Module } = await import(pathToFileURL(join(directory, 'cs80.js')).href);
const synth = await createCS80Module({
  instantiateWasm(imports, ready) {
    const instance = new WebAssembly.Instance(compiled, imports);
    ready(instance, compiled);
    return instance.exports;
  },
});
const error = () => synth.UTF8ToString(synth._cs80_web_error());
const ok = (result, context) => assert.equal(result, 1, `${context}: ${error()}`);
const metadata = JSON.parse(synth.UTF8ToString(synth._cs80_web_metadata()));
const layout = metadata.modern;
assert.equal(layout.count, 374);
assert.equal(layout.slots, 16);
assert.equal(layout.msegs, 3);
assert.equal(layout.maxPoints, 32);
assert.equal(synth._cs80_web_modern_size(), layout.count);
assert.equal(synth._cs80_web_tuning_size(), metadata.tuning.count);
assert.equal(metadata.browserFeatures.modernConfig, true);
assert.equal(metadata.browserFeatures.scala, true);
const count = metadata.params.length;
const param = (id) => {
  const definition = metadata.params.find((entry) => entry.id === id);
  assert.ok(definition, `Unknown parameter ${id}`);
  return definition.index;
};
const set = (id, value) => ok(synth._cs80_web_set_param(param(id), value), `Set ${id}`);
const copy = (pointer, size) => Array.from(synth.HEAPF32.subarray(pointer >>> 2, (pointer >>> 2) + size));
const values = () => copy(synth._cs80_web_params(), count);
const modern = () => copy(synth._cs80_web_modern_data(), layout.count);
const tuning = () => copy(synth._cs80_web_tuning_data(), metadata.tuning.count);
const snapshot = () => ({
  values: values(), modern: modern(), tuning: tuning(),
  tempo: synth._cs80_web_tempo(), preset: synth._cs80_web_current_preset(),
  modified: synth._cs80_web_is_modified(), voices: synth._cs80_web_active_voices(),
});
const pointers = [];
function allocate(size) {
  const pointer = synth._malloc(size);
  assert.ok(pointer, 'WASM allocation must succeed');
  pointers.push(pointer);
  return pointer;
}
const paramsPointer = allocate(count * 4);
const modernPointer = allocate(layout.count * 4);
const tuningPointer = allocate(metadata.tuning.count * 4);
const sclPointer = allocate(65536);
const kbmPointer = allocate(65536);
const write = (pointer, data) => synth.HEAPF32.set(data, pointer >>> 2);
const applyModern = (data) => { write(modernPointer, data); return synth._cs80_web_set_modern(modernPointer, data.length); };
const applyTuning = (data) => { write(tuningPointer, data); return synth._cs80_web_set_tuning(tuningPointer, data.length); };
function applyPatch(patch) {
  write(paramsPointer, patch.values);
  write(modernPointer, patch.modern);
  write(tuningPointer, patch.tuning);
  return synth._cs80_web_set_patch(paramsPointer, patch.values.length, modernPointer, patch.modern.length,
    tuningPointer, patch.tuning.length, patch.tempo, patch.preset);
}
function scala(scale, mapping = '') {
  const sclBytes = new TextEncoder().encode(scale);
  const kbmBytes = new TextEncoder().encode(mapping);
  assert.ok(sclBytes.length <= 65536 && kbmBytes.length <= 65536);
  synth.HEAPU8.set(sclBytes, sclPointer);
  synth.HEAPU8.set(kbmBytes, kbmPointer);
  return synth._cs80_web_load_scala(sclPointer, sclBytes.length, kbmBytes.length ? kbmPointer : 0, kbmBytes.length);
}
function render(frames) {
  let energy = 0;
  for (let offset = 0; offset < frames; offset += 128) {
    const block = Math.min(128, frames - offset);
    const pointer = synth._cs80_web_render(block);
    assert.ok(pointer, `Render advanced configuration: ${error()}`);
    assert.notEqual(error(), 'Nonfinite audio was silenced.');
    const output = synth.HEAPF32.subarray(pointer >>> 2, (pointer >>> 2) + block * 2);
    for (const sample of output) {
      assert.ok(Number.isFinite(sample), 'Advanced configuration must render finite audio');
      energy += sample * sample;
    }
  }
  return Math.sqrt(energy / (frames * 2));
}

ok(synth._cs80_web_init(48000), 'Initialize');
const heap = synth.HEAPU8.buffer;
assert.equal(synth._cs80_web_tempo(), 120);
const defaults = modern();
// Published JSON rounds to six decimal places; compare at its precision.
defaults.forEach((value, index) => assert.ok(Math.abs(value - layout.defaults[index]) < 0.000001));
assert.deepEqual(tuning(), [...Array.from({ length: 128 }, (_, note) => note), ...Array(128).fill(1)]);

// Exercise every routing slot and every MSEG, including all 32 legal points.
const configured = [...defaults];
for (let slot = 0; slot < layout.slots; slot++) {
  const offset = layout.slotOffset + slot * layout.slotStride;
  configured[offset] = (slot + 1) % layout.sourceNames.length;
  configured[offset + 1] = slot % layout.sourceNames.length;
  configured[offset + 2] = (slot + 1) % layout.destinationNames.length;
  configured[offset + 3] = slot % layout.targetNames.length;
}
for (let envelope = 0; envelope < layout.msegs; envelope++) {
  const offset = layout.msegOffset + envelope * layout.msegStride;
  configured.fill(0, offset, offset + layout.msegStride);
  configured.splice(offset, 7, 32, 1, 30, envelope, envelope, envelope % 2, (envelope + 1) % 2);
  for (let point = 0; point < 32; point++) {
    const position = offset + 7 + point * 3;
    configured[position] = point * 0.25;
    configured[position + 1] = point % 2;
    configured[position + 2] = (point % 3) - 1;
  }
}
ok(applyModern(configured), 'Import all routes and full-length MSEGs');
assert.deepEqual(modern(), configured);
assert.equal(synth._cs80_web_is_modified(), 1);
set('mod1_amount', 0.25);
ok(synth._cs80_web_note_on(60, 0.8, 1), 'Play with modern configuration');
const configuredRms = render(4096);
assert.ok(configuredRms > 1e-7, 'Routed synth must produce audio');

// A failed edit cannot change the already-playing instrument or any session field.
const acceptedModern = snapshot();
const badModernEdits = [
  [0, 2], [1, 0.5], [1, layout.sourceNames.length], [3, layout.destinationNames.length], [4, 3],
  [layout.msegOffset, 1], [layout.msegOffset, 33], [layout.msegOffset + 1, 32],
  [layout.msegOffset + 2, 0], [layout.msegOffset + 3, 3], [layout.msegOffset + 4, -1],
  [layout.msegOffset + 5, 0.5], [layout.msegOffset + 6, 2],
  [layout.msegOffset + 7, 0.25], [layout.msegOffset + 10, -0.25],
  [layout.msegOffset + 7 + 31 * 3, 65], [layout.msegOffset + 8, -0.01],
  [layout.msegOffset + 8, 1.01], [layout.msegOffset + 9, -1.01],
  [layout.count - 1, Number.NaN],
];
for (const [index, value] of badModernEdits) {
  const invalid = [...configured];
  invalid[index] = value;
  assert.equal(applyModern(invalid), 0, `Reject invalid modern entry ${index}`);
  assert.deepEqual(snapshot(), acceptedModern, 'Rejected modern edits must preserve live state');
}
assert.equal(synth._cs80_web_set_modern(0, layout.count), 0);
assert.equal(synth._cs80_web_set_modern(modernPointer, layout.count - 1), 0);
assert.deepEqual(snapshot(), acceptedModern);
ok(synth._cs80_web_load_preset(0), 'Recall while preserving session configuration');
assert.deepEqual(modern(), configured, 'Factory recall must retain session routing and MSEGs');
ok(synth._cs80_web_reset_modern(), 'Reset modern session');
assert.deepEqual(modern(), defaults);

// Tuning table import is independent of source selection and retains unmapped keys.
const customTuning = tuning();
customTuning[69] = 69.25;
customTuning[128 + 70] = 0;
const modeBefore = synth._cs80_web_get_param(param('tuning_mode'));
ok(applyTuning(customTuning), 'Import fractional tuning');
assert.deepEqual(tuning(), customTuning);
assert.equal(synth._cs80_web_get_param(param('tuning_mode')), modeBefore);
const acceptedTuning = snapshot();
for (const [index, value] of [[69, Infinity], [69, Number.NaN], [69, 100000], [69, -100000], [200, 0.5], [200, -1], [200, 2]]) {
  const invalid = [...customTuning];
  invalid[index] = value;
  assert.equal(applyTuning(invalid), 0);
  assert.deepEqual(snapshot(), acceptedTuning, 'Rejected tuning must preserve complete live state');
}
assert.equal(synth._cs80_web_set_tuning(0, 256), 0);
assert.equal(synth._cs80_web_set_tuning(tuningPointer, 255), 0);
assert.deepEqual(snapshot(), acceptedTuning);

// Exact native Scala parser: 19 equal divisions retain middle C and advance by 12/19 semitones.
const nineteen = `! Web port regression fixture\n19 equal divisions\n19\n${Array.from({ length: 19 }, (_, index) => ((index + 1) * 1200 / 19).toFixed(9)).join('\n')}\n`;
ok(scala(nineteen), 'Load 19 EDO Scala scale');
assert.equal(synth._cs80_web_get_param(param('tuning_mode')), 1);
const edo = tuning();
for (const note of [0, 60, 61, 69, 79, 127]) {
  assert.ok(Math.abs(edo[note] - (60 + (note - 60) * 12 / 19)) < 0.00003, `19 EDO pitch at ${note}`);
  assert.equal(edo[128 + note], 1);
}
const mapping = '2\n0\n127\n60\n60\n261.625565\n19\n0\nx\n';
ok(scala(nineteen, mapping), 'Load Scala keyboard mapping with unmapped keys');
const mapped = tuning();
assert.equal(mapped[128 + 60], 1);
assert.equal(mapped[128 + 61], 0);
assert.equal(mapped[128 + 62], 1);
assert.ok(Math.abs(mapped[62] - 72) < 0.00003, 'Two-key mapping repeats at the scale period');
synth._cs80_web_panic();
ok(synth._cs80_web_note_on(61, 0.8, 1), 'Unmapped key is a valid ignored note');
assert.equal(synth._cs80_web_active_voices(), 0, 'Unmapped Scala key cannot allocate a voice');
ok(synth._cs80_web_note_on(60, 0.8, 1), 'Mapped key');
assert.equal(synth._cs80_web_active_voices(), 1);
assert.ok(render(2048) > 1e-7);
const acceptedScala = snapshot();
for (const [scale, keyboard] of [['invalid', ''], [nineteen, 'invalid'], ['Missing intervals\n19\n100.0\n', '']]) {
  assert.equal(scala(scale, keyboard), 0, 'Reject malformed Scala/KBM');
  assert.deepEqual(snapshot(), acceptedScala, 'Scala parse failure must preserve all state');
}
for (const args of [[0, 1, 0, 0], [sclPointer, 0, 0, 0], [sclPointer, 65537, 0, 0], [sclPointer, 1, 0, 1], [sclPointer, 1, kbmPointer, 65537]]) {
  assert.equal(synth._cs80_web_load_scala(...args), 0);
  assert.deepEqual(snapshot(), acceptedScala);
}

// All five domains are one transaction; late failures cannot partially import a patch.
ok(synth._cs80_web_set_tempo(137.5), 'Set fractional tempo');
const beforePatch = snapshot();
const candidate = structuredClone(beforePatch);
candidate.values[param('master_tune')] = 0.45;
candidate.values[param('voice_mode')] = 1;
candidate.modern = [...configured];
candidate.tuning[69] = 69.125;
candidate.tempo = 91.25;
candidate.preset = -1;
const corruptions = [
  (patch) => { patch.values[count - 1] = Number.NaN; },
  (patch) => { patch.values.pop(); },
  (patch) => { patch.modern[3] = 999; },
  (patch) => { patch.modern.pop(); },
  (patch) => { patch.tuning[128] = 0.5; },
  (patch) => { patch.tuning.pop(); },
  (patch) => { patch.tempo = 401; },
  (patch) => { patch.tempo = Number.NaN; },
  (patch) => { patch.preset = metadata.presets.length; },
  (patch) => { patch.preset = -2; },
];
for (const corrupt of corruptions) {
  const invalid = structuredClone(candidate);
  corrupt(invalid);
  assert.equal(applyPatch(invalid), 0);
  assert.deepEqual(snapshot(), beforePatch, 'Rejected full patches cannot change live state');
}
ok(applyPatch(candidate), 'Apply complete custom patch');
assert.deepEqual(values(), candidate.values.map(Math.fround));
assert.deepEqual(modern(), candidate.modern);
assert.deepEqual(tuning(), candidate.tuning.map(Math.fround));
assert.equal(synth._cs80_web_tempo(), candidate.tempo);
assert.equal(synth._cs80_web_current_preset(), -1);
assert.equal(synth._cs80_web_is_modified(), 1);
// Session data and tempo survive ordinary sound recall, just as on the native host.
ok(synth._cs80_web_load_preset(222), 'Recall after a custom patch');
assert.deepEqual(modern(), candidate.modern);
assert.deepEqual(tuning(), candidate.tuning.map(Math.fround));
assert.equal(synth._cs80_web_tempo(), candidate.tempo);
ok(applyPatch(beforePatch), 'Restore original whole patch');
assert.deepEqual(values(), beforePatch.values);
assert.deepEqual(modern(), beforePatch.modern);
assert.deepEqual(tuning(), beforePatch.tuning);
assert.equal(synth._cs80_web_tempo(), beforePatch.tempo);
assert.equal(synth._cs80_web_current_preset(), beforePatch.preset);
assert.equal(synth.HEAPU8.buffer, heap, 'Advanced edits and rendering cannot replace fixed WASM memory');
synth._cs80_web_panic();
for (const pointer of pointers) synth._free(pointer);
synth._cs80_web_shutdown();
process.stdout.write(`${JSON.stringify({ result: 'PASS', modernFloats: layout.count, routes: layout.slots, envelopes: layout.msegs, maximumEnvelopePoints: layout.maxPoints, tuningFloats: metadata.tuning.count, scala: '19 EDO and KBM unmapped keys', atomicPatch: true, configuredRms }, null, 2)}\n`);
