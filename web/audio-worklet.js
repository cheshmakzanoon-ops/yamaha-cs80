import createCS80Module from './cs80.js';

// A private, non-shared WASM instance lives on the audio rendering thread.
// Compiling happens in the page before this processor is constructed. This
// deliberately works on GitHub Pages without cross-origin isolation headers.
class CS80Processor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.synth = null;
    this.samples = null;
    this.queue = [];
    this.queueIndex = 0;
    this.scheduledHeld = new Uint16Array(128);
    this.scheduledPressure = new Uint8Array(128);
    this.nextMeter = 0;
    this.maxFrames = 4096;
    this.importPointer = 0;
    this.modernPointer = 0;
    this.tuningPointer = 0;
    this.scalaPointer = 0;
    this.mappingPointer = 0;
    this.maxTextBytes = 65536;
    this.peak = 0;
    this.failed = false;
    this.port.onmessage = ({ data }) => this.handle(data);
    const compiled = options.processorOptions?.wasmModule;
    const expectedSource = options.processorOptions?.sourceCommit;
    createCS80Module({
      instantiateWasm(imports, receiveInstance) {
        const instance = new WebAssembly.Instance(compiled, imports);
        receiveInstance(instance, compiled);
        return instance.exports;
      },
      print() {},
      printErr: (message) => this.port.postMessage({ type: 'diagnostic', message: String(message) }),
      onAbort: (message) => this.fail(message),
    }).then((synth) => {
      // A page can remain open across a deployment. Its parameter/preset
      // indices must describe this exact engine before any sound can start.
      if (expectedSource != null) {
        if (typeof expectedSource !== 'string' || !/^[a-f0-9]{40}$/i.test(expectedSource)) {
          throw new Error('The instrument build identifier is invalid. Reload this page to continue.');
        }
        const metadata = JSON.parse(synth.UTF8ToString(synth._cs80_web_metadata()));
        if (metadata.sourceCommit !== expectedSource) {
          throw new Error('The instrument was updated. Reload this page to continue.');
        }
      }
      if (synth._cs80_web_init(sampleRate) !== 1) {
        throw new Error(synth.UTF8ToString(synth._cs80_web_error()));
      }
      this.synth = synth;
      this.maxFrames = synth._cs80_web_max_frames();
      this.paramCount = synth._cs80_web_param_count();
      this.modernCount = synth._cs80_web_modern_size();
      this.tuningCount = synth._cs80_web_tuning_size();
      // Imports are handled between callbacks. Reserve every scratch region
      // once, so patches and scale files never grow the WASM heap during audio.
      const vectorBytes = (this.paramCount + this.modernCount + this.tuningCount) * 4;
      this.importPointer = synth._malloc(vectorBytes + this.maxTextBytes * 2);
      if (!this.importPointer) throw new Error('Unable to allocate patch and tuning buffers.');
      this.modernPointer = this.importPointer + this.paramCount * 4;
      this.tuningPointer = this.modernPointer + this.modernCount * 4;
      this.scalaPointer = this.importPointer + vectorBytes;
      this.mappingPointer = this.scalaPointer + this.maxTextBytes;
      this.samples = synth.HEAPF32;
      this.port.postMessage({ type: 'ready', sampleRate, state: this.state() });
    }).catch((error) => this.fail(error?.message || error));
  }

  fail(message) {
    if (this.failed) return;
    this.failed = true;
    this.port.postMessage({ type: 'error', message: String(message || 'The audio engine stopped.') });
  }

  state() {
    const s = this.synth;
    const base = s._cs80_web_params() >>> 2;
    const modernBase = s._cs80_web_modern_data() >>> 2;
    const tuningBase = s._cs80_web_tuning_data() >>> 2;
    return {
      preset: s._cs80_web_current_preset(),
      modified: Boolean(s._cs80_web_is_modified()),
      values: Array.from(s.HEAPF32.subarray(base, base + this.paramCount)),
      modern: Array.from(s.HEAPF32.subarray(modernBase, modernBase + this.modernCount)),
      tuning: Array.from(s.HEAPF32.subarray(tuningBase, tuningBase + this.tuningCount)),
      tempo: s._cs80_web_tempo(),
      latency: s._cs80_web_latency_samples(),
    };
  }

  validVector(values, count) {
    if ((!Array.isArray(values) && !ArrayBuffer.isView(values)) || values.length !== count) return false;
    // A loop also rejects holes in sparse arrays; Array#every skips them.
    for (let index = 0; index < count; index++) if (!Number.isFinite(values[index])) return false;
    return true;
  }

  validTextBytes(bytes, required) {
    if ((!Array.isArray(bytes) && !ArrayBuffer.isView(bytes)) || !Number.isInteger(bytes.length)
      || bytes.length < (required ? 1 : 0) || bytes.length > this.maxTextBytes) return false;
    for (let index = 0; index < bytes.length; index++) {
      if (!Number.isInteger(bytes[index]) || bytes[index] < 0 || bytes[index] > 255) return false;
    }
    return true;
  }

  setScheduledPressure(note, value) {
    // Polyphonic key pressure affects every matching voice on this channel.
    // Never send a stray pressure event to a live key or to an old release.
    if (!this.scheduledHeld[note] || value === this.scheduledPressure[note]) return;
    this.synth._cs80_web_midi(0xa0, note, value);
    this.scheduledPressure[note] = value;
  }

  releaseScheduledNote(note) {
    if (!this.scheduledHeld[note]) return;
    if (this.scheduledHeld[note] === 1) this.setScheduledPressure(note, 0);
    this.synth._cs80_web_note_off(note, 1);
    this.scheduledHeld[note]--;
  }

  cancelSchedule(release = true) {
    this.queue.length = 0;
    this.queueIndex = 0;
    if (release) {
      for (let note = 0; note < this.scheduledHeld.length; note++) {
        while (this.scheduledHeld[note]) this.releaseScheduledNote(note);
      }
    }
    this.scheduledHeld.fill(0);
    this.scheduledPressure.fill(0);
  }

  stopPhraseForLiveInput() {
    if (this.queueIndex >= this.queue.length && !this.scheduledHeld.some((count) => count > 0)) return;
    // The core releases the newest matching onset. Release the phrase BEFORE
    // admitting a live note, so its later note-off cannot steal the live voice.
    this.cancelSchedule();
    this.port.postMessage({ type: 'phrase-stopped' });
  }

  validNoteMessage(message, withVelocity = false) {
    const channel = message.channel ?? 1;
    return Number.isInteger(message.note) && message.note >= 0 && message.note <= 127
      && Number.isInteger(channel) && channel >= 1 && channel <= 16
      && (!withVelocity || Number.isFinite(message.velocity));
  }

  handle(message) {
    if (!message || typeof message.type !== 'string') return;
    const s = this.synth;
    if (!s || this.failed) {
      if (message.requestId) this.port.postMessage({ type: 'reply', requestId: message.requestId, error: 'Audio is not ready.' });
      return;
    }
    try {
      let update = false;
      let accepted = 1;
      switch (message.type) {
        case 'note-on':
          if (!this.validNoteMessage(message, true)) throw new Error('Invalid note, velocity, or MIDI channel.');
          if (message.velocity > 0) this.stopPhraseForLiveInput();
          accepted = s._cs80_web_note_on(message.note, message.velocity, message.channel ?? 1);
          break;
        case 'note-off':
          if (!this.validNoteMessage(message)) throw new Error('Invalid note or MIDI channel.');
          accepted = s._cs80_web_note_off(message.note, message.channel ?? 1);
          break;
        case 'ribbon':
          if (!Number.isFinite(message.value) || Math.abs(message.value) > 1) throw new Error('Invalid ribbon position.');
          accepted = s._cs80_web_ribbon(message.value);
          break;
        case 'midi': {
          const d = message.data;
          if (!Array.isArray(d) || d.length > 3 || !this.validTextBytes(d, true)) throw new Error('Invalid MIDI packet.');
          // Many controllers transmit clock and active-sensing continuously.
          // They are not channel messages and must not flood the UI with errors.
          if (d[0] >= 0xf0) break;
          const kind = d[0] & 0xf0;
          const expected = kind === 0xc0 || kind === 0xd0 ? 2 : 3;
          if (d[0] < 0x80 || d.length !== expected || d.slice(1).some((v) => v > 127)) throw new Error('Invalid MIDI channel message.');
          if (kind === 0x90 && d[2] > 0) this.stopPhraseForLiveInput();
          // Check the current MPE roles before dispatch: an accepted recall can
          // change them. Ignored member programs must leave a phrase intact;
          // an accepted recall of the same preset still cancels it.
          update = kind === 0xc0 && s._cs80_web_accepts_program_channel((d[0] & 15) + 1) === 1;
          accepted = s._cs80_web_midi(d[0], d[1] || 0, d[2] || 0);
          if (update && accepted === 1) this.cancelSchedule();
          break;
        }
        case 'param':
          if (!Number.isInteger(message.index) || message.index < 0 || message.index >= this.paramCount || !Number.isFinite(message.value)) throw new Error('Invalid parameter value.');
          accepted = s._cs80_web_set_param(message.index, message.value);
          break;
        case 'preset':
          if (!Number.isInteger(message.index)) throw new Error('Invalid preset index.');
          accepted = s._cs80_web_load_preset(message.index);
          if (accepted === 1) this.cancelSchedule();
          update = true;
          break;
        case 'params':
          if (!this.validVector(message.values, this.paramCount)) throw new Error('Invalid patch parameter data.');
          s.HEAPF32.set(message.values, this.importPointer >>> 2);
          accepted = s._cs80_web_set_params(this.importPointer, this.paramCount);
          update = true;
          break;
        case 'modern':
          if (!this.validVector(message.values, this.modernCount)) throw new Error('Invalid modulation configuration data.');
          s.HEAPF32.set(message.values, this.modernPointer >>> 2);
          accepted = s._cs80_web_set_modern(this.modernPointer, this.modernCount);
          update = true;
          break;
        case 'reset-modern':
          accepted = s._cs80_web_reset_modern();
          update = true;
          break;
        case 'tuning':
          if (!this.validVector(message.values, this.tuningCount)) throw new Error('Invalid tuning table data.');
          s.HEAPF32.set(message.values, this.tuningPointer >>> 2);
          accepted = s._cs80_web_set_tuning(this.tuningPointer, this.tuningCount);
          update = true;
          break;
        case 'patch':
          if (!this.validVector(message.values, this.paramCount)
            || !this.validVector(message.modern, this.modernCount)
            || !this.validVector(message.tuning, this.tuningCount)
            || !Number.isFinite(message.tempo) || !Number.isInteger(message.preset)) throw new Error('Invalid complete patch data.');
          s.HEAPF32.set(message.values, this.importPointer >>> 2);
          s.HEAPF32.set(message.modern, this.modernPointer >>> 2);
          s.HEAPF32.set(message.tuning, this.tuningPointer >>> 2);
          // The C++ bridge validates all parts before publishing any of them.
          accepted = s._cs80_web_set_patch(this.importPointer, this.paramCount,
            this.modernPointer, this.modernCount, this.tuningPointer, this.tuningCount,
            message.tempo, message.preset);
          if (accepted === 1) this.cancelSchedule();
          update = true;
          break;
        case 'scala': {
          const mapping = message.kbmBytes ?? [];
          if (message.suspended !== true) throw new Error('Pause audio before loading Scala or KBM files.');
          if (!this.validTextBytes(message.sclBytes, true) || !this.validTextBytes(mapping, false)) throw new Error('Invalid Scala/KBM bytes; each file must be at most 64 KiB.');
          // Main-thread TextEncoder supplies UTF-8. Worklet globals do not
          // consistently provide TextEncoder or TextDecoder across browsers.
          s.HEAPU8.set(message.sclBytes, this.scalaPointer);
          s.HEAPU8.set(mapping, this.mappingPointer);
          accepted = s._cs80_web_load_scala(this.scalaPointer, message.sclBytes.length,
            this.mappingPointer, mapping.length);
          if (accepted === 1) this.cancelSchedule();
          update = true;
          break;
        }
        case 'tempo':
          if (!Number.isFinite(message.value)) throw new Error('Invalid tempo.');
          accepted = s._cs80_web_set_tempo(message.value);
          update = true;
          break;
        case 'panic':
          this.cancelSchedule(false);
          s._cs80_web_panic();
          break;
        case 'schedule': {
          if (!Array.isArray(message.events) || message.events.length > 512) throw new Error('Invalid note sequence.');
          // Queue creation/sorting is outside process(). The callback consumes
          // by index, splitting the render block at each scheduled sample.
          const queue = Array.from(message.events, (event) => {
            if (!event || !Number.isFinite(event.time) || !Number.isSafeInteger(Math.round(event.time * sampleRate))
              || !Number.isInteger(event.note) || event.note < 0 || event.note > 127
              || !['on', 'off', 'pressure'].includes(event.kind)
              || (event.velocity !== undefined && !Number.isFinite(event.velocity))) throw new Error('Invalid scheduled note.');
            if (event.kind === 'pressure' && (!Number.isFinite(event.pressure) || event.pressure < 0 || event.pressure > 1))
              throw new Error('Invalid scheduled pressure.');
            return {
              frame: Math.max(currentFrame, Math.round(event.time * sampleRate)),
              note: event.note, kind: event.kind,
              velocity: event.velocity === undefined ? 0.7 : Math.min(1, Math.max(0, event.velocity)),
              pressure: event.kind === 'pressure' ? Math.round(event.pressure * 127) : 0,
            };
          }).sort((a, b) => a.frame - b.frame);
          this.cancelSchedule();
          this.queue = queue;
          break;
        }
        case 'state':
          update = true;
          break;
        default:
          return;
      }
      if (accepted === 0) throw new Error(s.UTF8ToString(s._cs80_web_error()) || 'The engine rejected this change.');
      if (message.requestId) this.port.postMessage({ type: 'reply', requestId: message.requestId, state: update ? this.state() : undefined });
      else if (update) this.port.postMessage({ type: 'state', state: this.state() });
    } catch (error) {
      this.port.postMessage({ type: message.requestId ? 'reply' : 'warning', requestId: message.requestId, error: error.message, message: error.message });
    }
  }

  renderInto(output, offset, frames) {
    const pointer = this.synth._cs80_web_render(frames);
    if (!pointer) throw new Error(this.synth.UTF8ToString(this.synth._cs80_web_error()) || 'Audio render failed.');
    const base = pointer >>> 2;
    const left = output[0];
    const right = output[1];
    for (let i = 0; i < frames; i++) {
      const l = this.samples[base + i * 2];
      const r = this.samples[base + i * 2 + 1];
      if (!Number.isFinite(l) || !Number.isFinite(r)) throw new Error('Non-finite audio output.');
      left[offset + i] = l;
      if (right) right[offset + i] = r;
      this.peak = Math.max(this.peak, Math.abs(l), Math.abs(r));
    }
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output?.length || !this.synth || this.failed) return true;
    const frames = output[0].length;
    try {
      let offset = 0;
      while (offset < frames) {
        const now = currentFrame + offset;
        while (this.queueIndex < this.queue.length && this.queue[this.queueIndex].frame <= now) {
          const event = this.queue[this.queueIndex++];
          if (event.kind === 'on' && event.velocity > 0) {
            if (this.synth._cs80_web_note_on(event.note, event.velocity, 1) === 1) this.scheduledHeld[event.note]++;
          } else if (event.kind === 'pressure') this.setScheduledPressure(event.note, event.pressure);
          else this.releaseScheduledNote(event.note);
        }
        const next = this.queueIndex < this.queue.length ? this.queue[this.queueIndex].frame - currentFrame : frames;
        const count = Math.min(this.maxFrames, frames - offset, next - offset);
        if (count <= 0) break;
        this.renderInto(output, offset, count);
        offset += count;
      }
      if (currentFrame >= this.nextMeter) {
        this.port.postMessage({ type: 'meter', peak: this.peak, voices: this.synth._cs80_web_active_voices(), frame: currentFrame });
        this.nextMeter = currentFrame + sampleRate / 12;
        this.peak = 0;
      }
    } catch (error) {
      for (const channel of output) channel.fill(0);
      this.fail(error.message);
    }
    return true;
  }
}

registerProcessor('cs80-engine', CS80Processor);
