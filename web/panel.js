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

export function buildPanel(metadata, createControl) {
  const panel = document.getElementById('controls-performance');
  const byId = new Map(metadata.params.map((d) => [d.id, d]));
  function group(row, title, items, prefix = '') {
    const section = node(row, 'section', 'bank');
    section.style.flex = items.length;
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
      strip.append(control);
    }
  }

  for (const ch of [1, 2]) {
    const row = node(panel, 'div', 'rank');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Layer ' + ch);
    node(row, 'span', 'numeral', ch === 1 ? 'I' : 'II');
    for (const [title, items] of sections) group(row, title, items, 'ch' + ch + '_');
  }
}
