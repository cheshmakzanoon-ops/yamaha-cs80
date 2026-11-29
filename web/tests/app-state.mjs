import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Run the actual application functions with a small DOM and asynchronous audio
// host. DSP validation belongs to smoke/advanced; these cases exercise UI intent
// across startup replies, a failed processor, and a rejected preset request.
const application = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const source = application.replace(/^import .*;\n/gm, '')
  .replaceAll('import.meta.url', JSON.stringify(new URL('../app.js', import.meta.url).href))
  .replace(/^main\(\)\.catch\(.*\);\s*$/m, '') + `
globalThis.appTest = {
  audio, choosePreset, toggleAudio, updateState, filterPresets, describePreset,
  seed(data, snapshot) {
    metadata = data; state = snapshot; selectedPreset = snapshot?.preset ?? data.defaultPreset;
    filterPresets(); describePreset(selectedPreset);
  },
  selected: () => selectedPreset,
  loading: () => loading,
};`;

class Element {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.children = [];
    this.dataset = {};
    this.attributes = new Map();
    this.value = '';
    this.textContent = '';
    this.disabled = false;
    const classes = new Set();
    this.classList = {
      toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
      contains: (name) => classes.has(name),
    };
  }
  append(...nodes) {
    for (const node of nodes) this.children.push(...(node.tagName === '#fragment' ? node.children : [node]));
  }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name); }
  addEventListener() {}
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness() {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const metadata = {
    defaultPreset: 0,
    params: [],
    presets: Array.from({ length: 3 }, (_, index) => ({ index, name: `Factory ${index}`, description: `Sound ${index}`, category: 'Test', tags: [] })),
  };
  const snapshot = (preset) => ({ preset, modified: false, values: [0.25], modern: [1, 2], tuning: [60.5, 1], tempo: 137 });
  const calls = [];
  class AudioDouble {
    ready = false;
    context = null;
    start() { return this.onStart(); }
    send(type, payload) { calls.push({ type: `send:${type}`, payload }); }
    async request(type, payload) {
      calls.push({ type, payload });
      if (this.rejectRequest) throw new Error('Preset rejected.');
      const next = type === 'patch' ? structuredClone(payload) : snapshot(payload.index);
      api.updateState(next);
      return next;
    }
  }
  const context = vm.createContext({
    SynthAudio: AudioDouble,
    document: {
      getElementById: element,
      createElement: (tag) => new Element(tag),
      createDocumentFragment: () => new Element('#fragment'),
      querySelectorAll: (selector) => selector === '[data-preset]' ? element('preset-list').children.filter((node) => node.dataset.preset !== undefined) : [],
      dispatchEvent() {},
    },
    CustomEvent: class { constructor(type) { this.type = type; } },
    clearTimeout, setTimeout,
  });
  vm.runInContext(source, context, { filename: 'web/app.js' });
  const api = context.appTest;
  api.seed(metadata, undefined);
  const buttons = () => element('preset-list').children;
  function readyWithInitialState(gate) {
    api.audio.ready = true;
    api.audio.context = { state: 'running', sampleRate: 48000 };
    // SynthAudio publishes its default ready state before start() resolves.
    api.updateState(snapshot(metadata.defaultPreset));
    gate.resolve();
  }
  return { api, metadata, snapshot, calls, element, buttons, readyWithInitialState };
}

{
  const h = harness();
  await h.api.choosePreset(2);
  const gate = deferred();
  h.api.audio.onStart = () => gate.promise;
  const starting = h.api.toggleAudio();
  assert.equal(h.api.loading(), true);
  assert.equal(h.element('preset-search').disabled, true);
  assert.equal(h.element('category-filter').disabled, true);
  assert.ok(h.buttons().every((button) => button.disabled));
  h.api.filterPresets();
  assert.ok(h.buttons().every((button) => button.disabled), 'rebuilt library buttons stay locked');
  await h.api.choosePreset(1);
  assert.equal(h.api.selected(), 2, 'the handler also guards a selection during initialization');
  h.readyWithInitialState(gate);
  await starting;
  const recalls = h.calls.filter((call) => call.type === 'preset');
  assert.equal(recalls.length, 1);
  assert.equal(recalls[0].payload.index, 2, 'pre-start intent survives the default ready state');
  assert.equal(h.api.selected(), 2);
  assert.equal(h.api.loading(), false);
  assert.ok(h.buttons().every((button) => !button.disabled));
  assert.equal(h.element('preset-search').disabled, false);
  assert.equal(h.element('session-save').disabled, false);
}

{
  const h = harness();
  h.api.updateState(h.snapshot(1));
  assert.equal(h.buttons()[1].getAttribute('aria-pressed'), 'true');
  const custom = { ...h.snapshot(-1), modified: true, values: [0.8], modern: [1, 23], tuning: [58.25, 1], tempo: 163 };
  h.api.updateState(custom);
  assert.equal(h.element('preset-name').textContent, 'Custom patch');
  assert.ok(h.buttons().every((button) => !button.classList.contains('active') && button.getAttribute('aria-pressed') === 'false'));
  // The previous processor has failed, but the last complete snapshot remains.
  const gate = deferred();
  h.api.audio.onStart = () => gate.promise;
  const starting = h.api.toggleAudio();
  h.readyWithInitialState(gate);
  await starting;
  const restores = h.calls.filter((call) => call.type === 'patch');
  assert.equal(restores.length, 1);
  assert.deepEqual(restores[0].payload, custom, 'restart restores every saved state component');
  assert.equal(h.calls.some((call) => call.type === 'preset'), false, 'custom identity is never sent as a factory program');
  assert.equal(h.api.selected(), -1);
  assert.equal(h.element('session-save').disabled, false);
  assert.equal(h.element('error-message').textContent, '');
}

{
  const h = harness();
  h.api.updateState(h.snapshot(0));
  h.api.audio.ready = true;
  h.api.audio.rejectRequest = true;
  await h.api.choosePreset(1);
  assert.equal(h.api.selected(), 0, 'a rejected recall restores the authoritative selection');
  assert.equal(h.buttons()[0].getAttribute('aria-pressed'), 'true');
  assert.equal(h.element('error-message').textContent, 'Preset rejected.');
}

{
  const h = harness();
  h.api.audio.onStart = async () => { throw new Error('Download failed.'); };
  await h.api.toggleAudio();
  assert.equal(h.api.loading(), false);
  assert.equal(h.element('start-audio').disabled, false);
  assert.equal(h.element('preset-search').disabled, false);
  assert.ok(h.buttons().every((button) => !button.disabled));
  assert.equal(h.element('session-save').disabled, true);
  assert.equal(h.element('error-message').textContent, 'Download failed.');
}

console.log('PASS application startup selection, custom-patch recovery, recall rollback, and retry controls');
