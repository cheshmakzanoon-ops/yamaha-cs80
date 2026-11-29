#!/usr/bin/env node
// File-level compatibility checks complement the compiled engine's semantic
// validators; no AudioContext or synthetic DSP implementation is involved.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { encodePatch, decodePatch } from '../patch-format.js';

if (process.argv.length !== 3) throw new Error('Usage: node web/tests/patch-format.mjs <build-directory>');
const metadata = JSON.parse(await readFile(join(resolve(process.argv[2]), 'metadata.json'), 'utf8'));
const snapshot = {
  preset: metadata.defaultPreset,
  values: metadata.params.map((definition) => Math.fround(definition.default)),
  modern: metadata.modern.defaults.slice(),
  tuning: Array.from({ length: metadata.tuning.count }, (_, i) => i < 128 ? i + 0.125 : 1),
  tempo: 137.25,
};
snapshot.modern[metadata.modern.slotOffset] = 1;
snapshot.tuning[128 + 7] = 0;
const exported = encodePatch(snapshot, metadata, 0.37);
const read = () => JSON.parse(JSON.stringify(exported));
const decoded = decodePatch(read(), metadata);
assert.equal(exported.format, 'cs80-web-patch');
assert.equal(exported.version, 2);
assert.equal(exported.libraryRevision, metadata.revision);
assert.equal(exported.name, metadata.presets[snapshot.preset].name);
assert.deepEqual(decoded, { ...snapshot, outputGain: 0.37 });
assert.equal(Object.keys(exported.values).length, metadata.params.length);

// Neither direction lends mutable vectors to the caller.
assert.notEqual(exported.modern, snapshot.modern);
assert.notEqual(exported.tuning, snapshot.tuning);
const input = read();
const independent = decodePatch(input, metadata);
independent.modern[1] = 99;
independent.tuning[1] = 99;
independent.values[1] = 99;
assert.notEqual(input.modern[1], 99);
assert.notEqual(input.tuning[1], 99);
assert.notEqual(input.values[metadata.params[1].id], 99);

// ID-based parameter storage survives metadata enumeration order changes.
const reordered = { ...metadata, params: [...metadata.params].reverse() };
const reversed = decodePatch(read(), reordered);
assert.deepEqual(reversed.values, [...snapshot.values].reverse());

const custom = encodePatch({ ...snapshot, preset: -1 }, metadata, 0);
assert.equal(custom.name, 'Custom patch');
assert.equal(decodePatch(custom, metadata).preset, -1);
assert.equal(decodePatch(custom, metadata).outputGain, 0);
for (const preset of [0, metadata.presets.length - 1]) {
  assert.equal(decodePatch({ ...read(), preset }, metadata).preset, preset);
}
for (const tempo of [20, 400]) assert.equal(decodePatch({ ...read(), tempo }, metadata).tempo, tempo);
for (const outputGain of [0, 1]) assert.equal(decodePatch({ ...read(), outputGain }, metadata).outputGain, outputGain);
const noGain = read();
delete noGain.outputGain;
assert.equal(decodePatch(noGain, metadata).outputGain, undefined);

// V1 saved only scalar parameters. Its explicit upgrade is default routing,
// equal temperament, and 120 BPM, independent of malformed unused V2 fields.
const legacy = { ...read(), version: 1, modern: null, tuning: null, tempo: -1 };
delete legacy.preset;
const upgraded = decodePatch(legacy, metadata);
assert.deepEqual(upgraded.values, snapshot.values);
assert.deepEqual(upgraded.modern, metadata.modern.defaults);
assert.deepEqual(upgraded.tuning, Array.from({ length: 256 }, (_, i) => i < 128 ? i : 1));
assert.equal(upgraded.tempo, 120);
assert.equal(upgraded.preset, -1);
upgraded.modern[1] = 99;
assert.notEqual(metadata.modern.defaults[1], 99);

function rejects(change, expression) {
  const patch = read();
  change(patch);
  assert.throws(() => decodePatch(patch, metadata), expression);
}
for (const value of [null, undefined, false, 'patch', [], {}]) {
  assert.throws(() => decodePatch(value, metadata), /Choose a CS-80 browser patch/);
}
for (const version of [0, 3, '2', null]) rejects((patch) => { patch.version = version; }, /Choose a CS-80 browser patch/);
rejects((patch) => { patch.format = 'native-vst-state'; }, /Choose a CS-80 browser patch/);
for (const values of [null, [], 'parameters', 123]) rejects((patch) => { patch.values = values; }, /Choose a CS-80 browser patch/);
const parameterId = metadata.params[0].id;
rejects((patch) => { delete patch.values[parameterId]; }, /Missing or invalid parameter/);
for (const value of [null, '0', NaN, Infinity, -Infinity, Number.MAX_VALUE, {}, []]) {
  rejects((patch) => { patch.values[parameterId] = value; }, /Missing or invalid parameter/);
}
for (const preset of [-2, metadata.presets.length, 0.5, '0', Infinity, NaN]) {
  rejects((patch) => { patch.preset = preset; }, /Invalid factory preset reference/);
}
for (const outputGain of [-0.001, 1.001, null, '0', Infinity, NaN]) {
  rejects((patch) => { patch.outputGain = outputGain; }, /Playback volume/);
}
for (const tempo of [19.999, 400.001, null, undefined, '120', Infinity, NaN]) {
  rejects((patch) => { patch.tempo = tempo; }, /Tempo must be between/);
}
for (const field of ['modern', 'tuning']) {
  for (const value of [undefined, null, {}, 'values', [], [0]]) {
    rejects((patch) => { patch[field] = value; }, /expected .* finite numbers/);
  }
  rejects((patch) => { patch[field].push(0); }, /expected .* finite numbers/);
  for (const value of [null, '0', NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
    rejects((patch) => { patch[field][3] = value; }, /expected .* finite numbers/);
  }
  // A missing JSON vector entry is null after transport, and must be rejected.
  rejects((patch) => { patch[field] = JSON.parse(JSON.stringify(patch[field].map((value, index) => index === 3 ? undefined : value))); }, /expected .* finite numbers/);
}

console.log('PASS browser patch V2 roundtrip, V1 upgrade, identity, copy ownership, and malformed/overflowing file data');
