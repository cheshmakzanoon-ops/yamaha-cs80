#!/usr/bin/env node
// Exercise the compiled production circuit engine, not a JS oscillator double.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

if (process.argv.length !== 3) throw new Error('Usage: node web/tests/smoke.mjs <build-directory>');
const directory = resolve(process.argv[2]);
const bytes = await readFile(join(directory, 'cs80.wasm'));
const compiled = await WebAssembly.compile(bytes);
const { default: createCS80Module } = await import(pathToFileURL(join(directory, 'cs80.js')).href);
const synth = await createCS80Module({
  instantiateWasm(imports, ready) {
    const instance = new WebAssembly.Instance(compiled, imports);
    ready(instance, compiled);
    return instance.exports;
  },
  printErr: (message) => process.stderr.write(`${message}\n`),
});

const error = () => synth.UTF8ToString(synth._cs80_web_error());
const ok = (result, context) => assert.equal(result, 1, `${context}: ${error()}`);
const snapshot = () => Array.from(synth.HEAPF32.subarray(synth._cs80_web_params() >>> 2, (synth._cs80_web_params() >>> 2) + count));
const metadata = JSON.parse(synth.UTF8ToString(synth._cs80_web_metadata()));
const catalog = JSON.parse(await readFile(join(directory, 'metadata.json'), 'utf8'));
// Compare the full published catalog, including its offline slider positions,
// against the same WASM factory vectors that will be used on first recall.
assert.equal(synth._cs80_web_factory_values(-1), 0);
assert.equal(synth._cs80_web_factory_values(metadata.presets.length), 0);
for (const preset of metadata.presets) {
  const ptr = synth._cs80_web_factory_values(preset.index);
  assert.ok(ptr);
  preset.panel = Array.from(synth.HEAPF32.subarray(ptr >>> 2, (ptr >>> 2) + metadata.params.length),
    value => Number(value.toPrecision(6)));
}
assert.deepEqual(catalog, metadata, 'Published catalog must match this compiled WASM');
assert.equal(metadata.schema, 1);
assert.equal(metadata.params.length, 228);
assert.equal(metadata.presets.length, 1023);
assert.equal(metadata.defaultPreset, 222);
assert.equal(new Set(metadata.params.map((p) => p.id)).size, metadata.params.length);
assert.equal(synth._cs80_web_param_count(), metadata.params.length);
assert.equal(synth._cs80_web_preset_count(), metadata.presets.length);
assert.equal(synth._cs80_web_max_frames(), metadata.maxFrames);
assert.equal(metadata.presets.filter((p) => p.library === 'Film Scoring').length, 500);
for (const [index, definition] of metadata.params.entries()) {
  assert.equal(definition.index, index);
  assert.ok(Number.isFinite(definition.min) && Number.isFinite(definition.max) && definition.min < definition.max);
  assert.ok(Number.isFinite(definition.default) && definition.default >= definition.min && definition.default <= definition.max);
  assert.ok(typeof definition.id === 'string' && definition.id.length > 0);
}
for (const [index, preset] of metadata.presets.entries()) {
  assert.equal(preset.index, index);
  assert.ok(preset.name && typeof preset.category === 'string' && Array.isArray(preset.tags));
}

const count = metadata.params.length;
const param = (id) => {
  const definition = metadata.params.find((p) => p.id === id);
  assert.ok(definition, `Unknown parameter ${id}`);
  return definition.index;
};
const set = (id, value) => ok(synth._cs80_web_set_param(param(id), value), `Set ${id}`);
const heap = synth.HEAPU8.buffer;
assert.ok(!(typeof SharedArrayBuffer !== 'undefined' && heap instanceof SharedArrayBuffer), 'Pages build must not require SharedArrayBuffer');
const importPointer = synth._malloc(count * 4);
assert.ok(importPointer);

// Rendering before initialization and invalid rates must fail cleanly.
assert.equal(synth._cs80_web_render(128), 0);
assert.equal(synth._cs80_web_init(Number.NaN), 0);
assert.equal(synth._cs80_web_init(7999), 0);
ok(synth._cs80_web_init(48000), 'Initialize at 48 kHz');
assert.equal(synth._cs80_web_current_preset(), metadata.defaultPreset);
assert.equal(synth._cs80_web_is_modified(), 0);
assert.ok(synth._cs80_web_latency_samples() > 0);
assert.equal(synth._cs80_web_get_param(param('source_performance')), 1);
assert.equal(synth._cs80_web_get_param(param('parity_mode')), 0);

assert.equal(synth._cs80_web_ribbon(Number.NaN), 0);
assert.equal(synth._cs80_web_ribbon(1.1), 0);
ok(synth._cs80_web_ribbon(-0.5), 'Momentary bend');
ok(synth._cs80_web_ribbon(0), 'Ribbon returns to unison');
assert.equal(synth._cs80_web_is_modified(), 0, 'Ribbon gestures must not dirty a patch');

function render(frames, blockSize = 128) {
  let leftEnergy = 0;
  let rightEnergy = 0;
  let peak = 0;
  for (let rendered = 0; rendered < frames;) {
    const block = Math.min(blockSize, frames - rendered);
    const pointer = synth._cs80_web_render(block);
    assert.ok(pointer, `Render ${block}: ${error()}`);
    assert.notEqual(error(), 'Nonfinite audio was silenced.', 'The bridge must not need to sanitize exceptional DSP output');
    const start = pointer >>> 2;
    for (let sample = 0; sample < block; sample++) {
      const left = synth.HEAPF32[start + sample * 2];
      const right = synth.HEAPF32[start + sample * 2 + 1];
      assert.ok(Number.isFinite(left) && Number.isFinite(right), 'All stereo output must be finite');
      leftEnergy += left * left;
      rightEnergy += right * right;
      peak = Math.max(peak, Math.abs(left), Math.abs(right));
    }
    rendered += block;
  }
  assert.equal(synth.HEAPU8.buffer, heap, 'Audio must not grow or replace WASM memory');
  return { leftRms: Math.sqrt(leftEnergy / frames), rightRms: Math.sqrt(rightEnergy / frames), peak };
}

const renders = [];
for (const index of [0, 222, 523, 1022]) {
  synth._cs80_web_panic();
  ok(synth._cs80_web_load_preset(index), `Recall preset ${index}`);
  assert.equal(synth._cs80_web_current_preset(), index);
  assert.equal(synth._cs80_web_is_modified(), 0);
  ok(synth._cs80_web_note_on(60, 0.8, 1), 'Note on');
  const result = render(16384);
  assert.ok(result.leftRms > 1e-7 && result.rightRms > 1e-7, `Preset ${index} must synthesize audible stereo`);
  ok(synth._cs80_web_note_off(60, 1), 'Note off');
  render(1024, 251); // Vary block sizes; rendering is not tied to 128 frames.
  renders.push({ preset: index, name: metadata.presets[index].name, ...result });
}

// Bad requests must preserve the currently accepted sound and patch.
const beforeInvalid = snapshot();
const previousPreset = synth._cs80_web_current_preset();
for (const index of [-1, metadata.presets.length]) assert.equal(synth._cs80_web_load_preset(index), 0);
assert.equal(synth._cs80_web_current_preset(), previousPreset);
for (const frames of [-1, 0, metadata.maxFrames + 1]) assert.equal(synth._cs80_web_render(frames), 0);
for (const index of [-1, count]) {
  assert.equal(synth._cs80_web_set_param(index, 0.5), 0);
  assert.ok(Number.isNaN(synth._cs80_web_get_param(index)));
}
for (const value of [Number.NaN, Infinity, -Infinity]) assert.equal(synth._cs80_web_set_param(0, value), 0);
assert.deepEqual(snapshot(), beforeInvalid);
assert.equal(synth._cs80_web_note_on(-1, 0.7, 1), 0);
assert.equal(synth._cs80_web_note_on(128, 0.7, 1), 0);
assert.equal(synth._cs80_web_note_on(60, Number.NaN, 1), 0);
assert.equal(synth._cs80_web_note_on(60, 0.7, 0), 0);
assert.equal(synth._cs80_web_note_off(60, 17), 0);

// A partial import may not change earlier parameters before a later NaN fails.
const poisoned = [...beforeInvalid];
poisoned[0] = metadata.params[0].max;
poisoned[count - 1] = Number.NaN;
synth.HEAPF32.set(poisoned, importPointer >>> 2);
assert.equal(synth._cs80_web_set_params(importPointer, count), 0);
assert.equal(synth._cs80_web_set_params(importPointer, count - 1), 0);
assert.equal(synth._cs80_web_set_params(0, count), 0);
assert.deepEqual(snapshot(), beforeInvalid, 'Rejected snapshots must be transactional');

// Exercise both range endpoints for every published parameter in two complete
// transactions. Locked product policy remains circuit=on and pure=off.
for (const edge of ['min', 'max']) {
  const values = metadata.params.map((p) => p[edge] + (edge === 'min' ? -1000 : 1000));
  synth.HEAPF32.set(values, importPointer >>> 2);
  ok(synth._cs80_web_set_params(importPointer, count), `Clamp all parameter ${edge} values`);
  for (const definition of metadata.params) {
    const expected = definition.readOnly ? definition.default : definition[edge];
    assert.equal(synth._cs80_web_get_param(definition.index), Math.fround(expected), `${definition.id} ${edge} clamp`);
  }
}
synth.HEAPF32.set(beforeInvalid, importPointer >>> 2);
ok(synth._cs80_web_set_params(importPointer, count), 'Restore snapshot');
assert.deepEqual(snapshot(), beforeInvalid);
assert.equal(synth._cs80_web_is_modified(), 1);

// MIDI bank addressing is the desktop ABI: bank 0 curated, 1 original,
// 2 film scoring, with 128-entry pages selected by bank LSB.
const midi = (status, data1 = 0, data2 = 0) => ok(synth._cs80_web_midi(status, data1, data2), `MIDI ${status.toString(16)} ${data1} ${data2}`);
set('mpe_on', 0);
for (const [msb, lsb, program, expected] of [[0, 0, 0, 222], [1, 1, 0, 128], [2, 3, 115, 1022]]) {
  midi(0xb0, 0, msb);
  midi(0xb0, 32, lsb);
  midi(0xc0, program);
  assert.equal(synth._cs80_web_current_preset(), expected);
}
midi(0xc1, 115); // The native product shares one bank across accepted channels.
assert.equal(synth._cs80_web_current_preset(), 1022);
assert.equal(synth._cs80_web_midi(0xc0, 127, 0), 0, 'Unused address at end of film bank is rejected');
assert.equal(synth._cs80_web_current_preset(), 1022);
midi(0xb0, 0, 1);
midi(0xb0, 32, 1);
midi(0xc1, 5);
assert.equal(synth._cs80_web_current_preset(), 133, 'A bank selected on channel 1 applies to channel 2');

// These scenarios mirror the native MPE program-routing contract. Role changes
// caused by an immediately preceding MCM must affect the following event.
const mcm = (channel, members) => {
  for (const [cc, value] of [[101, 0], [100, 6], [6, members]]) midi(0xb0 | (channel - 1), cc, value);
};
const layout = (lower, upper, enabled = true) => {
  set('mpe_on', 0);
  midi(0xb0, 0, 0);
  midi(0xb0, 32, 0);
  set('mpe_on', 1);
  mcm(1, 0);
  mcm(16, 0);
  mcm(1, lower);
  mcm(16, upper);
  set('mpe_on', enabled ? 1 : 0);
};
for (const [name, channel, lower, upper, enabled, allowed] of [
  ['lower manager', 1, 2, 2, true, true],
  ['upper manager', 16, 2, 2, true, true],
  ['lower member', 2, 2, 2, true, false],
  ['upper member', 15, 2, 2, true, false],
  ['channel 1 upper member', 1, 0, 15, true, false],
  ['channel 16 lower member', 16, 15, 0, true, false],
  ['unassigned gap', 8, 2, 2, true, false],
  ['channel 1 fallback', 1, 0, 2, true, true],
  ['inactive channel 16', 16, 2, 0, true, false],
  ['zero-zone channel 1', 1, 0, 0, true, true],
  ['zero-zone other', 8, 0, 0, true, false],
  ['MPE off member', 15, 2, 2, false, true],
]) {
  ok(synth._cs80_web_load_preset(222), `Reset sound for ${name}`);
  layout(lower, upper, enabled);
  set('detune', 17);
  const edited = snapshot();
  midi(0xc0 | (channel - 1), 7);
  assert.equal(synth._cs80_web_current_preset(), allowed ? 229 : 222, `${name} program admission`);
  if (!allowed) assert.deepEqual(snapshot(), edited, `${name} rejected recall preserves edits`);
  for (const controller of [0, 32]) {
    layout(lower, upper, enabled);
    midi(0xb0 | (channel - 1), controller, 1);
    const manager = lower ? 1 : upper ? 16 : 1;
    midi(0xc0 | (manager - 1), 7);
    assert.equal(synth._cs80_web_current_preset(), !allowed ? 229 : controller === 0 ? 7 : 357,
      `${name} bank ${controller} admission`);
  }
}
for (const bankManager of [1, 16]) {
  layout(2, 2);
  midi(0xb0 | (bankManager - 1), 0, 1);
  midi(0xb0 | (bankManager - 1), 32, 1);
  midi(0xc0 | (16 - bankManager), 5);
  assert.equal(synth._cs80_web_current_preset(), 133, 'Both MPE managers share the selected bank');
}

// Factory buttons and MIDI programs preserve physical setup; full parameter
// restoration must still be able to restore those same fields explicitly.
const priorSetup = snapshot();
const setupIds = ['kas_scan_timing', 'velocity_curve', 'pressure_curve', 'pressure_threshold',
  'ribbon_cc_enable', 'ribbon_cc', 'tuning_mode', 'footswitch_plugged', 'footswitch_pressed',
  'foot_mode', 'output_level', 'oversampling', 'output_jack', 'drift_model'];
const setupValues = new Map(setupIds.map((id) => {
  const definition = metadata.params[param(id)];
  const value = definition.default === definition.max ? definition.min : definition.max;
  set(id, value);
  return [id, Math.fround(value)];
}));
ok(synth._cs80_web_load_preset(0), 'Factory recall with physical setup');
for (const [id, value] of setupValues) assert.equal(synth._cs80_web_get_param(param(id)), value, `${id} survives factory recall`);
set('mpe_on', 0);
midi(0xb0, 0, 0);
midi(0xb0, 32, 0);
midi(0xc0, 9);
for (const [id, value] of setupValues) assert.equal(synth._cs80_web_get_param(param(id)), value, `${id} survives MIDI program recall`);
synth.HEAPF32.set(priorSetup, importPointer >>> 2);
ok(synth._cs80_web_set_params(importPointer, count), 'Restore complete setup explicitly');
assert.deepEqual(snapshot(), priorSetup, 'Full state restore replaces setup fields');
set('mpe_on', 0);
for (const args of [[0xf0, 0, 0], [0x7f, 0, 0], [0x90, 128, 64], [0xb0, 1, -1]]) assert.equal(synth._cs80_web_midi(...args), 0);
synth._cs80_web_panic();
midi(0xb0, 88, 64);
midi(0x90, 60, 100);
midi(0xb0, 1, 70);
midi(0xa0, 60, 90);
midi(0xd0, 80);
midi(0xe0, 0, 96);
assert.ok(render(2048).peak > 1e-7);
midi(0xe0, 0, 64);
midi(0x90, 60, 0); // MIDI velocity zero is a note-off.
midi(0xb0, 121, 0);

// Sixteen-voice mode must route to both native engines, not merely expose the
// parameter while silently retaining eight voices.
synth._cs80_web_panic();
ok(synth._cs80_web_load_preset(metadata.defaultPreset), 'Restore default preset');
set('voice_mode', 1);
for (let note = 48; note < 64; note++) ok(synth._cs80_web_note_on(note, 0.65, 1), `16 voice note ${note}`);
assert.equal(synth._cs80_web_active_voices(), 16);
assert.ok(render(2048).peak > 1e-7);
for (let note = 48; note < 64; note++) ok(synth._cs80_web_note_off(note, 1), `16 voice release ${note}`);
synth._cs80_web_panic();
assert.equal(synth._cs80_web_active_voices(), 0, 'Panic must clear both engines');

// Prove released notes really retire in a deliberately short, effects-free
// patch rather than asserting silence for a factory patch with a long tail.
ok(synth._cs80_web_load_preset(522), 'Load Init Circuit for release check');
for (const [id, value] of [['voice_mode', 0], ['ch1_v_a', 0.001], ['ch2_v_a', 0.001], ['ch1_v_r', 0.005], ['ch2_v_r', 0.005], ['key_release', 0], ['master_sustain', 0], ['fx_master_bypass', 1], ['analog_noise', 0], ['chorus_on', 0]]) set(id, value);
ok(synth._cs80_web_note_on(60, 0.8, 1), 'Short envelope note on');
const held = render(4096);
ok(synth._cs80_web_note_off(60, 1), 'Short envelope note off');
render(48000);
const released = render(2048);
assert.equal(synth._cs80_web_active_voices(), 0, 'Short released note must retire');
assert.ok(released.leftRms < held.leftRms * 0.1, 'Release must audibly reduce note energy');

ok(synth._cs80_web_set_tempo(90), 'Set tempo');
assert.equal(synth._cs80_web_set_tempo(Number.NaN), 0);
assert.equal(synth._cs80_web_set_tempo(401), 0);
ok(synth._cs80_web_set_transport(120, 1, 0), 'Set running transport');
assert.equal(synth._cs80_web_set_transport(120, 2, 0), 0);
assert.equal(synth._cs80_web_set_transport(120, 1, Infinity), 0);
assert.equal(synth._cs80_web_sysex(0, 2), 0);

// An ordinary 44.1 kHz device uses the same fixed, non-shared module memory.
synth._cs80_web_shutdown();
assert.equal(synth._cs80_web_active_voices(), 0);
assert.equal(synth._cs80_web_render(128), 0);
ok(synth._cs80_web_init(44100), 'Initialize at 44.1 kHz');
ok(synth._cs80_web_note_on(67, 0.8, 1), '44.1 kHz note');
assert.ok(render(4096).peak > 1e-7);
synth._cs80_web_panic();
assert.equal(synth._cs80_web_active_voices(), 0);
assert.equal(synth.HEAPU8.buffer, heap);
synth._free(importPointer);
synth._cs80_web_shutdown();

process.stdout.write(`${JSON.stringify({ result: 'PASS', presets: metadata.presets.length, parameters: count, fixedMemoryMiB: heap.byteLength / 1024 / 1024, rates: [48000, 44100], renders }, null, 2)}\n`);
