export class SynthAudio extends EventTarget {
  constructor() {
    super();
    this.context = null;
    this.node = null;
    this.gain = null;
    this.ready = false;
    this.pending = new Map();
    this.requestId = 0;
    this.volume = 0.7;
    this.starting = null;
    this.pauseRequested = false;
    this.sourceCommit = null;
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  start() {
    if (this.starting) return this.starting;
    this.pauseRequested = false;
    this.starting = this.initialize().finally(() => { this.starting = null; });
    return this.starting;
  }

  async initialize() {
    if (this.ready && this.context && this.context.state !== 'closed') {
      const context = this.context;
      try {
        this.gain.gain.setTargetAtTime(this.volume, context.currentTime, 0.015);
        await context.resume();
        if (this.context !== context) throw new Error('Audio resume was interrupted.');
        this.emit('status', context.state);
        return;
      } catch (error) {
        this.dispose(error.message);
        throw error;
      }
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass || !window.WebAssembly || !window.AudioWorkletNode) throw new Error('This browser needs WebAssembly and AudioWorklet support. Try an up-to-date Chrome, Edge, Firefox, or Safari.');
    if (!window.isSecureContext) throw new Error('Audio requires HTTPS or localhost. Open the published GitHub Pages address.');
    // Closing is requested synchronously, before creating another context. Do
    // not await cleanup here: resume() must stay within the user's activation.
    this.dispose('Audio engine restarted.');
    const context = new AudioContextClass({ latencyHint: 'interactive', sampleRate: 48000 });
    this.context = context;
    context.onstatechange = () => {
      if (this.context !== context) return;
      if (context.state === 'closed') this.dispose('Audio context closed.');
      if (this.ready || context.state === 'closed') this.emit('status', context.state);
    };
    try {
      this.emit('status', 'loading');
      // Invoke and handle rejection immediately inside the user's click. A
      // rejected promise must not remain unobserved during WASM downloads.
      await context.resume();
      const response = await fetch(new URL('./cs80.wasm', import.meta.url));
      if (!response.ok) throw new Error(`Engine download failed (${response.status}). Reload after deployment finishes.`);
      const bytes = await response.arrayBuffer();
      const wasmModule = await WebAssembly.compile(bytes);
      await context.audioWorklet.addModule(new URL('./audio-worklet.js', import.meta.url));
      const node = new AudioWorkletNode(context, 'cs80-engine', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { wasmModule, sourceCommit: this.sourceCommit },
      });
      this.node = node;
      let cancelInitialization = () => {};
      const ready = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('The audio engine took too long to initialize. Reload and try again.')), 90000);
        cancelInitialization = (message) => {
          clearTimeout(timeout);
          reject(new Error(message));
        };
        const fail = (message) => {
          clearTimeout(timeout);
          reject(new Error(message));
          if (this.node !== node || this.context !== context) return;
          this.dispose(message);
          this.emit('error', message);
          this.emit('status', 'closed');
        };
        node.onprocessorerror = () => {
          fail('The audio processor stopped. Press Start audio to restart it.');
        };
        node.port.onmessage = ({ data }) => {
          if (this.node !== node || this.context !== context || !data) return;
          if (data.type === 'ready') {
            clearTimeout(timeout);
            this.ready = true;
            this.emit('state', data.state);
            resolve(data);
          } else if (data.type === 'reply') {
            const request = this.pending.get(data.requestId);
            if (request) {
              clearTimeout(request.timeout);
              this.pending.delete(data.requestId);
              if (data.error) request.reject(new Error(data.error));
              else request.resolve(data.state);
            }
            if (data.state) this.emit('state', data.state);
          } else if (data.type === 'state') this.emit('state', data.state);
          else if (data.type === 'meter') this.emit('meter', data);
          else if (data.type === 'phrase-stopped') this.emit('phrase-stopped', data);
          else if (data.type === 'warning') this.emit('warning', data.message);
          else if (data.type === 'error') {
            fail(data.message || 'The audio engine stopped. Press Start audio to restart it.');
          }
        };
      });
      // The initialization promise can reject before a graph-setup call
      // throws. Observe it immediately; awaiting it below still propagates.
      ready.catch(() => {});
      this.cancelInitialization = cancelInitialization;
      const gain = context.createGain();
      gain.gain.value = this.volume;
      this.gain = gain;
      node.connect(gain);
      // Connecting the initialized instrument last avoids partial startup audio.
      await ready;
      this.cancelInitialization = null;
      if (this.context !== context || this.node !== node) throw new Error('Audio initialization was interrupted.');
      gain.connect(context.destination);
      if (context.state !== 'running') await context.resume();
      this.emit('status', context.state);
    } catch (error) {
      if (this.context === context) this.dispose(error.message);
      throw error;
    }
  }

  dispose(message = 'Audio stopped.') {
    this.ready = false;
    this.pauseRequested = false;
    this.cancelInitialization?.(message);
    this.cancelInitialization = null;
    this.rejectPending(message);
    const node = this.node;
    const gain = this.gain;
    const context = this.context;
    // Clear ownership first so queued callbacks cannot revive the old engine.
    this.node = null;
    this.gain = null;
    this.context = null;
    if (node) {
      node.onprocessorerror = null;
      node.port.onmessage = null;
      try { node.port.close(); } catch (_) { /* Already closed. */ }
      try { node.disconnect(); } catch (_) { /* Already disconnected. */ }
    }
    try { gain?.disconnect(); } catch (_) { /* Already disconnected. */ }
    if (context) {
      context.onstatechange = null;
      try {
        if (context.state !== 'closed') context.close().catch(() => {});
      } catch (_) { /* A closed context needs no further cleanup. */ }
    }
  }

  rejectPending(message) {
    for (const request of this.pending.values()) {
      clearTimeout(request.timeout);
      request.reject(new Error(message));
    }
    this.pending.clear();
  }

  send(type, payload = {}) {
    if (!this.ready || !this.node) return false;
    try {
      this.node.port.postMessage({ ...payload, type });
      return true;
    } catch (error) {
      this.emit('warning', `The audio command could not be sent: ${error.message}`);
      return false;
    }
  }

  request(type, payload = {}) {
    if (!this.ready || !this.node) return Promise.reject(new Error('Start audio first.'));
    const requestId = ++this.requestId;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error('The audio engine did not respond. Reload the page if audio has stopped.'));
      }, 10000);
      this.pending.set(requestId, { resolve, reject, timeout });
      try { this.node.port.postMessage({ ...payload, type, requestId }); }
      catch (error) {
        clearTimeout(timeout);
        this.pending.delete(requestId);
        reject(error);
      }
    });
  }

  setVolume(value) {
    if (!Number.isFinite(value)) return;
    this.volume = Math.min(1, Math.max(0, value));
    if (this.gain && this.context && !this.pauseRequested) this.gain.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.015);
  }

  async pause() {
    if (!this.context || !this.ready) return;
    const context = this.context;
    // Keep volume edits as the next playback level without undoing the mute
    // while the processor handles panic or while this pause remains intended.
    this.pauseRequested = true;
    // Silence immediately even if a stressed processor takes time to reply.
    this.gain.gain.setTargetAtTime(0, context.currentTime, 0.005);
    try {
      await this.request('panic');
      if (this.context !== context || !this.pauseRequested) return;
      await context.suspend();
      if (this.context === context) this.emit('status', context.state);
    } catch (error) {
      if (this.context === context) this.dispose(error.message);
      throw error;
    }
  }
}
