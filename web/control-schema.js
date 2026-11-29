// Names follow the existing core/native UI definitions. Array indices are the
// actual saved parameter values. Non-zero-based choices deliberately have
// holes: forEach skips them while choices[value] remains a valid lookup.
// Sources: Params.h, UiComponents.cpp, KeyboardTuningPage.cpp, ModulationLfo.h,
// FxModels.h, CinematicFxModels.h, InstrumentBody{,Variants,Materials}.h.

const immutable = (values) => Object.freeze(values);
const onOff = immutable(['Off', 'On']);
const feet = immutable(["16′", "8′", "5⅓′", "4′", "2⅔′", "2′"]);
const classicEffects = immutable(['Off', 'Chorus', 'Phaser', 'Tape delay', 'Plate reverb', 'Drive']);
const modernEffects = immutable(['Classic', 'BBD ensemble', 'Spring reverb', 'Plate reverb', 'Tape echo', 'Drive']);
const cinematicEffects = immutable(['Standard', 'Lush hall', 'Shimmer reverb', 'Ping-pong delay', 'Dimension chorus', 'Analog flanger', 'Studio EQ & width', 'Bus compressor']);
const lfoWaves = immutable(['Sine', 'Triangle', 'Saw up', 'Saw down', 'Square', 'Sample & hold', 'Smooth random']);
const lfoDestinations = immutable(['Off', 'Pitch', 'Filter cutoff', 'Amplifier', 'Pan', 'Pulse width']);
const bodyModels = immutable(['Off', 'Piano strings', 'Tine electric piano', 'Reed electric piano', 'Clavichord', 'Harpsichord', 'Nylon strings', 'Steel strings', 'Plucked bass', 'Bowed strings', 'Flute', 'Clarinet', 'Oboe', 'Bassoon', 'Brass', 'Organ', 'Bell', 'Vibraphone', 'Marimba', 'Celesta']);
const bodyVariants = immutable(['Standard', 'Xylophone bar', 'Steelpan shell', 'Choir ah', 'Choir oo']);
const bodyMaterials = immutable(['Standard', 'Tubular bell', 'Gong plate', 'Temple bell', 'Agogo bell', 'Music box comb', 'Kalimba tine', 'Banjo membrane', 'Koto bridge', 'Harp soundboard']);

function indexedChoices(first, last, label) {
  const values = new Array(last + 1);
  for (let value = first; value <= last; value++) values[value] = label(value);
  return immutable(values);
}

const choices = Object.freeze({
  glide_mode: immutable(['Off', 'Portamento', 'Glissando']),
  sustain_mode: immutable(['Mode I', 'Mode II']),
  sub_wave: immutable(['Sine', 'Triangle', 'Saw up', 'Square', 'Sample & hold', 'Random']),
  sub_original_mode: immutable(['Extended', 'Original']),
  sub_original_function: immutable(['Sine', 'Saw down', 'Saw up', 'Square', 'Noise', 'External input']),
  chorus_on: onOff,
  chorus_mode: immutable(['Chorus', 'Tremolo']),
  output_mode: immutable(['Mono', 'Stereo']),
  mpe_on: onOff,
  arp_on: onOff,
  arp_mode: immutable(['Up', 'Down', 'Up / down', 'Random', 'Played order']),
  arp_octaves: indexedChoices(1, 4, (value) => `${value} ${value === 1 ? 'octave' : 'octaves'}`),
  footswitch_plugged: immutable(['Unplugged', 'Plugged']),
  footswitch_pressed: immutable(['Released', 'Pressed']),
  sustain_assign: immutable(['Unassigned', 'Assigned']),
  glide_assign: immutable(['Unassigned', 'Assigned']),
  foot_mode: immutable(['Expression', 'Expression / wah']),
  output_level: immutable(['Low', 'High']),
  parity_mode: immutable(['Off · reserved', 'On · reserved']),
  source_performance: immutable(['Off · reserved', 'Circuit engine']),
  drift_model: immutable(['Thermal drift', 'Worn unit · sine drift']),
  oversampling: immutable(['Eco · 2×', 'Standard · 2×', 'HQ · 8×']),
  output_jack: immutable(['Left / right jacks', 'General · mono jack', 'Headphones']),
  kas_scan_timing: onOff,
  ribbon_cc_enable: onOff,
  ribbon_cc: indexedChoices(1, 119, (value) => `CC ${value}`),
  tuning_mode: immutable(['Equal temperament · 12-TET', 'Scala / KBM table', 'External MTS-ESP · unavailable']),
  voice_mode: immutable(['8 voices', '16 voices · two instruments', 'Unison ×2', 'Unison ×4', 'Unison ×8']),
  fx_gain_comp: onOff,
  fx_master_bypass: immutable(['Effects active', 'Effects bypassed']),
});

/** Returns labels indexed by the true core value, or null for continuous data. */
export function choicesFor(definition) {
  const id = definition.id;
  let values = choices[id];
  if (!values && /^ch[12]_(saw|pulse|hpf_on|lpf_on)$/.test(id)) values = onOff;
  if (!values && /^ch[12]_feet$/.test(id)) values = feet;
  if (!values && /^lfo[123]_wave$/.test(id)) values = lfoWaves;
  if (!values && /^lfo[123]_dest$/.test(id)) values = lfoDestinations;
  if (!values && /^fx[1-4]_type$/.test(id)) values = classicEffects;
  if (!values && /^fx[1-4]_model$/.test(id)) values = modernEffects;
  if (!values && /^fx[1-4]_ext_model$/.test(id)) values = cinematicEffects;
  if (!values && /^fx[1-4]_sync$/.test(id)) values = onOff;
  if (!values && /^fx[1-4]_oversampling$/.test(id)) values = immutable(['1×', '2×', '4×', '8×']);
  if (!values && /^body[12]_model$/.test(id)) values = bodyModels;
  if (!values && /^body[12]_variant$/.test(id)) values = bodyVariants;
  if (!values && /^body[12]_material$/.test(id)) values = bodyMaterials;
  // If the C++ roster changes, do not silently label new enum values with an
  // older table. Continuous control remains available until the UI is updated.
  if (!values || values.length !== definition.max + 1 || !(definition.min in values)) return null;
  return values;
}

const friendly = Object.freeze({
  master_tune: 'Master tuning', detune: 'Layer II detune', mix: 'Layer I / II mix',
  brilliance: 'Brilliance', resonance: 'Resonance', master_sustain: 'Master sustain',
  volume: 'Instrument volume', init_bend: 'Initial pitch bend', portamento: 'Glide time',
  glide_mode: 'Glide mode', sustain_mode: 'Sustain mode', key_release: 'Key release',
  ribbon: 'Pitch ribbon', sub_wave: 'Extended waveform', sub_speed: 'Extended rate',
  sub_original_mode: 'Sub oscillator mode', sub_original_function: 'Original waveform',
  sub_original_speed: 'Original rate', sub_ext_level: 'External input level',
  sub_vco: 'Pitch depth', sub_vcf: 'Filter depth', sub_vca: 'Amplitude depth',
  sub_at_speed: 'Aftertouch to rate', sub_at_vco: 'Aftertouch to pitch', sub_at_vcf: 'Aftertouch to filter',
  ring_speed: 'Ring frequency', ring_depth: 'Ring depth', ring_attack: 'Ring attack',
  ring_decay: 'Ring decay', ring_amount: 'Ring modulation', chorus_on: 'Chorus / tremolo',
  chorus_mode: 'Chorus mode', chorus_speed: 'Chorus rate', chorus_depth: 'Chorus depth',
  output_mode: 'Stereo output', output_level: 'Output level', output_jack: 'Listening output',
  voice_dispersion: 'Voice variation', drift: 'Analog drift', analog_noise: 'Analog noise',
  mpe_on: 'MPE', pitch_bend_range: 'Pitch bend range', mpe_bend_range: 'MPE bend range',
  tuning_ref: 'A4 tuning', modwheel_sub: 'Mod wheel to sub', modwheel_vcf: 'Mod wheel to filter',
  arp_on: 'Arpeggiator', arp_mode: 'Arpeggio pattern', arp_rate: 'Arpeggio rate', arp_octaves: 'Arpeggio range',
  macro1: 'Brightness macro', macro2: 'Motion macro', macro3: 'Width macro', macro4: 'Space macro',
  parity_mode: 'Reserved policy', source_performance: 'Fixed circuit engine',
  drift_model: 'Drift model', oversampling: 'Engine quality', kas_scan_timing: 'Keyboard scan timing',
  velocity_curve: 'Velocity curve', pressure_curve: 'Pressure curve', pressure_threshold: 'Pressure threshold',
  ribbon_cc_enable: 'MIDI ribbon control', ribbon_cc: 'Ribbon controller',
  tuning_mode: 'Tuning source', voice_mode: 'Voice mode', unison_detune: 'Unison detune',
  footswitch_plugged: 'Footswitch plug', footswitch_pressed: 'Footswitch state',
  sustain_assign: 'Sustain assignment', glide_assign: 'Glide assignment', foot_mode: 'Foot pedal mode',
  fx_gain_comp: 'FX loudness match', fx_master_wet: 'Master FX wet', fx_master_bypass: 'FX bypass',
  saw: 'Saw wave', pulse: 'Pulse wave', sine: 'Sine level', noise: 'Noise level', pw: 'Pulse width',
  pwm_speed: 'PWM rate', pwm_depth: 'PWM depth', feet: 'Oscillator register',
  hpf_cutoff: 'High-pass cutoff', hpf_res: 'High-pass resonance', hpf_on: 'High-pass filter',
  lpf_cutoff: 'Low-pass cutoff', lpf_res: 'Low-pass resonance', lpf_on: 'Low-pass filter',
  f_il: 'Initial level', f_al: 'Attack level', f_a: 'Attack', f_d: 'Decay', f_r: 'Release',
  vcf_level: 'Filtered signal level', v_a: 'Attack', v_d: 'Decay', v_s: 'Sustain', v_r: 'Release',
  v_level: 'Layer level', init_brill: 'Velocity to brilliance', init_level: 'Velocity to level',
  after_brill: 'Aftertouch to brilliance', after_level: 'Aftertouch to level', pan: 'Pan',
});

const modernParameterNames = Object.freeze({
  a: ['Unused', 'Rate', 'Decay', 'Decay', 'Time', 'Drive'],
  b: ['Unused', 'Depth', 'Tone', 'Brightness', 'Repeats', 'Tone'],
});
const cinematicParameterNames = Object.freeze({
  a: ['Unused', 'Decay', 'Decay', 'Time', 'Rate', 'Rate', 'Low', 'Amount'],
  b: ['Unused', 'Size', 'Shimmer', 'Feedback', 'Depth', 'Depth', 'Presence', 'Punch'],
  c: ['Unused', 'Damping', 'Tone', 'Tone', 'Width', 'Feedback', 'Air', 'Ratio'],
  d: ['Unused', 'Pre-delay', 'Fifth / modulation', 'Spread', 'Warmth', 'Manual', 'Width', 'Warmth'],
});

/** Optional valuesById gives FX A/B/C/D their currently selected model's names. */
export function friendlyLabel(definition, valuesById) {
  const id = definition.id;
  const local = id.replace(/^ch[12]_/, '');
  if (friendly[id] || friendly[local]) return friendly[id] || friendly[local];
  const fx = /^fx([1-4])_(.+)$/.exec(id);
  if (fx) {
    const [, slot, suffix] = fx;
    const fields = { type: 'Classic effect', model: 'Modern effect', ext_model: 'Cinematic effect', mix: 'Wet mix', oversampling: 'Drive oversampling', sync: 'Tempo sync' };
    if (fields[suffix]) return `Slot ${slot} · ${fields[suffix]}`;
    const parameter = /^param_([abcd])$/.exec(suffix)?.[1];
    if (parameter && valuesById) {
      const extended = Math.round(valuesById[`fx${slot}_ext_model`] || 0);
      const modern = Math.round(valuesById[`fx${slot}_model`] || 0);
      const name = extended > 0 ? cinematicParameterNames[parameter]?.[extended] : modernParameterNames[parameter]?.[modern] || 'Unused';
      return `Slot ${slot} · ${name || `Parameter ${parameter.toUpperCase()}`}`;
    }
    if (parameter) return `Slot ${slot} · Parameter ${parameter.toUpperCase()}`;
  }
  const lfo = /^lfo([123])_(rate|depth|dest|wave)$/.exec(id);
  if (lfo) return `LFO ${lfo[1]} · ${{ rate: 'Rate', depth: 'Depth', dest: 'Destination', wave: 'Waveform' }[lfo[2]]}`;
  const mseg = /^mseg([123])_rate$/.exec(id);
  if (mseg) return `MSEG ${mseg[1]} rate`;
  const route = /^mod(\d+)_amount$/.exec(id);
  if (route) return `Route ${route[1]} amount`;
  const body = /^body([12])_(.+)$/.exec(id);
  if (body) {
    const names = { model: 'Model (next note)', mix: 'Mix', brightness: 'Brightness', decay: 'Decay (next note)', size: 'Size (next note)', variant: 'Variant (next note)', material: 'Material (next note)' };
    return `Body ${body[1] === '1' ? 'I' : 'II'} · ${names[body[2]] || body[2]}`;
  }
  return definition.name.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/** Describe integration limits separately from the shared engine's parameter data. */
export function browserSupport(definition, features = {}) {
  const id = definition.id;
  if (id === 'sub_ext_level') return { available: false, reason: 'The browser instrument does not currently connect an external audio input.' };
  if (id === 'tuning_mode') return {
    available: features.scala === true,
    unsupportedValues: [2],
    reason: features.scala === true
      ? 'Import a Scala scale and optional KBM mapping in Studio. External MTS-ESP connections are unavailable in the browser.'
      : 'Scala/KBM import and external MTS-ESP connections are unavailable in this build.',
  };
  if (/^mseg[123]_rate$/.test(id) || /^mod\d+_amount$/.test(id) || /^mod_(velocity|pressure|wheel|key)_curve$/.test(id)) {
    return { available: features.modernConfig === true, reason: features.modernConfig === true ? '' : 'The modulation routing and envelope editor is unavailable in this build.' };
  }
  return { available: true, reason: '' };
}

export function controlDescription(definition, features = {}) {
  const unavailable = browserSupport(definition, features);
  if (!unavailable.available) return unavailable.reason;
  if (definition.id === 'tuning_mode') return unavailable.reason;
  if (/^fx[1-4]_(type|model|ext_model)$/.test(definition.id)) return 'A cinematic model overrides the modern model; a modern model overrides the classic effect. Set the higher-priority selector to Standard or Classic to hear the lower-priority effect.';
  if (/^fx[1-4]_param_[abcd]$/.test(definition.id)) return 'The parameter meaning follows the selected cinematic or modern model. Classic effects do not use these additional controls.';
  if (/^fx[1-4]_sync$/.test(definition.id)) return 'Tempo sync applies to the cinematic ping-pong delay and analog flanger.';
  if (/^fx[1-4]_oversampling$/.test(definition.id)) return 'Additional oversampling for the modern drive model, relative to the engine internal rate.';
  if (definition.id === 'sub_original_function') return 'Original CS-80 sub-oscillator waveforms. External input is silent while no external audio source is connected.';
  if (definition.id === 'sub_wave' || definition.id === 'sub_speed') return 'Used when the sub oscillator mode is Extended.';
  if (definition.id === 'sub_original_speed') return 'Used when the sub oscillator mode is Original.';
  if (definition.id === 'oversampling') return 'At the browser’s 48 kHz rate, Eco and Standard use 2×; HQ uses 8× and increases CPU cost. Changing quality resets active notes.';
  if (/^body[12]_(variant|material)$/.test(definition.id)) return 'Applied to the next note. Unsupported model/variant or model/material combinations use Standard.';
  return '';
}
