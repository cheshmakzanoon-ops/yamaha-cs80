// Validate the entire published catalog. Exercise the two pressure-only voices
// through the actual worklet against the production WebAssembly module.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { audition } from '../phrases.js';

const build = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') : new URL('../dist/', import.meta.url);
const { params, presets } = JSON.parse(await readFile(new URL('metadata.json', build), 'utf8'));
assert.deepEqual([54, 56, 69, 82, 112].map((i) => params[i].id),
  ['arp_on', 'arp_rate', 'ch1_feet', 'ch1_v_a', 'ch2_v_a']);
const start = 11.125;
for (const patch of [...presets, undefined]) {
  const name = patch?.name ?? 'Custom patch';
  const { events, duration } = audition(patch, start);
  assert.ok(events.length > 0 && events.length <= 512, name);
  assert.equal(events[0].time, start, name);
  assert.ok(duration >= 3 && duration < 12, name);
  const held = new Map();
  let previous = start;
  let longest = 0;
  let voices = 0;
  for (const event of events) {
    const { note, kind, time } = event;
    assert.ok(Number.isInteger(note) && note >= 24 && note <= 84, name);
    assert.ok(time >= previous && time < start + duration, name);
    previous = time;
    if (kind === 'on') {
      assert.ok(!held.has(note) && event.velocity > 0 && event.velocity <= 1, name);
      held.set(note, time);
      voices = Math.max(voices, held.size);
    } else {
      assert.ok(held.has(note) && time > held.get(note), name);
      if (kind === 'off') {
        longest = Math.max(longest, time - held.get(note));
        held.delete(note);
      } else {
        assert.equal(kind, 'pressure', name);
        assert.ok(event.pressure >= 0 && event.pressure <= 1, name);
      }
    }
  }
  assert.equal(held.size, 0, name);
  assert.ok(voices <= 8, name);
  if (patch?.panel[54]) {
    assert.ok(voices >= 2 && longest > 1.75, name);
  } else if (patch?.category === 'Bass') {
    assert.ok(events[0].note < 48 && voices === 1, name);
  } else if (patch?.tags.includes('pulses-ostinatos')) {
    assert.ok(events.filter((event) => event.kind === 'on').length >= 8, name);
  } else if (patch?.tags.includes('drones-subscapes') || patch?.tags.includes('pads-atmospheres')) {
    assert.ok(longest > 4, name);
  }
  if (patch) assert.ok(longest >= Math.max(patch.panel[82], patch.panel[112]), name + ' should reach its attack peak');
}

const wasmModule = await WebAssembly.compile(await readFile(new URL('cs80.wasm', build)));
const { default: createCS80Module } = await import(new URL('cs80.js', build));
const processorSource = (await readFile(new URL('../audio-worklet.js', import.meta.url), 'utf8'))
  .replace(/^import createCS80Module from '\.\/cs80\.js';\s*/u, '');
let Processor;
const ready = Promise.withResolvers();
const messages = [];
const context = vm.createContext({
  AudioWorkletProcessor: class {
    port = { postMessage(message) {
      if (message.type === 'ready') ready.resolve();
      if (message.type === 'error' || message.type === 'warning') {
        messages.push(message.message);
        ready.reject(new Error(message.message));
      }
    } };
  },
  sampleRate: 48000, currentFrame: 0, WebAssembly, createCS80Module,
  registerProcessor(name, processor) { Processor = processor; },
});
vm.runInContext(processorSource, context);
const processor = new Processor({ processorOptions: { wasmModule } });
await ready.promise;
const output = [new Float32Array(128), new Float32Array(128)];
function measure(events) {
  processor.handle({ type: 'panic' });
  processor.handle({ type: 'schedule', events });
  let peak = 0;
  for (let block = 0; block < 180; block++) {
    processor.process([], [output]);
    context.currentFrame += 128;
    for (const sample of output[0]) peak = Math.max(peak, Math.abs(sample));
  }
  assert.deepEqual(messages, []);
  return peak;
}
for (const name of ['Pressure Lead', 'Electric Leads 136']) {
  const patch = presets.find((preset) => preset.name === name);
  processor.handle({ type: 'preset', index: patch.index });
  const phrase = () => audition(patch, context.currentFrame / context.sampleRate).events;
  const dry = measure(phrase().filter((event) => event.kind !== 'pressure'));
  const played = measure(phrase());
  assert.ok(played > 0.001 && played > 10 * dry, name + ' must sound with pressure');
}
console.log('PASS ' + presets.length + ' preset phrases, custom patch, timing, registers, polyphony and audible pressure leads');
