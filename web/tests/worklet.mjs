// Protocol and sample-boundary tests of the actual AudioWorkletProcessor.
// The DSP double makes event order and output slices observable; the companion
// smoke.mjs independently verifies the compiled production C++ DSP.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = (await readFile(new URL('../audio-worklet.js', import.meta.url), 'utf8'))
  .replace(/^import createCS80Module from '\.\/cs80\.js';\s*/u, '');

function defaultModern() {
  const values = new Array(374).fill(0);
  values[0] = 1;
  for (let mseg = 0; mseg < 3; mseg++) {
    const base = 65 + mseg * 103;
    values[base] = 2;
    values[base + 2] = 1;
    values[base + 10] = 1;
    values[base + 11] = 1;
  }
  return values;
}

function equalTuning() { return Array.from({ length: 256 }, (_, i) => i < 128 ? i : 1); }

async function harness({ expectedSource, actualSource = 'a'.repeat(40), expectReady = true } = {}) {
  const messages = [];
  const calls = [];
  const held = new Uint16Array(128);
  const heap = new Float32Array(100000);
  const paramBase = 4;
  const audioBase = 256;
  const modernBase = 12000;
  const tuningBase = 13000;
  heap.set([0.1, 0.2, 0.3, 0.4], paramBase);
  heap.set(defaultModern(), modernBase);
  heap.set(equalTuning(), tuningBase);
  let preset = 222;
  let modified = false;
  let tempo = 120;
  let rejectNextPatch = false;
  let programChannel = 0;
  let rejectNextMidi = false;
  let rendered = 0;
  let injectNonfinite = false;
  let Processor;
  const synth = {
    HEAPF32: heap,
    HEAPU8: new Uint8Array(heap.buffer),
    _cs80_web_init: () => { calls.push(['init']); return 1; },
    _cs80_web_metadata: () => 2,
    _cs80_web_max_frames: () => 4096,
    _cs80_web_param_count: () => 4,
    _cs80_web_modern_size: () => 374,
    _cs80_web_tuning_size: () => 256,
    _malloc(bytes) { calls.push(['malloc', bytes]); return 80000; },
    _cs80_web_params: () => paramBase * 4,
    _cs80_web_current_preset: () => preset,
    _cs80_web_is_modified: () => Number(modified),
    _cs80_web_latency_samples: () => 67,
    _cs80_web_modern_data: () => modernBase * 4,
    _cs80_web_tuning_data: () => tuningBase * 4,
    _cs80_web_tempo: () => tempo,
    _cs80_web_error: () => 1,
    UTF8ToString: (pointer) => pointer === 2 ? JSON.stringify({ sourceCommit: actualSource }) : 'Rejected by DSP',
    _cs80_web_active_voices: () => held.reduce((a, b) => a + b, 0),
    _cs80_web_note_on(note, velocity, channel) {
      calls.push(['on', rendered, note, velocity, channel]);
      if (velocity > 0) held[note]++;
      else if (held[note]) held[note]--;
      return 1;
    },
    _cs80_web_note_off(note, channel) {
      calls.push(['off', rendered, note, channel]);
      if (held[note]) held[note]--;
      return 1;
    },
    _cs80_web_ribbon(position) { calls.push(['ribbon', position]); return 1; },
    _cs80_web_accepts_program_channel(channel) {
      calls.push(['program-channel', channel]);
      return Number(channel >= 1 && channel <= 16 && (!programChannel || channel === programChannel));
    },
    _cs80_web_midi(...packet) {
      calls.push(['midi', ...packet]);
      if (rejectNextMidi) { rejectNextMidi = false; return 0; }
      const [status, note, velocity] = packet;
      if ((status & 0xf0) === 0x90 && velocity > 0) held[note]++;
      else if (((status & 0xf0) === 0x80 || (status & 0xf0) === 0x90) && held[note]) held[note]--;
      return 1;
    },
    _cs80_web_set_param(index, value) { heap[paramBase + index] = value; modified = true; return 1; },
    _cs80_web_load_preset(index) {
      if (index < 0 || index >= 1023) return 0;
      preset = index; modified = false; return 1;
    },
    _cs80_web_set_params(pointer, count) {
      heap.set(heap.subarray(pointer / 4, pointer / 4 + count), paramBase);
      modified = true; return 1;
    },
    _cs80_web_set_tempo(value) { if (value < 20 || value > 400) return 0; tempo = value; return 1; },
    _cs80_web_set_modern(pointer, count) {
      calls.push(['modern', pointer, count]);
      heap.set(heap.subarray(pointer / 4, pointer / 4 + count), modernBase);
      modified = true; return 1;
    },
    _cs80_web_reset_modern() {
      calls.push(['reset-modern']); heap.set(defaultModern(), modernBase); modified = true; return 1;
    },
    _cs80_web_set_tuning(pointer, count) {
      calls.push(['tuning', pointer, count]);
      heap.set(heap.subarray(pointer / 4, pointer / 4 + count), tuningBase);
      modified = true; return 1;
    },
    _cs80_web_set_patch(parameters, parameterCount, modern, modernCount, tuning, tuningCount, bpm, identity) {
      calls.push(['patch', parameterCount, modernCount, tuningCount, bpm, identity]);
      // Transaction behavior is observable here; semantic field validation is
      // tested against the actual C++ bridge, not reimplemented in this double.
      if (rejectNextPatch) { rejectNextPatch = false; return 0; }
      heap.set(heap.subarray(parameters / 4, parameters / 4 + parameterCount), paramBase);
      heap.set(heap.subarray(modern / 4, modern / 4 + modernCount), modernBase);
      heap.set(heap.subarray(tuning / 4, tuning / 4 + tuningCount), tuningBase);
      tempo = bpm; preset = identity; modified = true; return 1;
    },
    _cs80_web_load_scala(scale, scaleLength, mapping, mappingLength) {
      const bytes = new Uint8Array(heap.buffer);
      calls.push(['scala', Array.from(bytes.subarray(scale, scale + scaleLength)), Array.from(bytes.subarray(mapping, mapping + mappingLength))]);
      modified = true; return 1;
    },
    _cs80_web_panic() { held.fill(0); calls.push(['panic', rendered]); },
    _cs80_web_render(frames) {
      assert.ok(frames > 0 && frames <= 4096, 'ABI render sizes stay inside its bound');
      calls.push(['render', rendered, frames]);
      const level = held.some((value) => value > 0) ? 0.25 : 0;
      for (let i = 0; i < frames; i++) {
        heap[audioBase + i * 2] = injectNonfinite ? NaN : level;
        heap[audioBase + i * 2 + 1] = -level;
      }
      rendered += frames;
      return audioBase * 4;
    },
  };
  const context = vm.createContext({
    AudioWorkletProcessor: class {
      constructor() { this.port = { postMessage: (message) => messages.push(message) }; }
    },
    createCS80Module: async () => synth,
    sampleRate: 48000,
    currentFrame: 0,
    registerProcessor(name, constructor) { assert.equal(name, 'cs80-engine'); Processor = constructor; },
    WebAssembly,
  });
  vm.runInContext(source, context, { filename: 'audio-worklet.js' });
  const processor = new Processor({ processorOptions: { wasmModule: null, sourceCommit: expectedSource } });
  await Promise.resolve();
  await Promise.resolve();
  if (expectReady) {
    assert.equal(messages[0]?.type, 'ready', 'initialization publishes a ready snapshot');
    assert.equal(calls.filter((call) => call[0] === 'malloc').length, 1, 'all scratch regions are reserved during initialization');
    calls.length = 0;
  }
  return {
    processor, context, messages, calls, held, heap,
    send: (message) => processor.handle(message),
    corrupt: () => { injectNonfinite = true; },
    rejectPatch: () => { rejectNextPatch = true; },
    acceptProgramsOn: (channel) => { programChannel = channel; },
    rejectMidi: () => { rejectNextMidi = true; },
    render(frames, channels = 2) {
      const output = Array.from({ length: channels }, () => new Float32Array(frames));
      assert.equal(processor.process([], [output]), true);
      context.currentFrame += frames;
      return output;
    },
  };
}

// The metadata loaded with the page must identify the engine loaded at Start.
// Mismatches fail before engine initialization, scratch allocation, or audio.
{
  const matching = await harness({ expectedSource: 'a'.repeat(40) });
  assert.equal(matching.processor.failed, false);
  for (const expectedSource of ['b'.repeat(40), '', 123]) {
    const h = await harness({ expectedSource, expectReady: false });
    assert.equal(h.messages.length, 1);
    assert.equal(h.messages[0].type, 'error');
    assert.match(h.messages[0].message, /Reload this page to continue/);
    if (typeof expectedSource === 'string' && expectedSource.length === 40) assert.equal(h.messages[0].message, 'The instrument was updated. Reload this page to continue.');
    assert.equal(h.calls.length, 0, 'identity rejection precedes initialization and allocation');
    assert.equal(h.processor.synth, null);
    assert.ok(h.render(128).every((channel) => channel.every((sample) => sample === 0)), 'identity rejection remains silent');
  }
}

// Event boundaries split a block exactly, including a boundary between blocks.
{
  const h = await harness();
  h.send({ type: 'schedule', events: [
    { time: 30 / 48000, note: 60, kind: 'off' },
    { time: 10 / 48000, note: 60, kind: 'on', velocity: 0.8 },
    { time: 64 / 48000, note: 67, kind: 'on' },
    { time: 100 / 48000, note: 67, kind: 'off' },
  ] });
  const [left, right] = h.render(64);
  for (let frame = 0; frame < 64; frame++) {
    const value = frame >= 10 && frame < 30 ? 0.25 : 0;
    assert.equal(left[frame], value);
    assert.ok(right[frame] === -value);
  }
  const second = h.render(192)[0];
  assert.ok(second.subarray(0, 36).every((value) => value === 0.25));
  assert.ok(second.subarray(36).every((value) => value === 0));
  assert.deepEqual(h.calls.filter((call) => call[0] === 'on').map((call) => call[1]), [10, 64]);
  assert.equal(h.held.reduce((a, b) => a + b, 0), 0);
  h.render(5000); // Future quanta larger than the C ABI maximum are split safely.
  assert.ok(h.calls.filter((call) => call[0] === 'render').every((call) => call[2] <= 4096));
  h.render(37, 1); // Mono output never assumes a second output channel exists.
}

// The ribbon is a momentary controller. A sweep must not edit the patch.
{
  const h = await harness();
  for (const value of [-1, 0, 0.375, 1]) h.send({ type: 'ribbon', value });
  for (const value of [undefined, NaN, Infinity, '0', -1.01, 1.01]) {
    h.send({ type: 'ribbon', value, requestId: 87 });
    assert.match(h.messages.at(-1).error, /Invalid ribbon/);
  }
  assert.deepEqual(h.calls, [['ribbon', -1], ['ribbon', 0], ['ribbon', 0.375], ['ribbon', 1]]);
  h.send({ type: 'state', requestId: 88 });
  assert.equal(h.messages.at(-1).state.modified, false);
}

// Pressure uses channel 1's polyphonic MIDI status, at the scheduled sample.
// Unmatched pressure or release events must never reach live voices.
{
  const h = await harness();
  h.send({ type: 'note-on', note: 64, velocity: 1 });
  h.send({ type: 'schedule', events: [
    { time: 0, note: 60, kind: 'on' },
    { time: 0, note: 64, kind: 'pressure', pressure: 0.75 },
    { time: 0, note: 64, kind: 'off' },
    { time: 12 / 48000, note: 60, kind: 'pressure', pressure: 0.5 },
    { time: 64 / 48000, note: 60, kind: 'pressure', pressure: 1 },
    { time: 85 / 48000, note: 60, kind: 'off' },
    { time: 86 / 48000, note: 60, kind: 'pressure', pressure: 0.2 },
  ] });
  h.render(64);
  h.render(64);
  assert.deepEqual(h.calls.filter(([kind]) => ['render', 'off', 'midi'].includes(kind)).slice(0, 7), [
    ['render', 0, 12], ['midi', 0xa0, 60, 64], ['render', 12, 52],
    ['midi', 0xa0, 60, 127], ['render', 64, 21], ['midi', 0xa0, 60, 0], ['off', 85, 60, 1],
  ]);
  assert.equal(h.calls.filter(([kind]) => kind === 'midi').length, 3);
  assert.equal(h.held[64], 1);
}

{
  const h = await harness();
  h.send({ type: 'schedule', events: [
    { time: 0, note: 60, kind: 'on' },
    { time: 0, note: 60, kind: 'pressure', pressure: 0.9 },
    { time: 256 / 48000, note: 60, kind: 'pressure', pressure: 0.5 },
  ] });
  h.render(128);
  const queue = h.processor.queue;
  for (const pressure of [NaN, -0.01, Infinity, null, undefined, 1.1, '0.5']) {
    h.send({ type: 'schedule', events: [{ time: 1, note: 60, kind: 'pressure', pressure }], requestId: 23 });
    assert.match(h.messages.at(-1).error, /Invalid scheduled pressure/);
    assert.equal(h.processor.queue, queue);
    assert.equal(h.held[60], 1);
  }
  h.send({ type: 'note-on', note: 60, velocity: 0.8 });
  assert.deepEqual(h.calls.slice(-3), [['midi', 0xa0, 60, 0], ['off', 128, 60, 1], ['on', 128, 60, 0.8, 1]]);
  h.render(256);
  assert.deepEqual(h.calls.at(-1), ['render', 128, 256]);
  assert.equal(h.held[60], 1);
}

// Replacing/cancelling a sequence releases scheduled keys whose old note-offs
// would otherwise be discarded. An invalid replacement leaves it intact.
{
  const h = await harness();
  h.send({ type: 'schedule', events: [
    { time: 0, note: 60, kind: 'on' },
    { time: 0, note: 60, kind: 'on' },
    { time: 1, note: 60, kind: 'off' },
    { time: 2, note: 60, kind: 'off' },
  ] });
  h.render(128);
  assert.equal(h.held[60], 2);
  h.send({ type: 'schedule', events: [{ time: 1e308, note: 60, kind: 'off' }], requestId: 1 });
  assert.match(h.messages.at(-1).error, /Invalid scheduled note/);
  assert.equal(h.held[60], 2);
  h.send({ type: 'schedule', events: Array(2), requestId: 1 });
  assert.match(h.messages.at(-1).error, /Invalid scheduled note/);
  assert.equal(h.held[60], 2, 'sparse sequences reject transactionally');
  h.send({ type: 'preset', index: -1, requestId: 2 });
  assert.equal(h.held[60], 2, 'rejected preset does not cancel valid scheduled notes');
  h.send({ type: 'schedule', events: [], requestId: 3 });
  assert.equal(h.held[60], 0);
  assert.equal(h.calls.filter((call) => call[0] === 'off').length, 2);
  h.send({ type: 'schedule', events: [{ time: 0, note: 64, kind: 'on' }] });
  h.render(128);
  h.send({ type: 'panic' });
  assert.equal(h.held[64], 0);
  assert.ok(h.processor.scheduledHeld.every((value) => value === 0));
}

// Live playing takes ownership before a same-pitch onset reaches the core.
// The phrase's old note-offs must never release the newer live voice.
for (const live of [
  { type: 'note-on', note: 60, velocity: 0.9, channel: 1 },
  { type: 'midi', data: [0x90, 60, 100] },
]) {
  const h = await harness();
  h.send({ type: 'schedule', events: [
    { time: 0, note: 60, kind: 'on' },
    { time: 0, note: 60, kind: 'on' },
    { time: 256 / 48000, note: 60, kind: 'off' },
    { time: 300 / 48000, note: 60, kind: 'off' },
    { time: 320 / 48000, note: 67, kind: 'on' },
  ] });
  h.render(128);
  const before = h.calls.length;
  h.send(live);
  assert.deepEqual(h.calls.slice(before).map((call) => call[0]), ['off', 'off', live.type === 'midi' ? 'midi' : 'on'], 'scheduled releases precede the live onset');
  assert.equal(h.held[60], 1, 'only the live note remains held');
  assert.equal(h.processor.queue.length, 0, 'future phrase events are removed');
  assert.ok(h.processor.scheduledHeld.every((count) => count === 0));
  assert.equal(h.messages.filter((message) => message.type === 'phrase-stopped').length, 1);
  h.render(512);
  assert.equal(h.held[60], 1, 'discarded scheduled note-offs cannot release live input');
  assert.equal(h.held[67], 0, 'the phrase does not resume later');
  h.send(live);
  assert.equal(h.messages.filter((message) => message.type === 'phrase-stopped').length, 1, 'ordinary live playing does not emit repeated phrase notifications');
}

// Invalid input, note releases, and velocity-zero onsets preserve future events.
{
  const h = await harness();
  h.send({ type: 'schedule', events: [{ time: 1, note: 60, kind: 'on' }] });
  const queue = h.processor.queue;
  for (const message of [
    { type: 'note-on', note: 60.5, velocity: 0.9 },
    { type: 'note-on', note: 60, velocity: NaN },
    { type: 'note-on', note: 60, velocity: 0.9, channel: 17 },
    { type: 'midi', data: [0x90, 60, 200] },
    { type: 'midi', data: [0x90, 60] },
    { type: 'note-on', note: 60, velocity: 0 },
    { type: 'note-off', note: 60 },
    { type: 'midi', data: [0x90, 60, 0] },
    { type: 'midi', data: [0x80, 60, 100] },
  ]) {
    h.send(message);
    assert.equal(h.processor.queue, queue);
    assert.equal(h.processor.queue.length, 1);
  }
  assert.ok(!h.messages.some((message) => message.type === 'phrase-stopped'));
  h.send({ type: 'note-on', note: 64, velocity: 0.8 });
  assert.equal(h.processor.queue.length, 0, 'a live onset also cancels a phrase whose first event is still in the future');
  assert.equal(h.messages.at(-1).type, 'phrase-stopped');
}

// MIDI system traffic is intentionally ignored. Malformed channel packets and
// JS values that would be truncated/coerced by a WASM integer ABI are rejected.
{
  const h = await harness();
  const count = h.messages.length;
  for (const data of [[0xf8], [0xfe], [0xfa], [0xf2, 0, 0]]) h.send({ type: 'midi', data });
  assert.equal(h.messages.length, count, 'clock and active sensing do not create UI warning floods');
  assert.equal(h.calls.length, 0);
  for (const data of [[0x90], [0x90, 60], [0x90, 200, 100], [0xc0, 10, 11], [0x40, 60, 100], [0x90, , 100]]) {
    h.send({ type: 'midi', data, requestId: 10 });
    assert.ok(h.messages.at(-1).error);
  }
  h.send({ type: 'midi', data: [0x90, 60, 100] });
  h.send({ type: 'midi', data: [0xd0, 80] });
  h.send({ type: 'midi', data: [0xc0, 5], requestId: 11 });
  assert.equal(h.calls.filter((call) => call[0] === 'midi').length, 3);
  assert.ok(h.messages.at(-1).state, 'program changes send the authoritative state');
  for (const message of [
    { type: 'note-on', note: 60.5, velocity: 0.8 },
    { type: 'note-on', note: 60, velocity: NaN },
    { type: 'note-off', note: 60, channel: 0 },
    { type: 'param', index: 0.25, value: 1 },
    { type: 'param', index: 0, value: '1' },
    { type: 'preset', index: NaN },
  ]) {
    h.send({ ...message, requestId: 12 });
    assert.ok(h.messages.at(-1).error);
  }
  assert.equal(h.calls.filter((call) => call[0] === 'on').length, 0);
}

// MPE member-channel programs are successful no-ops in the bridge. They must
// not release the phrase, while accepted recalls of the same sound still do.
{
  const h = await harness();
  h.acceptProgramsOn(1);
  h.send({ type: 'schedule', events: [
    { time: 0, note: 60, kind: 'on' },
    { time: 1, note: 60, kind: 'off' },
    { time: 2, note: 67, kind: 'on' },
  ] });
  h.render(128);
  const queue = h.processor.queue;
  const messageCount = h.messages.length;
  h.send({ type: 'midi', data: [0xc1, 7] });
  assert.equal(h.held[60], 1, 'ignored MPE member program preserves held scheduled notes');
  assert.equal(h.processor.queue, queue, 'ignored program preserves future events');
  assert.equal(h.messages.length, messageCount, 'ignored program does not publish a false sound change');
  assert.deepEqual(h.calls.slice(-2), [['program-channel', 2], ['midi', 0xc1, 7, 0]], 'admission uses the one-based channel before MIDI dispatch');
  h.rejectMidi();
  h.send({ type: 'midi', data: [0xc0, 127], requestId: 13 });
  assert.ok(h.messages.at(-1).error);
  assert.equal(h.held[60], 1, 'rejected bank/program preserves the held phrase');
  assert.equal(h.processor.queue, queue);
  h.send({ type: 'midi', data: [0xc0, 0] });
  assert.equal(h.held[60], 0, 'accepted recall cancels even when preset identity stays unchanged');
  assert.equal(h.processor.queue.length, 0);
  assert.equal(h.messages.at(-1).state.preset, 222);
  assert.equal(h.calls.filter((call) => call[0] === 'off').length, 1);
}

// Advanced snapshots include modulation, Scala tuning and the authoritative
// tempo. All import storage was reserved before the callback began rendering.
{
  const h = await harness();
  const initial = h.messages[0].state;
  assert.equal(initial.modern.length, 374);
  assert.equal(initial.tuning.length, 256);
  assert.equal(initial.tempo, 120);
  assert.deepEqual([...initial.modern], defaultModern());
  assert.deepEqual([...initial.tuning], equalTuning());

  const modern = defaultModern();
  modern[1] = 2;
  h.send({ type: 'modern', values: modern, requestId: 20 });
  assert.deepEqual([...h.messages.at(-1).state.modern], modern);
  assert.equal(initial.modern[1], 0, 'earlier state snapshots never alias the WASM heap');
  assert.equal(h.messages.at(-1).state.modified, true);

  const tuning = equalTuning();
  tuning[60] = 60.5;
  tuning[128 + 60] = 0;
  h.send({ type: 'tuning', values: new Float32Array(tuning), requestId: 21 });
  assert.deepEqual([...h.messages.at(-1).state.tuning], tuning);
  h.send({ type: 'tempo', value: 143.25, requestId: 22 });
  assert.equal(h.messages.at(-1).state.tempo, 143.25);
  h.send({ type: 'reset-modern', requestId: 23 });
  assert.deepEqual([...h.messages.at(-1).state.modern], defaultModern());

  const beforeBad = h.calls.length;
  for (const message of [
    { type: 'modern', values: new Array(374) },
    { type: 'modern', values: modern.slice(1) },
    { type: 'tuning', values: tuning.map((value, i) => i === 60 ? NaN : value) },
    { type: 'tuning', values: new DataView(new ArrayBuffer(256)) },
    { type: 'params', values: new Array(4) },
  ]) {
    h.send({ ...message, requestId: 24 });
    assert.ok(h.messages.at(-1).error, 'invalid vectors are rejected before entering the C ABI');
  }
  assert.equal(h.calls.length, beforeBad);
  h.render(128);
  assert.ok(!h.calls.some((call) => call[0] === 'malloc'), 'no runtime buffer allocation is needed for advanced operations');
}

// Patch restore crosses the bridge once, preserving all previously accepted
// state and scheduled keys if the bridge rejects any part of the transaction.
{
  const h = await harness();
  const prior = h.messages[0].state;
  const payload = { type: 'patch', values: [0.5, 0.6, 0.7, 0.8], modern: defaultModern(), tuning: equalTuning(), tempo: 96, preset: -1, requestId: 30 };
  payload.modern[1] = 3;
  payload.tuning[61] = 61.25;
  h.send({ type: 'schedule', events: [{ time: 0, note: 60, kind: 'on' }, { time: 2, note: 60, kind: 'off' }] });
  h.render(128);
  h.rejectPatch();
  h.send(payload);
  assert.equal(h.messages.at(-1).error, 'Rejected by DSP');
  assert.equal(h.held[60], 1);
  h.send({ type: 'state', requestId: 31 });
  assert.deepEqual([...h.messages.at(-1).state.values], [...prior.values]);
  assert.deepEqual([...h.messages.at(-1).state.modern], [...prior.modern]);
  assert.deepEqual([...h.messages.at(-1).state.tuning], [...prior.tuning]);
  assert.equal(h.messages.at(-1).state.tempo, prior.tempo);
  assert.equal(h.messages.at(-1).state.preset, prior.preset);
  h.send(payload);
  const accepted = h.messages.at(-1).state;
  assert.equal(accepted.tempo, 96);
  assert.equal(accepted.preset, -1);
  assert.equal(accepted.modern[1], 3);
  assert.equal(accepted.tuning[61], 61.25);
  assert.equal(h.held[60], 0, 'accepted patch clears pending scheduled-note ownership');
  assert.equal(h.calls.filter((call) => call[0] === 'patch').length, 2);
  for (const invalid of [
    { ...payload, modern: Array(374) },
    { ...payload, tuning: [1] },
    { ...payload, tempo: Infinity },
    { ...payload, preset: 0.5 },
  ]) {
    h.send(invalid);
    assert.match(h.messages.at(-1).error, /Invalid complete patch/);
  }
  assert.equal(h.calls.filter((call) => call[0] === 'patch').length, 2);
}

// Scala text is UTF-8 encoded on the page. The worklet only validates/copies
// bounded byte arrays, and requires the caller's suspended-graph operation.
{
  const h = await harness();
  const sclBytes = new TextEncoder().encode('! سنتور\nExample\n1\n2/1\n');
  const kbmBytes = new TextEncoder().encode('! keyboard mapping\n');
  h.send({ type: 'scala', sclBytes, kbmBytes, suspended: true, requestId: 40 });
  const call = h.calls.find((item) => item[0] === 'scala');
  assert.deepEqual(call[1], [...sclBytes]);
  assert.deepEqual(call[2], [...kbmBytes]);
  assert.ok(h.messages.at(-1).state, 'successful scale parsing returns a complete refreshed state');
  h.send({ type: 'scala', sclBytes: [...sclBytes], suspended: true, requestId: 41 });
  assert.deepEqual(h.calls.at(-1)[2], [], 'KBM text is optional');
  for (const invalid of [
    { sclBytes, suspended: false },
    { sclBytes: [], suspended: true },
    { sclBytes: new Uint8Array(65537), suspended: true },
    { sclBytes, kbmBytes: [256], suspended: true },
    { sclBytes: [1, 2.5], suspended: true },
    { sclBytes: [1, , 3], suspended: true },
    { sclBytes: new DataView(new ArrayBuffer(32)), suspended: true },
  ]) {
    h.send({ type: 'scala', ...invalid, requestId: 42 });
    assert.ok(h.messages.at(-1).error);
  }
  assert.equal(h.calls.filter((item) => item[0] === 'scala').length, 2);
}

// A non-finite sample silences the entire current block and reports one fatal
// error. Later callbacks remain silent without spamming the parent.
{
  const h = await harness();
  h.send({ type: 'note-on', note: 60, velocity: 0.8 });
  h.corrupt();
  const output = h.render(128);
  assert.ok(output.every((channel) => channel.every((value) => value === 0)));
  assert.equal(h.messages.filter((message) => message.type === 'error').length, 1);
  h.render(128);
  assert.equal(h.messages.filter((message) => message.type === 'error').length, 1);
  h.send({ type: 'state', requestId: 15 });
  assert.match(h.messages.at(-1).error, /not ready/);
}

console.log('PASS AudioWorklet scheduling, validation, atomic patches, modulation, tuning, variable quanta, and fail-silent output');
