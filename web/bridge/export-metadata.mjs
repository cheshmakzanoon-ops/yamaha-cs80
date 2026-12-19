#!/usr/bin/env node
// Generate the browser catalog from the compiled engine itself. This deliberately
// does not initialize audio or construct either realtime Engine instance.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const directory = process.argv[2];
if (!directory || process.argv.length !== 3) {
  throw new Error('Usage: node web/bridge/export-metadata.mjs <build-directory>');
}
const root = resolve(directory);
const { default: createCS80Module } = await import(pathToFileURL(join(root, 'cs80.js')).href);
const binary = await readFile(join(root, 'cs80.wasm'));
const compiled = await WebAssembly.compile(binary);
const module = await createCS80Module({
  instantiateWasm(imports, ready) {
    const instance = new WebAssembly.Instance(compiled, imports);
    ready(instance, compiled);
    return instance.exports;
  },
  printErr: message => process.stderr.write(`${message}\n`),
});
const pointer = module._cs80_web_metadata();
if (!pointer) throw new Error('The compiled core returned no catalog');
const metadata = JSON.parse(module.UTF8ToString(pointer));
if (!Array.isArray(metadata.params) || !metadata.params.length
    || !Array.isArray(metadata.presets) || !metadata.presets.length) {
  throw new Error('The core catalog must contain parameter and preset arrays');
}
const ids = new Set();
for (const [index, parameter] of metadata.params.entries()) {
  if (parameter.index !== index || typeof parameter.id !== 'string' || ids.has(parameter.id)
      || !Number.isFinite(parameter.min) || !Number.isFinite(parameter.max)
      || !Number.isFinite(parameter.default) || parameter.min >= parameter.max) {
    throw new Error(`Invalid parameter metadata at index ${index}`);
  }
  ids.add(parameter.id);
}
for (const [index, preset] of metadata.presets.entries()) {
  if (preset.index !== index || typeof preset.name !== 'string' || !preset.name
      || typeof preset.category !== 'string') {
    throw new Error(`Invalid preset metadata at index ${index}`);
  }
  // Only the static page needs these values. Do not parse a second copy in
  // the audio worklet or construct any engines to draw the unpowered panel.
  const base = module._cs80_web_factory_values(index) >>> 2;
  if (!base) throw new Error('Missing factory card');
  preset.panel = metadata.params.map(({ index: i }) => Number(module.HEAPF32[base + i].toPrecision(6)));
}
if (!Number.isInteger(metadata.defaultPreset) || !metadata.presets[metadata.defaultPreset]) {
  throw new Error('The default preset is missing from the compiled catalog');
}
await writeFile(join(root, 'metadata.json'), `${JSON.stringify(metadata)}\n`);
process.stdout.write(`Exported ${metadata.presets.length} presets and ${metadata.params.length} parameters\n`);
