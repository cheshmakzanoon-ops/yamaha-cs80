// Browser patches include the complete musical state, independently of the
// desktop host's binary state format. The engine validates semantic bounds.
export function encodePatch(snapshot, metadata, outputGain) {
  return {
    format: 'cs80-web-patch',
    version: 2,
    libraryRevision: metadata.revision,
    preset: snapshot.preset,
    name: metadata.presets[snapshot.preset]?.name || 'Custom patch',
    values: Object.fromEntries(metadata.params.map((definition) => [definition.id, snapshot.values[definition.index]])),
    modern: Array.from(snapshot.modern),
    tuning: Array.from(snapshot.tuning),
    tempo: snapshot.tempo,
    outputGain,
  };
}

function finiteVector(value, count, label) {
  if (!Array.isArray(value) || value.length !== count || value.some((entry) => typeof entry !== 'number' || !Number.isFinite(Math.fround(entry)))) {
    throw new Error(`Invalid ${label}: expected ${count} finite numbers.`);
  }
  return value.slice();
}

export function decodePatch(patch, metadata) {
  if (!patch || patch.format !== 'cs80-web-patch' || ![1, 2].includes(patch.version) || !patch.values || typeof patch.values !== 'object' || Array.isArray(patch.values)) {
    throw new Error('Choose a CS-80 browser patch exported by Save patch. Native VST state files use a different format.');
  }
  const values = metadata.params.map((definition) => {
    const value = patch.values[definition.id];
    if (typeof value !== 'number' || !Number.isFinite(Math.fround(value))) throw new Error(`Missing or invalid parameter: ${definition.id}`);
    return value;
  });
  const preset = patch.preset ?? -1;
  if (!Number.isInteger(preset) || preset < -1 || preset >= metadata.presets.length) throw new Error('Invalid factory preset reference.');
  if (patch.outputGain !== undefined && (typeof patch.outputGain !== 'number' || !Number.isFinite(patch.outputGain) || patch.outputGain < 0 || patch.outputGain > 1)) throw new Error('Playback volume must be between 0 and 1.');
  const modern = finiteVector(patch.version === 1 ? metadata.modern.defaults : patch.modern, metadata.modern.count, 'modulation configuration');
  const tuning = finiteVector(patch.version === 1 ? Array.from({ length: 256 }, (_, i) => i < 128 ? i : 1) : patch.tuning, metadata.tuning.count, 'tuning table');
  const tempo = patch.version === 1 ? 120 : patch.tempo;
  if (typeof tempo !== 'number' || !Number.isFinite(tempo) || tempo < 20 || tempo > 400) throw new Error('Tempo must be between 20 and 400 BPM.');
  return { values, modern, tuning, tempo, preset, outputGain: patch.outputGain };
}
