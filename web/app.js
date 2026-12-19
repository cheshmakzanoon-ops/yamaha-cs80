import { audition } from './phrases.js';
import { buildPanel, setupRibbon } from './panel.js';
import { SynthAudio } from './audio-client.js';
import { choicesFor, friendlyLabel, browserSupport, controlDescription } from './control-schema.js';
import { encodePatch, decodePatch } from './patch-format.js';
import { setupStudio } from './studio.js';

const $ = (id) => document.getElementById(id);
const audio = new SynthAudio();
let metadata;
let state;
let selectedPreset = 222;
let loading = false;
let demoEnd = 0;
let demoFrame = 0;
let midiAccess;
let studio;
const controls = new Map();
const presetButtons = new Map();
const filmRoles = new Map([
  ['brass-braams', 'Brass & braams'], ['pads-atmospheres', 'Pads & atmospheres'],
  ['strings-choirs', 'Strings & choirs'], ['pulses-ostinatos', 'Pulses & ostinatos'],
  ['drones-subscapes', 'Drones & subscapes'], ['leads-themes', 'Leads & themes'],
  ['keys-plucks-bells', 'Keys, plucks & bells'], ['impacts-risers', 'Impacts & risers'],
  ['scifi-noir', 'Sci-fi & noir'],
]);
const roleLabel = (preset) => filmRoles.get(preset.tags.find(tag => filmRoles.has(tag))) || preset.category;
let activeButton;
let filtered = [];
const pendingParameters = new Map();
let parameterFrame = 0;

function showError(message) {
  $('error-message').textContent = message || '';
  $('error-message').hidden = !message;
}

function describePreset(index) {
  if (activeButton?.dataset.preset !== String(index)) {
    activeButton?.classList.toggle('active', false);
    activeButton?.setAttribute('aria-pressed', 'false');
    activeButton = presetButtons.get(index);
  }
  if (activeButton) {
    activeButton.classList.toggle('active', true);
    activeButton.setAttribute('aria-pressed', 'true');
  }
  for (const key of document.querySelectorAll('[data-tone]'))
    key.setAttribute('aria-pressed', String(Number(key.dataset.tone) === index));
  const preset = metadata?.presets[index];
  if (!preset) {
    $('bank').textContent = 'User patch';
    $('preset-name').textContent = 'Custom patch';
    $('preset-description').textContent = 'Your saved browser instrument settings.';
    $('preset-number').textContent = '';
    return;
  }
  $('preset-name').textContent = preset.name + (state?.modified && state.preset === index ? ' · edited' : '');
  if (!audio.ready && preset.panel && !state) displayValues(preset.panel);
  $('bank').textContent = [preset.library, roleLabel(preset)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('  /  ');
  $('preset-description').textContent = preset.description;
  $('preset-number').textContent = String(index + 1).padStart(4, '0');
}

function updateState(next) {
  if (!next) return;
  state = next;
  selectedPreset = next.preset;
  displayValues(next.values);
  describePreset(selectedPreset);
  updateModelLabels();
  studio?.update(next);
}

function displayValues(values) {
  for (const definition of metadata.params) {
    for (const control of controls.get(definition.index) || []) {
      const value = values[definition.index];
      if (control.input.type === 'range') { control.input.value = toSlider(value, definition); control.input.setAttribute('aria-valuetext', formatValue(value, definition)); }
      else control.input.value = String(Math.round(value));
      control.output.textContent = formatValue(value, definition);
    }
  }
}

function updateModelLabels() {
  if (!state) return;
  const values = Object.fromEntries(metadata.params.map((definition) => [definition.id, state.values[definition.index]]));
  for (const definition of metadata.params) {
    if (!/^fx[1-4]_param_[abcd]$/.test(definition.id)) continue;
    for (const control of controls.get(definition.index) || []) control.label.textContent = friendlyLabel(definition, values);
  }
}

function formatValue(value, definition) {
  if (!Number.isFinite(value)) return '—';
  const choices = choicesFor(definition);
  if (choices) return choices[Math.round(value)] ?? String(Math.round(value));
  if (definition.unit === 'Hz') return value >= 1000 ? `${(value / 1000).toFixed(2)} kHz` : `${value.toFixed(value < 10 ? 2 : 1)} Hz`;
  if (definition.unit === 's') return value < 1 ? `${Math.round(value * 1000)} ms` : `${value.toFixed(2)} s`;
  return `${value.toFixed(definition.max - definition.min > 100 ? 0 : 2)}${definition.unit ? ` ${definition.unit}` : ''}`;
}


function toSlider(value, definition) {
  const normalized = Math.min(1, Math.max(0, (value - definition.min) / (definition.max - definition.min)));
  return Math.pow(normalized, definition.skew || 1) * 1000;
}

function fromSlider(value, definition) {
  return definition.min + Math.pow(value / 1000, 1 / (definition.skew || 1)) * (definition.max - definition.min);
}

function queueParameter(index, value) {
  pendingParameters.set(index, value);
  if (parameterFrame) return;
  parameterFrame = requestAnimationFrame(() => {
    parameterFrame = 0;
    flushParameters();
  });
}

function flushParameters() {
  if (parameterFrame) cancelAnimationFrame(parameterFrame);
  parameterFrame = 0;
  for (const [parameter, next] of pendingParameters) audio.send('param', { index: parameter, value: next });
  pendingParameters.clear();
}

function controlFor(definition, prefix) {
  const wrapper = document.createElement('div');
  wrapper.className = 'control';
  const label = document.createElement('label');
  label.className = 'control-label';
  label.textContent = friendlyLabel(definition);
  const support = browserSupport(definition, metadata.browserFeatures);
  wrapper.title = support.available ? controlDescription(definition, metadata.browserFeatures) : support.reason;
  const choices = choicesFor(definition);
  const input = document.createElement(choices ? 'select' : 'input');
  input.id = `${prefix}-${definition.id}`;
  label.htmlFor = input.id;
  input.dataset.param = definition.id;
  input.disabled = true;
  const output = document.createElement('output');
  output.className = 'control-value';
  output.htmlFor = input.id;
  if (choices) choices.forEach((choice, i) => input.add(new Option(choice, i)));
  else { input.type = 'range'; input.min = '0'; input.max = '1000'; input.step = '1'; }
  if (choices && support.unsupportedValues) for (const option of input.options) option.disabled = support.unsupportedValues.includes(Number(option.value));
  const initial = definition.default;
  input.value = choices ? String(Math.round(initial)) : toSlider(initial, definition);
  if (!choices) input.setAttribute('aria-valuetext', formatValue(initial, definition));
  output.textContent = formatValue(initial, definition);
  input.addEventListener('input', () => {
    const value = choices ? Number(input.value) : fromSlider(Number(input.value), definition);
    if (state) { state.values[definition.index] = value; state.modified = true; }
    for (const other of controls.get(definition.index) || []) {
      other.input.value = input.value;
      other.output.textContent = formatValue(value, definition);
      if (other.input.type === 'range') other.input.setAttribute('aria-valuetext', formatValue(value, definition));
    }
    describePreset(selectedPreset);
    if (/^fx[1-4]_(ext_)?model$/.test(definition.id)) updateModelLabels();
    if (definition.id === 'tuning_mode') studio?.update(state);
    queueParameter(definition.index, value);
  });
  if (!choices) {
    const apply = (position) => {
      input.value = position;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    input.addEventListener('dblclick', () => {
      if (input.disabled) return;
      const value = metadata.presets[selectedPreset]?.panel[definition.index] ?? initial;
      apply(toSlider(value, definition));
    });
    let fine;
    input.addEventListener('pointerdown', (event) => {
      if (!event.shiftKey || input.disabled || event.button !== 0) return;
      event.preventDefault();
      input.setPointerCapture(event.pointerId);
      fine = { pointer: event.pointerId, x: event.clientX, y: event.clientY, value: input.valueAsNumber };
    });
    input.addEventListener('pointermove', (event) => {
      if (event.pointerId === fine?.pointer) {
        apply(fine.value + (prefix === 'panel' ? fine.y - event.clientY : event.clientX - fine.x));
      }
    });
    input.addEventListener('lostpointercapture', () => { fine = null; });
  }
  if (!controls.has(definition.index)) controls.set(definition.index, []);
  controls.get(definition.index).push({ input, output, label, readOnly: definition.readOnly || !support.available });
  wrapper.append(label, input, output);
  return wrapper;
}

function renderControls() {
  buildPanel(metadata, controlFor, choosePreset);
  for (const kind of ['sound', 'effects', 'all']) {
    const container = $(`controls-${kind}`);
    const groups = new Map();
    const defs = metadata.params.filter((d) => kind === 'all' || (kind === 'sound' && d.channel) || (kind === 'effects' && (d.group === 'FX' || d.group === 'CHORUS')));
    for (const definition of defs) {
      const key = (definition.channel ? `Layer ${definition.channel === 1 ? 'I' : 'II'} · ` : '') + definition.group;
      if (!groups.has(key)) {
        const group = document.createElement('section');
        group.className = 'control-group';
        const title = document.createElement('h3');
        title.textContent = key;
        const grid = document.createElement('div');
        grid.className = 'control-grid';
        grid.style.gridColumn = '1 / -1';
        group.append(title, grid);
        container.append(group);
        groups.set(key, grid);
      }
      groups.get(key).append(controlFor(definition, kind));
    }
  }
}

function filterPresets() {
  const query = $('preset-search').value.toLocaleLowerCase().trim();
  const category = $('category-filter').value;
  const matches = metadata.presets.filter((preset) => {
    const inGroup = !category || preset.category === category || (filmRoles.has(category) && preset.tags.includes(category));
    return inGroup && (!query || [preset.name, roleLabel(preset), preset.description, ...preset.tags].join(' ').toLocaleLowerCase().includes(query));
  });
  filtered = matches.map(({ index }) => index);
  $('previous').disabled = $('next').disabled = loading || !filtered.length;
  $('preset-count').textContent = `${matches.length.toLocaleString()} / ${metadata.presets.length.toLocaleString()} sounds`;
  const fragment = document.createDocumentFragment();
  presetButtons.clear();
  activeButton = null;
  for (const preset of matches) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'preset-item';
    button.disabled = loading;
    button.dataset.preset = preset.index;
    button.setAttribute('aria-pressed', String(preset.index === selectedPreset));
    button.classList.toggle('active', preset.index === selectedPreset);
    const name = document.createElement('span');
    name.className = 'preset-title';
    name.textContent = preset.name;
    const categoryLabel = document.createElement('span');
    categoryLabel.className = 'preset-category';
    categoryLabel.textContent = roleLabel(preset);
    button.append(name, categoryLabel);
    button.addEventListener('click', () => {
      $('library').close();
      choosePreset(preset.index);
    });
    fragment.append(button);
    presetButtons.set(preset.index, button);
    if (preset.index === selectedPreset) activeButton = button;
  }
  if (!matches.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No matching sounds. Try a different name, category, or playing technique.';
    fragment.append(empty);
  }
  $('preset-list').replaceChildren(fragment);
}

async function choosePreset(index) {
  if (loading) return;
  stopDemo();
  selectedPreset = index;
  describePreset(index);
  if (audio.ready) {
    pendingParameters.clear();
    try { await audio.request('preset', { index }); } catch (error) { updateState(state); showError(error.message); }
  }
}

function setLibraryEnabled(enabled) {
  for (const button of document.querySelectorAll('[data-preset]')) button.disabled = !enabled;
  $('previous').disabled = $('next').disabled = !enabled || !filtered.length;
  $('preset-search').disabled = !enabled;
  $('category-filter').disabled = !enabled;
}

function setEnabled(enabled) {
  for (const group of controls.values()) for (const control of group) control.input.disabled = !enabled || control.readOnly;
  for (const id of ['panic', 'demo', 'session-save', 'session-load']) $(id).disabled = !enabled;
}

async function toggleAudio() {
  if (loading) return;
  showError('');
  if (audio.ready && audio.context.state === 'running') {
    stopDemo();
    await audio.pause().catch((error) => showError(error.message));
    return;
  }
  const desired = selectedPreset;
  const previous = state;
  loading = true;
  setLibraryEnabled(false);
  $('start-audio').disabled = true;
  $('start-audio').textContent = 'Loading…';
  try {
    const firstStart = !audio.ready;
    if (firstStart) pendingParameters.clear();
    await audio.start();
    if (firstStart && previous && previous.preset === desired) await audio.request('patch', previous);
    else if (firstStart && metadata.presets[desired] && desired !== metadata.defaultPreset) await audio.request('preset', { index: desired });
    setEnabled(true);
    $('sample-rate').textContent = `${(audio.context.sampleRate / 1000).toFixed(1)} kHz`;
  } catch (error) { showError(error.message); setEnabled(audio.ready); }
  finally {
    loading = false;
    setLibraryEnabled(true);
    $('start-audio').disabled = false;
    $('start-audio').textContent = audio.ready && audio.context?.state === 'running' ? 'Pause audio' : 'Start audio';
  }
}

// Read the same clock as the worklet. Keep a separate key state so ending a
// phrase cannot lift a note still held by a finger or the computer keyboard.
function followPhrase(events) {
  const notes = events.filter(event => event.kind !== 'pressure');
  let next = 0;
  function paint() {
    const now = audio.context?.currentTime;
    if (now == null) return clearDemoIndicator();
    while (next < notes.length && notes[next].time <= now) {
      const { note, kind } = notes[next++];
      document.querySelector('.key[data-note="' + note + '"]')?.classList.toggle('auditioned', kind === 'on');
    }
    if (next < notes.length) demoFrame = requestAnimationFrame(paint);
  }
  demoFrame = requestAnimationFrame(paint);
}

function clearDemoIndicator() {
  if (demoFrame) {
    cancelAnimationFrame(demoFrame);
    demoFrame = 0;
    document.querySelectorAll('.key.auditioned').forEach(key => key.classList.remove('auditioned'));
  }
  clearTimeout(demoEnd);
  demoEnd = 0;
  $('demo').textContent = 'Play phrase';
  $('demo').setAttribute('aria-pressed', 'false');
}

function stopDemo() {
  clearDemoIndicator();
  audio.send('panic');
  document.dispatchEvent(new CustomEvent('cs80-panic'));
}

async function playDemo() {
  if (loading) return;
  if (demoEnd) return stopDemo();
  if (!audio.ready || audio.context.state !== 'running') await toggleAudio();
  if (!audio.ready || audio.context.state !== 'running') return;
  stopDemo();
  flushParameters();
  const start = audio.context.currentTime + 0.12;
  const { events, duration } = audition({ ...metadata.presets[selectedPreset], panel: state.values }, start);
  if (!audio.send('schedule', { events })) return;
  $('demo').textContent = 'Stop phrase';
  $('demo').setAttribute('aria-pressed', 'true');
  followPhrase(events);
  demoEnd = setTimeout(clearDemoIndicator, (duration + 0.12) * 1000);
}

async function connectMidi() {
  if (!navigator.requestMIDIAccess) { showError('Web MIDI is unavailable in this browser. Use the on-screen keyboard, or try Chrome or Edge for a USB MIDI controller.'); return; }
  try {
    midiAccess ||= await navigator.requestMIDIAccess({ sysex: false });
    const bind = () => {
      let connected = 0;
      for (const input of midiAccess.inputs.values()) {
        if (input.state === 'connected') connected++;
        input.onmidimessage = ({ data }) => { if (audio.ready && audio.context.state === 'running') audio.send('midi', { data: Array.from(data) }); };
      }
      $('midi-connect').textContent = connected ? `MIDI · ${connected}` : 'MIDI · none';
    };
    midiAccess.onstatechange = (event) => { if (event.port?.type === 'input' && event.port.state === 'disconnected') stopDemo(); bind(); };
    bind();
    showError('');
  } catch (error) { showError(`MIDI access was not enabled: ${error.message}`); }
}

async function saveSession() {
  try {
    flushParameters();
    const snapshot = await audio.request('state');
    const patch = encodePatch(snapshot, metadata, audio.volume);
    const url = URL.createObjectURL(new Blob([JSON.stringify(patch, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = `${patch.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.cs80.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { showError(error.message); }
}

async function loadSession(file) {
  if (!file) return;
  try {
    if (file.size > 256 * 1024) throw new Error('This patch file is too large (maximum 256 KB).');
    const patch = decodePatch(JSON.parse(await file.text()), metadata);
    flushParameters();
    const restored = await audio.request('patch', patch);
    studio?.update(restored, { replaceDraft: true });
    stopDemo();
    if (Number.isFinite(patch.outputGain)) { audio.setVolume(patch.outputGain); $('output-gain').value = Math.round(audio.volume * 100); $('output-gain-value').textContent = `${Math.round(audio.volume * 100)}%`; }
    showError('');
  } catch (error) { showError(`Patch could not be loaded: ${error.message}`); }
  finally { $('session-file').value = ''; }
}

function setupTabs() {
  const tabs = [...document.querySelectorAll('[data-tab]')];
  function activate(tab) {
    for (const button of tabs) {
      const selected = button === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      $(`panel-${button.dataset.tab}`).hidden = !selected;
    }
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => activate(tab));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      activate(tabs[target]); tabs[target].focus();
    });
  });
}

async function main() {
  setEnabled(false);
  $('start-audio').disabled = true;
  const response = await fetch(new URL('./metadata.json', import.meta.url), { cache: 'no-cache' });
  if (!response.ok) throw new Error('The preset library could not be downloaded. Reload after the site finishes publishing.');
  metadata = await response.json();
  audio.sourceCommit = metadata.sourceCommit;
  selectedPreset = metadata.defaultPreset;
  for (const category of [...new Set(metadata.presets.map((preset) => preset.category))].sort()) $('category-filter').add(new Option(category, category));
  const roles = document.createElement('optgroup');
  roles.label = 'Film scoring roles';
  for (const [tag, label] of filmRoles) roles.append(new Option(label, tag));
  $('category-filter').append(roles);
  renderControls(); filterPresets(); describePreset(selectedPreset);
  studio = setupStudio({ audio, metadata, createControl: controlFor, showError });
  setupTabs();
  for (const [id, step] of [['previous', -1], ['next', 1]]) {
    $(id).addEventListener('click', () => {
      const index = filtered.indexOf(selectedPreset);
      const position = index < 0 ? (step > 0 ? 0 : filtered.length - 1) : (index + step + filtered.length) % filtered.length;
      if (filtered.length) choosePreset(filtered[position]);
    });
  }
  $('open-library').addEventListener('click', () => {
    $('library').showModal();
    $('preset-list').querySelector('.active')?.scrollIntoView({ block: 'center' });
    $('preset-search').select();
  });
  $('close-library').addEventListener('click', () => $('library').close());
  $('library').addEventListener('click', (event) => {
    if (event.target !== $('library')) return;
    const r = $('library').getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) $('library').close();
  });
  $('clear-filter').addEventListener('click', () => {
    $('preset-search').value = $('category-filter').value = '';
    filterPresets();
    $('preset-search').focus();
  });
  $('preset-search').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing && filtered.length) {
      event.preventDefault();
      presetButtons.get(filtered[0]).click();
    }
  });
  $('preset-search').addEventListener('input', filterPresets);
  $('category-filter').addEventListener('change', filterPresets);
  $('start-audio').addEventListener('click', toggleAudio);
  $('start-audio').disabled = false;
  $('panic').addEventListener('click', stopDemo);
  $('demo').disabled = false;
  $('demo').addEventListener('click', playDemo);
  $('midi-connect').addEventListener('click', connectMidi);
  $('output-gain').value = Math.round(audio.volume * 100);
  $('output-gain-value').textContent = `${Math.round(audio.volume * 100)}%`;
  $('output-gain').addEventListener('input', () => { audio.setVolume(Number($('output-gain').value) / 100); $('output-gain-value').textContent = `${Math.round(audio.volume * 100)}%`; });
  $('session-save').addEventListener('click', saveSession);
  $('session-load').addEventListener('click', () => $('session-file').click());
  $('session-file').addEventListener('change', () => loadSession($('session-file').files[0]));
  audio.addEventListener('state', ({ detail }) => updateState(detail));
  audio.addEventListener('phrase-stopped', clearDemoIndicator);
  audio.addEventListener('error', ({ detail }) => { showError(detail); setEnabled(false); $('start-audio').textContent = 'Start audio'; });
  audio.addEventListener('warning', ({ detail }) => showError(detail));
  audio.addEventListener('meter', ({ detail }) => {
    $('voice-count').textContent = String(detail.voices);
    const db = 20 * Math.log10(Math.max(1e-6, detail.peak * audio.volume));
    $('meter').style.setProperty('--peak', Math.max(0, Math.min(100, (db + 60) / 0.6)) + '%');
    $('performance-readout').textContent = db > -96 ? `Output ${db.toFixed(1)} dBFS` : 'Ready to play';
  });
  audio.addEventListener('status', ({ detail }) => {
    $('status-light').classList.toggle('active', detail === 'running');
    if (detail !== 'running') {
      $('meter').style.removeProperty('--peak');
      $('voice-count').textContent = '0';
      $('performance-readout').textContent = 'Start audio to play';
    }
    $('audio-status').textContent = { loading: 'Loading the circuit engine…', running: 'Audio running', suspended: 'Audio paused', closed: 'Audio stopped' }[detail] || detail;
    if (!loading) $('start-audio').textContent = detail === 'running' ? 'Pause audio' : 'Start audio';
  });
  window.addEventListener('blur', stopDemo);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopDemo(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') stopDemo(); });
  const { setupKeyboard } = await import('./keyboard.js');
  setupKeyboard({ audio });
  setupRibbon(audio);
  fetch(new URL('./build-info.json', import.meta.url)).then((r) => r.json()).then((info) => {
    const provenance = $('source-version');
    if (provenance) provenance.textContent = `Library ${metadata.revision} · Source ${info.sourceCommit.slice(0, 7)}`;
    $('source-link').href = info.sourceUrl;
  }).catch(() => {});
}

main().catch((error) => { showError(error.message); $('audio-status').textContent = 'Unable to load instrument'; });
