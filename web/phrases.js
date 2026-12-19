// Stable parameter slots in the saved panel vector (checked against metadata
// in phrases.mjs). Some film ostinatos carry the arp tag but need a played
// rhythm. Check the actual switch, including edits, before choosing the part.
const ARP_ON = 54;
const ARP_RATE = 56;
const FEET_I = 69;
const ATTACK_I = 82;
const ATTACK_II = 112;

/** Build an audition on the AudioContext clock. Duration includes release time. */
export function audition(preset, start) {
  const { name = '', category, tags = [], panel = [] } = preset ?? {};
  const has = (tag) => tags.includes(tag);
  const lowRank = panel[FEET_I] === 0; // 16 foot
  const attack = Math.max(panel[ATTACK_I] || 0, panel[ATTACK_II] || 0);
  const events = [];
  let tail = 0.65;

  function play(note, at, length, velocity, pressure = 0) {
    const time = start + at;
    events.push({ kind: 'on', note, time, velocity });
    if (pressure) {
      // Give each held note its own rise and fall. Delay the first pressure
      // until after a possible KAS scan. The touch circuit smooths each step.
      const steps = Math.min(48, Math.ceil(length * 25));
      for (let i = 0; i < steps; i++) {
        const phase = i / steps;
        const shape = phase < 0.65 ? phase / 0.65 : 1 - (phase - 0.65) / 0.5;
        events.push({
          kind: 'pressure', note, time: time + 0.015 + phase * (length - 0.015),
          pressure: pressure * (0.18 + 0.82 * Math.sin(shape * Math.PI / 2)),
        });
      }
    }
    events.push({ kind: 'off', note, time: time + length });
  }

  function chord(notes, at, length, velocity, pressure = 0, spread = 0.018) {
    // Leave room for the top of the voicing to sing above the inner parts.
    notes.forEach((note, i) => {
      const weight = i === notes.length - 1 ? 1 : 0.78;
      play(note, at + i * spread, length - i * spread, velocity * weight, pressure * weight);
    });
  }

  if (panel[ARP_ON] || (panel[ARP_ON] == null && (category === 'Sequences' || has('arp')))) {
    const bass = lowRank || /bass/i.test(name);
    const root = bass ? 48 : /bell/i.test(name) ? 60 : 50;
    const rate = panel[ARP_RATE] || 6;
    const shape = bass ? [0, 7] : [0, 7, 10, 14];
    // Let the engine advance through its octaves. Change harmony on a step.
    const bar = Math.min(5, Math.max(8, Math.round(rate * 2.5 / 4) * 4) / rate);
    chord(shape.map((n) => root + n), 0, bar - 0.015, 0.82, 0, 0);
    if (bar < 4) chord(shape.map((n) => root - 5 + n), bar, bar - 0.015, 0.73, 0, 0);
  } else if (has('pulses-ostinatos') || category === 'Sequences') {
    const root = lowRank ? 45 : 38;
    [0, 0, 7, 0, 10, 7, 0, 12, 0, 0, 7, 0, 3, 7, 2, 0].forEach((n, i) =>
      play(root + n, i * 0.25, i % 4 ? 0.12 : 0.21, [0.9, 0.49, 0.72, 0.57][i % 4]));
  } else if (has('impacts-risers')) {
    if (attack > 1 || /riser|swell/i.test(name)) play(50, 0, Math.max(4.3, attack + 1), 0.78, 0.86);
    else play(has('ring-mod') || /clang|hit|ping|shatter/i.test(name) ? 60 : 43, 0, 1.45, 0.94);
    tail = 2.1;
  } else if (has('drones-subscapes') || /low drone|sci-fi drone|deep space$/i.test(name)) {
    play(43, 0, Math.max(6, attack + 1.5), 0.7, 0.59);
    if (!/sub|rumble|abyss|trench|core/i.test(name)) play(50, 2.2, 3.6, 0.54, 0.34);
    tail = 1.3;
  } else if (has('unison') || /braam|low brass|tuba|foghorn/i.test(name)) {
    play(45, 0, 2.2, 0.89, 0.86);
    play(40, 2.65, 2.9, 0.77, 0.7);
    tail = 1.25;
  } else if (category === 'Bass' || /: Bass$/i.test(name)) {
    const root = lowRank ? 45 : 38;
    for (const [pitch, at, length, velocity] of [
      [0, 0, 0.46, 0.86], [0, 0.58, 0.14, 0.49], [12, 0.82, 0.32, 0.74],
      [7, 1.28, 0.22, 0.61], [10, 1.63, 0.48, 0.87], [3, 2.3, 0.49, 0.68],
      [5, 2.95, 0.25, 0.58], [7, 3.28, 0.35, 0.8], [0, 3.75, 0.94, 0.93],
    ]) play(root + pitch, at, length, velocity, has('aftertouch') ? 0.7 : 0);
  } else if (category === 'Winds' || category === 'Leads' || has('leads-themes')
      || /solo|flute$|trumpet|trombone|glide lead|detective theme/i.test(name) && !/organ/i.test(name)) {
    const root = /cello|bassoon|bass clarinet|trombone/i.test(name) ? 50 : /flute|piccolo|violin|whistle/i.test(name) ? 67 : 62;
    const slur = has('glide') || has('ribbon') ? 0.04 : -0.035;
    play(root,      0,    0.7 + slur,  0.66, 0.56);
    play(root + 3,  0.7,  0.33 + slur, 0.55, 0.52);
    play(root + 7,  1.03, 1.34,        0.83, 0.95);
    play(root + 10, 2.58, 0.48 + slur, 0.73, 0.72);
    play(root + 7,  3.06, 0.4 + slur,  0.59, 0.51);
    play(root + 5,  3.46, 1.48,        0.75, 0.84);
  } else if (/stab|funky|spiccato|pizzicato|marcato|sforzando/i.test(name)) {
    chord([50, 57, 65], 0, 0.26, 0.93);
    chord([50, 57, 65], 0.78, 0.19, 0.62);
    chord([53, 60, 67], 1.12, 0.42, 0.81);
    chord([48, 55, 64], 2.03, 0.27, 0.73);
    chord([50, 57, 65], 2.51, 0.88, 0.93, 0.57);
  } else if (has('pads-atmospheres') || category === 'Pads' || /\bpad\b|choir|vocal|voices|vocalise/i.test(name)) {
    // Move the bass under sustained common tones. Slow ranks have time to open.
    const bar = Math.max(3.1, attack + 0.8);
    play(50, 0, bar, 0.63, 0.48);
    play(57, 0.09, bar * 2 - 0.15, 0.57, 0.4);
    play(65, 0.21, bar * 2 - 0.21, 0.65, 0.69);
    play(64, 0.4, bar - 0.45, 0.51, 0.41);
    chord([46, 60], bar, bar, 0.72, 0.62, 0.14);
    tail = 1.35;
  } else if (category === 'Strings' || has('strings-choirs') || /: String/i.test(name)) {
    const root = /violin/i.test(name) ? 62 : /cello|celli|basses|low strings/i.test(name) ? 45 : 50;
    chord([root, root + 7, root + 15], 0, 2.8, 0.68, 0.62, 0.08);
    chord([root - 2, root + 5, root + 14], 2.68, 2.95, 0.78, 0.78, 0.07);
    tail = 1;
  } else if (category === 'Brass' || has('brass-braams') || /brass|swell/i.test(name)) {
    const bar = Math.max(2.5, attack + 0.9);
    if (/fanfare|bite/i.test(name)) {
      play(50, 0, 0.26, 0.91);
      play(57, 0.36, 0.26, 0.7);
      play(62, 0.72, bar - 0.8, 0.82, 0.68);
    } else chord([50, 57, 64], 0, bar - 0.09, 0.68, 0.65, 0.04);
    chord([48, 55, 62, 65], bar, bar, 0.8, 0.83, 0.03);
    tail = 1.05;
  } else if (category === 'Bells' || /bell|chime|celest|glock|music box|carillon|tubulon|nursery box|dreamweaver box/i.test(name)) {
    const root = /gong|temple|tubular/i.test(name) ? 48 : 62;
    play(root, 0, 1.23, 0.72);
    play(root + 12, 1.17, 0.84, 0.53);
    play(root + 7, 1.91, 1.14, 0.84);
    play(root + 3, 3.23, 1.09, 0.64);
    tail = 1.35;
  } else if (category === 'Plucked' || /\b(guitar|harp|koto|lute|oud|pluck|dulcimer)\b/i.test(name)) {
    [50, 57, 62, 65, 69, 74, 69, 65, 60, 57, 50].forEach((note, i) =>
      play(note, i * 0.33, i === 10 ? 1.32 : 0.61, [0.84, 0.57, 0.7, 0.62][i % 4], has('aftertouch') ? 0.61 : 0));
  } else if (category === 'Keys' || has('keys-plucks-bells') || /piano|keys|clavichord|harpsichord/i.test(name)) {
    play(50, 0, 1.95, 0.6);
    chord([57, 65, 72], 0.27, 1.62, 0.63, 0.36, 0.07);
    play(69, 1.38, 0.41, 0.47);
    play(46, 2.05, 2.19, 0.79);
    chord([53, 62, 69], 2.22, 1.94, 0.89, 0.68, 0.035);
    play(65, 3.41, 0.96, 0.54);
  } else if (category === 'FX') {
    // A single trigger keeps the whole contour intact, including noise beds.
    play(lowRank ? 45 : 57, 0, Math.max(3.4, attack + 1.3), 0.84, 0.68);
    tail = 1.2;
  } else if (category === 'Organ' || /organ/i.test(name)) {
    play(48, 0, 4.47, 0.68);
    chord([55, 60, 64], 0, 1.42, 0.7);
    chord([57, 62, 65], 1.46, 1.36, 0.78);
    chord([55, 60, 67], 2.86, 1.61, 0.83);
  } else {
    // Polysynth, sci-fi chords and patches with no catalog identity.
    chord([50, 57, 65], 0, 1.3, 0.72, 0.59);
    chord([53, 60, 67], 1.56, 0.79, 0.6, 0.41);
    chord([48, 55, 64, 69], 2.6, 2.07, 0.83, 0.74);
  }
  events.sort((a, b) => a.time - b.time);
  return { events, duration: events.at(-1).time - start + tail };
}
