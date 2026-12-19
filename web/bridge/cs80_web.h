#pragma once

// Browser/native harness ABI. All calls belong to the single owning audio
// thread. Initialize before connecting audio; no call is thread safe.
// Return codes are 1 for success and 0 for rejected input unless documented.
// Pointers remain module-owned and must never be freed by the caller.
#ifdef __cplusplus
extern "C" {
#endif

// Reinitializes to the default preset; disconnect the audio graph first.
int cs80_web_init(double sample_rate);
void cs80_web_shutdown(void);
const char* cs80_web_error(void);
int cs80_web_max_frames(void);
int cs80_web_param_count(void);
int cs80_web_preset_count(void);

// Returns interleaved stereo for 1..max_frames; null on invalid input.
// Storage is reused on the next render. It is allocated during initialization.
float* cs80_web_render(int frames);
int cs80_web_active_voices(void);
int cs80_web_latency_samples(void);

// Metadata is built once, outside rendering; it is available before init.
// Immutable host-indexed factory card for the offline catalog exporter.
const float* cs80_web_factory_values(int index);
const char* cs80_web_metadata(void);
const float* cs80_web_params(void);
float cs80_web_get_param(int index);
int cs80_web_set_param(int index, float value);
// Exact-count transactional snapshot import. Nonfinite values reject the
// entire update; finite values are clamped to the published parameter ranges.
int cs80_web_set_params(const float* values, int count);
int cs80_web_load_preset(int index);
int cs80_web_current_preset(void);
int cs80_web_is_modified(void);

int cs80_web_ribbon(float displacement);
int cs80_web_note_on(int note, float velocity, int channel);
int cs80_web_note_off(int note, int channel);
// Read-only admission query for channel 1..16. Returns 0 for ignored channels,
// invalid channel numbers, or an uninitialized instrument; does not alter state.
int cs80_web_accepts_program_channel(int channel);
int cs80_web_midi(int status, int data1, int data2);
int cs80_web_sysex(const unsigned char* data, int size);
// Immediate global stop, including effect tails and held pedal state.
void cs80_web_panic(void);
int cs80_web_set_tempo(double bpm);
int cs80_web_set_transport(double bpm, int playing, double ppq);

// Modern-session ABI v1. 374 floats: version=1, 16 routes of
// [source, via, destination, target], then 3 MSEGs of 103 floats:
// [count, loopStart, loopEnd, loop, trigger, sync, bipolar] followed by
// 32 [time, level, curve] triples. Metadata describes names and offsets.
// All setters validate the complete transaction before changing either engine.
int cs80_web_modern_size(void);
const float* cs80_web_modern_data(void);
int cs80_web_set_modern(const float* values, int count);
int cs80_web_reset_modern(void);

// Scala table snapshot: 128 fractional MIDI pitches followed by 128 mapped
// flags (0 or 1). Setting a table leaves the tuning_mode parameter unchanged.
int cs80_web_tuning_size(void);
const float* cs80_web_tuning_data(void);
int cs80_web_set_tuning(const float* values, int count);
// Uses the exact core Scala/KBM parser, then selects Scala tuning. Parsing
// allocates: call only while the audio graph is suspended/disconnected.
// Each UTF-8 text is length-delimited, maximum 65536 bytes; KBM may be empty.
int cs80_web_load_scala(const char* scl, int scl_size, const char* kbm, int kbm_size);

// Whole browser-patch transaction. Every input is validated before changing
// parameters, routing, shape, tuning, tempo, or displayed preset identity.
// preset=-1 identifies a custom/unassociated patch; otherwise a factory index.
int cs80_web_set_patch(const float* params, int param_count,
                      const float* modern, int modern_count,
                      const float* tuning, int tuning_count,
                      double bpm, int preset);
double cs80_web_tempo(void);

#ifdef __cplusplus
}
#endif
