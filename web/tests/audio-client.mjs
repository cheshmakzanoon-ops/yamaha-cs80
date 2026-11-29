import assert from 'node:assert/strict';
import { SynthAudio } from '../audio-client.js';

// Browser lifecycle doubles exercise cleanup and asynchronous failures. The
// DSP itself is exercised separately by smoke.mjs against the real WASM.
const original = {
  window: globalThis.window,
  fetch: globalThis.fetch,
  WebAssembly: globalThis.WebAssembly,
  AudioWorkletNode: globalThis.AudioWorkletNode,
};
const contexts = [];
const nodes = [];
let failResume = false;
let failFetch = false;
let autoReady = true;
let failGain = false;

class FakeContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 1;
    this.destination = {};
    this.resumeCount = 0;
    this.closeCount = 0;
    this.audioWorklet = { addModule: async () => {} };
    contexts.push(this);
  }
  async resume() {
    this.resumeCount++;
    if (failResume) throw new Error('resume rejected');
    this.state = 'running';
    this.onstatechange?.();
  }
  async suspend() { this.state = 'suspended'; this.onstatechange?.(); }
  async close() { this.closeCount++; this.state = 'closed'; this.onstatechange?.(); }
  createGain() {
    if (failGain) throw new Error('gain failed');
    return {
      gain: { value: 1, setTargetAtTime(value) { this.value = value; } },
      connect() {},
      disconnect() { this.disconnected = true; },
    };
  }
}

class FakeWorklet {
  constructor() {
    this.autoReply = true;
    this.cloneFailure = false;
    this.port = {
      onmessage: null,
      closed: false,
      close() { this.closed = true; },
      postMessage: (message) => {
        if (this.cloneFailure) throw new Error('cannot clone message');
        if (message.requestId && this.autoReply) {
          queueMicrotask(() => this.port.onmessage?.({ data: { type: 'reply', requestId: message.requestId } }));
        }
      },
    };
    nodes.push(this);
    if (autoReady) queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready', state: { values: [0.5], preset: 222 } } }));
  }
  connect() {}
  disconnect() { this.disconnected = true; }
}

globalThis.window = { AudioContext: FakeContext, AudioWorkletNode: FakeWorklet, WebAssembly: {}, isSecureContext: true };
globalThis.AudioWorkletNode = FakeWorklet;
globalThis.WebAssembly = { compile: async () => ({}) };
globalThis.fetch = async () => ({ ok: !failFetch, status: 503, arrayBuffer: async () => new ArrayBuffer(8) });

try {
  const synth = new SynthAudio();
  const first = synth.start();
  assert.strictEqual(synth.start(), first, 'concurrent starts share one initialization');
  await first;
  const firstContext = synth.context;
  const firstNode = synth.node;
  assert.equal(contexts.length, 1);
  assert.equal(synth.ready, true);
  assert.equal(firstContext.state, 'running');

  synth.setVolume(0.42);
  await synth.pause();
  assert.equal(synth.gain.gain.value, 0, 'pause mutes immediately');
  assert.equal(firstContext.state, 'suspended');
  await synth.start();
  assert.strictEqual(synth.context, firstContext, 'resume reuses the healthy context');
  assert.equal(synth.gain.gain.value, 0.42, 'resume restores output gain');
  assert.equal(contexts.length, 1);

  firstNode.autoReply = false;
  const pending = assert.rejects(synth.request('state'), /processor stopped/);
  const staleMessage = firstNode.port.onmessage;
  const staleState = firstContext.onstatechange;
  firstNode.onprocessorerror();
  await pending;
  assert.equal(synth.pending.size, 0);
  assert.equal(synth.ready, false);
  assert.equal(synth.context, null);
  assert.equal(firstContext.closeCount, 1);
  assert.equal(firstNode.port.closed, true);
  assert.equal(firstNode.disconnected, true);

  await synth.start();
  const secondContext = synth.context;
  assert.notStrictEqual(secondContext, firstContext, 'retry gets a new engine after closing the failed one');
  let states = 0;
  synth.addEventListener('state', () => states++);
  staleMessage({ data: { type: 'ready', state: { preset: -1 } } });
  staleState();
  assert.equal(states, 0, 'late callbacks cannot revive or overwrite a disposed engine');
  assert.strictEqual(synth.context, secondContext);

  synth.node.cloneFailure = true;
  await assert.rejects(synth.request('params', { values: [] }), /cannot clone/);
  assert.equal(synth.pending.size, 0, 'failed postMessage removes its request and timer');
  assert.equal(synth.send('params'), false);
  synth.dispose();
  assert.equal(secondContext.closeCount, 1);

  failResume = true;
  const resumeFailure = new SynthAudio();
  await assert.rejects(resumeFailure.start(), /resume rejected/);
  assert.equal(contexts.at(-1).closeCount, 1);
  assert.equal(resumeFailure.context, null);
  failResume = false;

  failFetch = true;
  const downloadFailure = new SynthAudio();
  await assert.rejects(downloadFailure.start(), /503/);
  assert.equal(contexts.at(-1).closeCount, 1);
  assert.equal(downloadFailure.starting, null);
  failFetch = false;

  autoReady = false;
  const cancelled = new SynthAudio();
  const cancelResult = assert.rejects(cancelled.start(), /cancelled by test/);
  for (let turn = 0; turn < 10 && !cancelled.node; turn++) await Promise.resolve();
  assert.ok(cancelled.node, 'processor exists before cancellation');
  cancelled.dispose('cancelled by test');
  await cancelResult;
  assert.equal(cancelled.starting, null, 'cancellation settles the start promise');
  autoReady = true;

  failGain = true;
  const graphFailure = new SynthAudio();
  await assert.rejects(graphFailure.start(), /gain failed/);
  assert.equal(graphFailure.node, null);
  assert.equal(nodes.at(-1).port.closed, true);
  failGain = false;

  window.isSecureContext = false;
  const count = contexts.length;
  await assert.rejects(new SynthAudio().start(), /HTTPS/);
  assert.equal(contexts.length, count, 'unsupported environment creates no audio resources');
  console.log('Audio client lifecycle: start/resume, failure disposal, retry, stale messages, cancellation, and request cleanup passed.');
} finally {
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
}
