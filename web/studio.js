// The editor follows the fixed ABI described by metadata.modern. The native
// bridge validates and commits the complete configuration atomically.
const SVG_NS = 'http://www.w3.org/2000/svg';
const sameValues = (a, b) => a?.length === b?.length && a.every((value, i) => value === b[i]);
const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (text, className = 'button') => {
  const node = element('button', className, text);
  node.type = 'button';
  return node;
};
const svgElement = (tag, attributes, text) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  if (text !== undefined) node.textContent = text;
  return node;
};

// Identical to cs80::modern::msegCurve in src/core/Mseg.h. Curvature belongs
// to the segment STARTING at a point; the last point has no outgoing segment.
function curveAt(position, curve) {
  if (Math.abs(curve) < 1e-4) return position;
  const exponent = 6.907755278982137 * curve;
  return Math.expm1(-exponent * position) / Math.expm1(-exponent);
}

export function setupStudio({ audio, metadata, createControl, showError }) {
  const panel = element('section', 'tab-panel studio-panel');
  panel.id = 'panel-studio';
  panel.hidden = true;
  panel.setAttribute('role', 'tabpanel');
  panel.setAttribute('aria-labelledby', 'tab-studio');
  const tab = button('Studio', 'panel-tab');
  tab.id = 'tab-studio';
  tab.dataset.tab = 'studio';
  tab.tabIndex = -1;
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-controls', panel.id);
  tab.setAttribute('aria-selected', 'false');
  document.querySelector('.panel-tabs').insertBefore(tab, document.getElementById('tab-help'));
  document.querySelector('.synth-panel').insertBefore(panel, document.querySelector('.panel-status'));
  if (!document.getElementById('studio-styles')) {
    const link = element('link');
    link.id = 'studio-styles';
    link.rel = 'stylesheet';
    link.href = new URL('./studio.css', import.meta.url).href;
    document.head.append(link);
  }

  const config = metadata.modern;
  const hasModern = metadata.browserFeatures?.modernConfig === true && config?.schema === 1 && config.defaults?.length === config.count;
  const hasScala = metadata.browserFeatures?.scala === true;
  const definitions = new Map(metadata.params.map((definition) => [definition.id, definition]));
  let current = null;
  let latestModern = hasModern ? [...config.defaults] : [];
  let draft = [...latestModern];
  let dirty = false;
  let saving = false;
  let importing = false;
  let tempoPending = false;
  let ready = false;
  const routeInputs = [];
  const shapes = [];
  const heading = element('div', 'panel-heading');
  heading.append(element('h3', '', 'Go a little deeper'), element('p', '', 'Route expression, draw envelopes, and explore alternate tunings.'));
  panel.append(heading);
  const readiness = element('p', 'studio-note studio-readiness', 'Start audio to edit the instrument.');
  readiness.setAttribute('role', 'status');
  panel.append(readiness);

  const modernSection = element('section', 'studio-section');
  const toolbar = element('div', 'studio-savebar');
  const editStatus = element('span', 'studio-edit-status', 'Routing and envelopes are up to date.');
  editStatus.setAttribute('role', 'status');
  const apply = button('Apply routing & envelopes', 'button primary');
  const revert = button('Discard edits', 'button quiet');
  toolbar.append(editStatus, revert, apply);
  const modernFields = element('fieldset', 'studio-fieldset');
  modernFields.disabled = true;
  if (hasModern) modernSection.append(element('p', 'studio-note', 'Apply routing and envelope edits before Save to include them in the patch.'));
  modernSection.append(toolbar, modernFields);
  panel.append(modernSection);

  function select(names, label, id) {
    const input = element('select');
    if (id) input.id = id;
    input.setAttribute('aria-label', label);
    names.forEach((name, value) => input.add(new Option(name, value)));
    return input;
  }

  function numeric(label, min, max, step, id) {
    const input = element('input');
    input.type = 'number';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.setAttribute('aria-label', label);
    if (id) input.id = id;
    return input;
  }

  function labeled(label, input) {
    const wrapper = element('label', 'studio-field');
    wrapper.append(element('span', '', label), input);
    return wrapper;
  }

  function refreshEnabled() {
    ready = Boolean(audio.ready && current);
    const locked = !ready || saving || importing;
    modernFields.disabled = locked || !hasModern;
    tuningFields.disabled = locked || !hasScala;
    tempoFields.disabled = locked || tempoPending;
    apply.disabled = locked || !dirty || !hasModern;
    revert.disabled = locked || !dirty || !hasModern;
    readiness.hidden = ready;
    importButton.disabled = locked || !scaleFile.files?.length || !hasScala;
  }

  function markDirty() {
    dirty = !sameValues(draft, latestModern);
    editStatus.textContent = dirty ? 'Unapplied routing or envelope edits.' : 'Routing and envelopes are up to date.';
    refreshEnabled();
  }

  function patchField(index, input, after) {
    input.addEventListener('change', () => {
      draft[index] = input.value === '' ? NaN : Number(input.value);
      after?.();
      markDirty();
    });
  }

  function drawShape(shape) {
    const at = shape.at;
    const count = draft[at];
    const points = [];
    if (Number.isInteger(count) && count >= 2 && count <= config.maxPoints) {
      for (let i = 0; i < count; i++) points.push(draft.slice(at + 7 + i * 3, at + 10 + i * 3));
    }
    const valid = Number.isInteger(count) && count >= 2 && count <= config.maxPoints
      && points.every((p, i) => p.every(Number.isFinite) && p[0] >= (i ? points[i - 1][0] : 0) && p[0] <= 64 && p[1] >= 0 && p[1] <= 1 && Math.abs(p[2]) <= 1);
    shape.graph.replaceChildren();
    if (!valid) {
      shape.graph.append(svgElement('text', { x: 24, y: 90, class: 'studio-graph-label' }, 'Enter valid, ordered points to preview this envelope.'));
      return;
    }
    const width = 536, left = 42, top = 17, height = 126;
    const duration = points.at(-1)[0];
    const x = (time) => left + (duration > 0 ? time / duration : 0) * width;
    const y = (level) => top + (1 - level) * height;
    const bipolar = Boolean(draft[at + 6]);
    shape.graph.append(svgElement('title', {}, `MSEG ${shape.index + 1}: ${count} points over ${duration} ${draft[at + 5] ? 'beats' : 'seconds'}; ${bipolar ? 'bipolar' : 'unipolar'}.`));
    for (const level of [0, 0.5, 1]) {
      shape.graph.append(svgElement('line', { x1: left, x2: left + width, y1: y(level), y2: y(level), class: 'studio-graph-grid' }));
      shape.graph.append(svgElement('text', { x: left - 10, y: y(level) + 4, 'text-anchor': 'end', class: 'studio-graph-label' }, String(bipolar ? level * 2 - 1 : level)));
    }
    if (draft[at + 3] !== 0) {
      const start = points[draft[at + 1]], end = points[draft[at + 2]];
      if (start && end) shape.graph.append(svgElement('rect', { x: x(start[0]), y: top, width: Math.max(2, x(end[0]) - x(start[0])), height, class: 'studio-graph-loop' }));
    }
    const path = [`M ${x(points[0][0])} ${y(points[0][1])}`];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      for (let sample = 1; sample <= 32; sample++) {
        const fraction = sample / 32;
        const level = a[1] + (b[1] - a[1]) * curveAt(fraction, a[2]);
        path.push(`L ${x(a[0] + (b[0] - a[0]) * fraction)} ${y(level)}`);
      }
    }
    shape.graph.append(svgElement('path', { d: path.join(' '), class: 'studio-graph-curve', fill: 'none' }));
    points.forEach((point, index) => {
      const dot = svgElement('circle', { cx: x(point[0]), cy: y(point[1]), r: 3.5, class: 'studio-graph-point' });
      dot.append(svgElement('title', {}, `Point ${index + 1}: time ${point[0]}, level ${point[1]}, curve ${point[2]}`));
      shape.graph.append(dot);
    });
    shape.graph.append(svgElement('text', { x: left, y: 165, class: 'studio-graph-label' }, '0'));
    shape.graph.append(svgElement('text', { x: left + width, y: 165, 'text-anchor': 'end', class: 'studio-graph-label' }, `${Number(duration.toFixed(3))} ${draft[at + 5] ? 'beats' : 's'}`));
    shape.units.textContent = draft[at + 5] ? 'Time (beats)' : 'Time (seconds)';
  }

  function renderPoints(shape) {
    const at = shape.at;
    const count = draft[at];
    if (!Number.isInteger(count) || count < 2 || count > config.maxPoints) return;
    shape.renderedCount = count;
    shape.body.replaceChildren();
    for (let i = 0; i < count; i++) {
      const row = element('tr');
      const number = element('th', '', String(i + 1));
      number.scope = 'row';
      row.append(number);
      for (let component = 0; component < 3; component++) {
        const name = ['time', 'level', 'curve'][component];
        const input = numeric(`MSEG ${shape.index + 1}, point ${i + 1}, ${name}`, component === 2 ? -1 : 0, component === 0 ? 64 : 1, 'any');
        input.value = String(Number(draft[at + 7 + i * 3 + component].toFixed(5)));
        if (i === 0 && component === 0) {
          input.readOnly = true;
          input.title = 'The first point starts at zero.';
        }
        if (i === count - 1 && component === 2) {
          input.readOnly = true;
          input.title = 'The final point has no outgoing segment.';
        }
        patchField(at + 7 + i * 3 + component, input, () => drawShape(shape));
        const cell = element('td');
        cell.append(input);
        row.append(cell);
      }
      shape.body.append(row);
    }
    for (const input of [shape.loopStart, shape.loopEnd]) input.max = String(count);
    drawShape(shape);
  }

  function paintModern() {
    for (const { input, at } of routeInputs) input.value = String(draft[at]);
    for (const shape of shapes) {
      shape.count.value = String(draft[shape.at]);
      shape.loopStart.value = String(draft[shape.at + 1] + 1);
      shape.loopEnd.value = String(draft[shape.at + 2] + 1);
      shape.fields.forEach(({ input, offset }) => { input.value = String(draft[shape.at + offset]); });
      renderPoints(shape);
    }
  }

  if (hasModern) {
    modernFields.append(element('h4', 'studio-section-title', 'Modulation matrix'), element('p', 'studio-note', 'Choose a source and destination, then set the amount. Via multiplies the source; None leaves it unchanged. Amount sliders take effect immediately. Apply commits routing and envelope edits together.'));
    const routes = element('div', 'studio-routes');
    for (let route = 0; route < config.slots; route++) {
      const row = element('div', 'studio-route');
      row.append(element('span', 'studio-route-number', String(route + 1).padStart(2, '0')));
      [config.sourceNames, config.sourceNames, config.destinationNames, config.targetNames].forEach((names, component) => {
        const label = ['Source', 'Via', 'Destination', 'Target'][component];
        const input = select(names, `Route ${route + 1} ${label.toLowerCase()}`, `studio-route-${route + 1}-${component}`);
        const at = config.slotOffset + route * config.slotStride + component;
        patchField(at, input);
        routeInputs.push({ input, at });
        row.append(labeled(label, input));
      });
      const amount = definitions.get(`mod${route + 1}_amount`);
      if (amount) row.append(createControl(amount, 'studio'));
      routes.append(row);
    }
    modernFields.append(routes);
    const curves = element('details', 'studio-details');
    curves.append(element('summary', '', 'Expression response curves'));
    const curveControls = element('div', 'studio-parameter-grid');
    for (const id of ['mod_velocity_curve', 'mod_pressure_curve', 'mod_wheel_curve', 'mod_key_curve']) {
      if (definitions.has(id)) curveControls.append(createControl(definitions.get(id), 'studio'));
    }
    curves.append(curveControls);
    modernFields.append(curves, element('h4', 'studio-section-title', 'Multi-segment envelopes'), element('p', 'studio-note', 'Route MSEG 1, 2, or 3 in the matrix to hear an envelope. Time is absolute from the start, up to 64 seconds or beats. The highlighted span is the loop region; equal start and end points hold a sustain level.'));
    for (let index = 0; index < config.msegs; index++) {
      const at = config.msegOffset + index * config.msegStride;
      const details = element('details', 'studio-details studio-shape');
      details.open = index === 0;
      details.append(element('summary', '', `MSEG ${index + 1}`));
      const settings = element('div', 'studio-shape-settings');
      const count = numeric(`MSEG ${index + 1} point count`, 2, config.maxPoints, 1);
      const loopStart = numeric(`MSEG ${index + 1} loop start point`, 1, config.maxPoints, 1);
      const loopEnd = numeric(`MSEG ${index + 1} loop end point`, 1, config.maxPoints, 1);
      const graph = svgElement('svg', { viewBox: '0 0 600 180', class: 'studio-graph', role: 'img', 'aria-label': `MSEG ${index + 1} envelope preview` });
      const shape = { index, at, count, loopStart, loopEnd, graph, fields: [], body: element('tbody'), units: element('th', '', 'Time (seconds)') };
      shapes.push(shape);
      count.title = 'Increasing the point count appends points at the end; decreasing it removes end points.';
      count.addEventListener('change', () => {
        const previousCount = shape.renderedCount ?? draft[at];
        const next = count.value === '' ? NaN : Number(count.value);
        if (Number.isInteger(next) && next >= 2 && next <= config.maxPoints && Number.isInteger(previousCount) && previousCount >= 2) {
          for (let point = previousCount; point < next; point++) {
            const previous = at + 7 + (point - 1) * 3;
            const pos = previous + 3;
            draft[pos] = Math.min(64, draft[previous] + 0.25);
            draft[pos + 1] = draft[previous + 1];
            draft[pos + 2] = 0;
          }
          draft[at + 1] = Math.min(draft[at + 1], next - 1);
          draft[at + 2] = Math.min(draft[at + 2], next - 1);
          // Removed points must not leave an invalid hidden value in the
          // fixed-size payload; native snapshots also zero unused points.
          draft.fill(0, at + 7 + next * 3, at + 7 + config.maxPoints * 3);
        }
        draft[at] = next;
        if (Number.isInteger(next) && next >= 2 && next <= config.maxPoints) {
          loopStart.value = String(draft[at + 1] + 1);
          loopEnd.value = String(draft[at + 2] + 1);
          renderPoints(shape);
        } else drawShape(shape);
        markDirty();
      });
      settings.append(labeled('Points (2–32)', count));
      [[3, 'Loop', config.loopNames], [4, 'Trigger', config.triggerNames], [5, 'Time base', ['Seconds', 'Beats · tempo sync']], [6, 'Output', ['Unipolar · 0 to 1', 'Bipolar · −1 to 1']]].forEach(([offset, label, names]) => {
        const input = select(names, `MSEG ${index + 1} ${label.toLowerCase()}`);
        shape.fields.push({ input, offset });
        patchField(at + offset, input, () => drawShape(shape));
        settings.append(labeled(label, input));
      });
      for (const [input, offset, label] of [[loopStart, 1, 'Loop start point'], [loopEnd, 2, 'Loop end point']]) {
        input.addEventListener('change', () => {
          draft[at + offset] = input.value === '' ? NaN : Number(input.value) - 1;
          drawShape(shape);
          markDirty();
        });
        settings.append(labeled(label, input));
      }
      const rate = definitions.get(`mseg${index + 1}_rate`);
      if (rate) settings.append(createControl(rate, 'studio'));
      details.append(settings, graph);
      const scroll = element('div', 'studio-points-scroll');
      const table = element('table', 'studio-points');
      const thead = element('thead');
      const header = element('tr');
      header.append(element('th', '', 'Point'), shape.units, element('th', '', 'Level (0–1)'), element('th', '', 'Curve (−1 to 1)'));
      thead.append(header);
      table.append(thead, shape.body);
      scroll.append(table);
      details.append(scroll, element('p', 'studio-note', 'Curve controls the segment after that point: 0 is straight, positive changes earlier, negative changes later. Point times must stay in order; equal times make a step.'));
      modernFields.append(details);
    }
    paintModern();
  } else {
    modernFields.append(element('p', 'studio-note', 'Routing and envelope editing are unavailable in this engine build.'));
    toolbar.hidden = true;
  }

  function validateModern() {
    if (draft.length !== config.count || !draft.every(Number.isFinite)) throw new Error('Every routing and envelope field needs a finite number.');
    for (const shape of shapes) {
      const at = shape.at, count = draft[at];
      const name = `MSEG ${shape.index + 1}`;
      if (!Number.isInteger(count) || count < 2 || count > config.maxPoints) throw new Error(`${name} needs 2–${config.maxPoints} points.`);
      const start = draft[at + 1], end = draft[at + 2];
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end >= count) throw new Error(`${name}: loop points must be inside the envelope, with the end at or after the start.`);
      let previous = 0;
      for (let point = 0; point < count; point++) {
        const [time, level, curve] = draft.slice(at + 7 + point * 3, at + 10 + point * 3);
        if ((point === 0 && time !== 0) || time < previous || time > 64) throw new Error(`${name}, point ${point + 1}: times must start at 0 and stay in order, up to 64.`);
        if (level < 0 || level > 1 || Math.abs(curve) > 1) throw new Error(`${name}, point ${point + 1}: level must be 0–1 and curve −1 to 1.`);
        previous = time;
      }
    }
  }

  apply.addEventListener('click', async () => {
    if (!ready || saving || importing || !dirty) return;
    try {
      validateModern();
      saving = true;
      refreshEnabled();
      editStatus.textContent = 'Applying routing and envelopes…';
      const result = await audio.request('modern', { values: [...draft] });
      latestModern = [...result.modern];
      draft = [...latestModern];
      dirty = false;
      paintModern();
      editStatus.textContent = 'Routing and envelopes applied.';
      showError('');
    } catch (error) {
      editStatus.textContent = 'Edits have not been applied.';
      showError(error.message);
    } finally {
      saving = false;
      refreshEnabled();
    }
  });
  revert.addEventListener('click', () => {
    draft = [...latestModern];
    paintModern();
    markDirty();
  });

  const tempoSection = element('section', 'studio-section');
  tempoSection.append(element('h4', 'studio-section-title', 'Session tempo'));
  const tempoFields = element('fieldset', 'studio-fieldset studio-tempo');
  tempoFields.disabled = true;
  const tempo = numeric('Session tempo in beats per minute', 20, 400, 'any', 'studio-tempo');
  tempo.value = '120';
  const tempoButton = button('Set tempo');
  const tempoStatus = element('span', 'studio-note');
  tempoStatus.setAttribute('role', 'status');
  tempoFields.append(labeled('Tempo (BPM)', tempo), tempoButton, tempoStatus);
  tempoSection.append(tempoFields, element('p', 'studio-note', 'Used by beat-synced MSEGs and tempo-synced effects. The arpeggiator has its own rate control.'));
  panel.append(tempoSection);
  tempoButton.addEventListener('click', async () => {
    const value = Number(tempo.value);
    if (!tempo.value || !Number.isFinite(value) || value < 20 || value > 400) return showError('Session tempo must be between 20 and 400 BPM.');
    if (!ready || tempoPending || importing) return;
    try {
      tempoPending = true;
      refreshEnabled();
      const result = await audio.request('tempo', { value });
      tempo.value = String(result.tempo);
      tempoStatus.textContent = `${result.tempo} BPM applied.`;
      showError('');
    } catch (error) { showError(error.message); }
    finally { tempoPending = false; refreshEnabled(); }
  });

  const tuningSection = element('section', 'studio-section');
  tuningSection.append(element('h4', 'studio-section-title', 'Scala tuning'), element('p', 'studio-note', 'Import a .scl scale and an optional .kbm keyboard mapping. Audio pauses briefly and held notes stop while the tuning is loaded. Files stay in your browser.'));
  const tuningFields = element('fieldset', 'studio-fieldset');
  tuningFields.disabled = true;
  const tuningControls = element('div', 'studio-parameter-grid');
  for (const id of ['tuning_mode', 'tuning_ref']) if (definitions.has(id)) {
    const control = createControl(definitions.get(id), 'studio');
    // A connected external MTS-ESP client is a native plug-in feature. Saved
    // patches may still display its value, but the browser cannot select it.
    if (id === 'tuning_mode') for (const option of control.querySelectorAll('option')) if (option.value === '2') option.disabled = true;
    tuningControls.append(control);
  }
  const fileGrid = element('div', 'studio-file-grid');
  const scaleFile = element('input');
  scaleFile.type = 'file';
  scaleFile.accept = '.scl,text/plain';
  scaleFile.id = 'studio-scale-file';
  const mappingFile = element('input');
  mappingFile.type = 'file';
  mappingFile.accept = '.kbm,text/plain';
  mappingFile.id = 'studio-mapping-file';
  fileGrid.append(labeled('Scala scale (.scl)', scaleFile), labeled('Keyboard map (.kbm, optional)', mappingFile));
  const importButton = button('Load tuning', 'button primary');
  const clearMapping = button('Clear mapping file', 'button quiet');
  const fileActions = element('div', 'studio-file-actions');
  fileActions.append(importButton, clearMapping);
  clearMapping.addEventListener('click', () => { mappingFile.value = ''; });
  const tuningStatus = element('p', 'studio-note');
  tuningStatus.setAttribute('role', 'status');
  tuningFields.append(tuningControls, fileGrid, fileActions, tuningStatus);
  tuningSection.append(tuningFields, element('p', 'studio-note', 'External MTS-ESP connections are unavailable in the browser. Scale and mapping data are included when you save your browser patch.'));
  if (!hasScala) tuningSection.append(element('p', 'studio-note', 'Scala import is unavailable in this engine build.'));
  panel.append(tuningSection);
  scaleFile.addEventListener('change', refreshEnabled);
  importButton.addEventListener('click', async () => {
    if (!ready || importing || !scaleFile.files?.length) return;
    const wasRunning = audio.context?.state === 'running';
    let paused = false;
    try {
      importing = true;
      refreshEnabled();
      const readTextBytes = async (file) => {
        if (file.size > 65536) throw new Error(`${file.name} is too large. Scala and KBM files may each contain at most 64 KiB.`);
        const bytes = new TextEncoder().encode(await file.text());
        if (!bytes.length || bytes.length > 65536) throw new Error(`${file.name} must contain 1–65,536 bytes of text.`);
        return Array.from(bytes);
      };
      const sclBytes = await readTextBytes(scaleFile.files[0]);
      const kbmBytes = mappingFile.files?.length ? await readTextBytes(mappingFile.files[0]) : [];
      // Parsing Scala text allocates in the native parser. Suspend rendering
      // before sending it, preserving the engine and complete instrument state.
      if (audio.context?.state === 'running') { await audio.pause(); paused = true; }
      if (audio.context?.state !== 'suspended') throw new Error('Audio could not be suspended for tuning import.');
      tuningStatus.textContent = 'Loading scale and keyboard mapping…';
      const result = await audio.request('scala', { sclBytes, kbmBytes, suspended: true });
      update(result);
      showError('');
    } catch (error) {
      showError(error.message);
    } finally {
      try { if (wasRunning && paused && audio.ready) await audio.start(); }
      catch (error) { showError(`Tuning import finished, but audio could not resume: ${error.message}`); }
      importing = false;
      refreshEnabled();
    }
  });

  function update(state, { replaceDraft = false } = {}) {
    if (!state) return;
    current = state;
    if (hasModern && Array.isArray(state.modern) && state.modern.length === config.count) {
      const changed = !sameValues(state.modern, latestModern);
      latestModern = [...state.modern];
      // A full patch import is an explicit replacement even when its routing
      // equals the current engine state. Ordinary replies preserve a local
      // unapplied draft when the authoritative configuration is unchanged.
      if (replaceDraft || (!saving && changed)) {
        draft = [...latestModern];
        dirty = false;
        paintModern();
        editStatus.textContent = replaceDraft || changed ? 'Routing and envelopes loaded.' : 'Routing and envelopes are up to date.';
      }
    }
    if (Number.isFinite(state.tempo) && document.activeElement !== tempo && !tempoPending) tempo.value = String(state.tempo);
    const mode = state.values?.[definitions.get('tuning_mode')?.index] ?? 0;
    const mapped = state.tuning?.slice(metadata.tuning?.mappedOffset ?? 128).filter((value) => value !== 0).length;
    tuningStatus.textContent = mode === 1
      ? `Scala table active${Number.isInteger(mapped) ? ` · ${mapped} of 128 MIDI keys mapped` : ''}.`
      : mode === 2 ? 'Saved MTS table selected. External MTS-ESP updates are unavailable.' : 'Equal temperament · 12 notes per octave.';
    refreshEnabled();
  }

  audio.addEventListener('status', refreshEnabled);
  refreshEnabled();
  return { update };
}
