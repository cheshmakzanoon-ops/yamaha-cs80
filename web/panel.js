// The front panel is a second view of the same parameter bindings as Layers,
// Studio and All controls. Keep short printed legends separate from speech.
const sections = [
  ['VCO', [
    ['pwm_speed', 'Speed'], ['pwm_depth', 'PWM', 'green'], ['pw', 'PW', 'green'],
    ['pulse', 'Pulse', 'wave'], ['saw', 'Saw', 'wave'], ['noise', 'Noise', 'green'],
  ]],
  ['VCF', [
    ['hpf_cutoff', 'HPF', 'green'], ['hpf_res', 'Res H', 'red'],
    ['lpf_cutoff', 'LPF', 'green'], ['lpf_res', 'Res L', 'red'],
    ['f_il', 'IL', 'black'], ['f_al', 'AL', 'black'], ['f_a', 'A', 'black'],
    ['f_d', 'D', 'black'], ['f_r', 'R', 'yellow'],
  ]],
  ['VCA', [
    ['vcf_level', 'VCF'], ['sine', 'Sine'], ['v_a', 'A', 'black'], ['v_d', 'D', 'black'],
    ['v_s', 'S', 'black'], ['v_r', 'R', 'yellow'], ['v_level', 'Level'],
  ]],
  ['Initial', [['init_brill', 'Brill', 'green'], ['init_level', 'Level']]],
  ['After', [['after_brill', 'Brill', 'green'], ['after_level', 'Level']]],
];

function node(parent, tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  parent.append(element);
  return element;
}

export function buildPanel(metadata, createControl, select) {
  const panel = document.getElementById('controls-performance');
  const byId = new Map(metadata.params.map((d) => [d.id, d]));
  function group(row, title, items, prefix = '') {
    const section = node(row, 'section', 'bank');
    section.style.flex = items.length;
    section.dataset.section = title.toLowerCase();
    node(section, 'h3', 'rule', title);
    const strip = node(section, 'div', 'faders');
    for (const [id, caption, colour = 'ivory'] of items) {
      const definition = byId.get(prefix + id);
      const control = createControl(definition, 'panel');
      const input = control.querySelector('input,select');
      const legend = control.querySelector('label');
      const name = (prefix ? 'Layer ' + definition.channel + ' · ' + title + ' · ' : '') + legend.textContent;
      input.setAttribute('aria-label', name);
      control.title = name;
      control.className = 'lever ' + colour;
      legend.textContent = caption;
      if (colour === 'wave') {
        // Keep a native select for keyboard and screen-reader operation.
        // The rocker face toggles with a single tap.
        input.addEventListener('pointerdown', (event) => {
          if (event.button !== 0 || input.disabled) return;
          event.preventDefault();
          input.focus({ preventScroll: true });
          input.value = input.value === '1' ? '0' : '1';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
      strip.append(control);
    }
  }

  // On narrow panels keep both ranks aligned. A section change never
  // rebuilds controls, so held notes and edits survive the switch.
  const sectionsNav = node(panel, 'div', 'mobile-banks');
  const views = ['VCO', 'VCF', 'VCA', 'Touch', 'Tones'];
  for (const view of views) {
    const button = node(sectionsNav, 'button', 'button', view);
    button.setAttribute('aria-pressed', String(view === 'VCO'));
    button.addEventListener('click', () => {
      panel.dataset.view = view;
      for (const item of sectionsNav.children) item.setAttribute('aria-pressed', String(item === button));
    });
  }
  panel.dataset.view = 'VCO';
  for (const ch of [1, 2]) {
    const row = node(panel, 'div', 'rank');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Layer ' + ch);
    node(row, 'span', 'numeral', ch === 1 ? 'I' : 'II');
    for (const [title, items] of sections) group(row, title, items, 'ch' + ch + '_');
  }

  const deck = node(panel, 'div', 'rank deck');
  group(deck, 'Mix & tone', [
    ['mix', 'I / II', 'red'], ['detune', 'Detune'], ['brilliance', 'Brill', 'green'], ['resonance', 'Res', 'red'],
  ]);
  const selector = node(deck, 'section', 'selector');
  node(selector, 'h3', 'rule', 'Tone selector');
  const keys = node(selector, 'div', 'tone-keys');
  for (const ch of [0, 1]) {
    const row = node(keys, 'div', 'tone-row');
    node(row, 'span', 'tone-row-label', ch ? 'II' : 'I');
    for (let column = 0; column < 11; column++) {
      // Host addresses 0..21 interleave the original selector rows.
      const index = column * 2 + ch;
      const tone = metadata.presets[index];
      const caption = tone.name.split(': ').pop();
      const colour = ['straw','straw','rose',ch ? 'rose' : 'grey','straw','straw','straw','grey','jade','jade','jade'][column];
      const key = node(row, 'button', 'tone ' + colour);
      const parts = caption.split(/ (?=\d$)/);
      node(key, 'span', '', parts[0].replace('Clavichord', 'Clavi').replace('Harpsichord', 'Harpsi'));
      if (parts[1]) node(key, 'span', '', parts[1]);
      key.type = 'button';
      key.title = 'Recall ' + tone.name;
      key.setAttribute('aria-label', key.title);
      key.dataset.tone = index;
      key.addEventListener('click', () => select(index));
    }
  }
  group(deck, 'Expression', [
    ['portamento', 'Glide'], ['master_sustain', 'Sustain', 'yellow'], ['chorus_depth', 'Chorus', 'green'], ['fx_master_wet', 'FX wet'],
  ]);
}

// First contact establishes zero on a CS-80. Send temporary performance
// events to the engine, so a held bend cannot become a saved parameter edit.
export function setupRibbon(audio) {
  const strip = document.getElementById('pitch-strip');
  let contact;
  function send(displacement) {
    strip.value = Math.max(-1, Math.min(1, displacement));
    audio.send('ribbon', { value: Number(strip.value) });
  }
  function release(event) {
    if (event?.pointerId !== undefined && event.pointerId !== contact?.id) return;
    if (contact || strip.valueAsNumber !== 0) send(0);
    contact = null;
    strip.style.removeProperty('--finger');
  }
  strip.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (contact || event.button !== 0 || !audio.ready) return;
    strip.focus({ preventScroll: true });
    strip.setPointerCapture(event.pointerId);
    contact = { id: event.pointerId, x: event.clientX, bounds: strip.getBoundingClientRect() };
    move(event);
  });
  function move(event) {
    if (event.pointerId !== contact?.id) return;
    const { left, width } = contact.bounds;
    strip.style.setProperty('--finger', Math.min(100, Math.max(0, (event.clientX - left) * 100 / width)) + '%');
    send((event.clientX - contact.x) / width);
  }
  strip.addEventListener('pointermove', move);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup']) strip.addEventListener(type, release);
  strip.addEventListener('input', () => { if (!contact) send(strip.valueAsNumber); });
  strip.addEventListener('keydown', (event) => {
    if (contact || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    send(strip.valueAsNumber + (['ArrowRight', 'ArrowUp'].includes(event.key) ? .025 : -.025));
  });
  window.addEventListener('blur', release);
  document.addEventListener('cs80-panic', release);
  audio.addEventListener('status', release);
}
