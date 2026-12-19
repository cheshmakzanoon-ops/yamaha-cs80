#include "cs80_web.h"

#include "core/Engine.h"
#include "core/FactoryPresets.h"
#include "core/VoiceModes.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <limits>
#include <memory>
#include <new>
#include <string>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define CS80_WEB_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define CS80_WEB_EXPORT
#endif

#ifndef CS80_WEB_SOURCE_COMMIT
#define CS80_WEB_SOURCE_COMMIT "unknown"
#endif

namespace
{
constexpr int maxFrames = 4096;
constexpr int modernSlotOffset = 1;
constexpr int modernSlotStride = 4;
constexpr int modernMsegOffset = modernSlotOffset + cs80::modern::kModSlots * modernSlotStride;
constexpr int modernMsegStride = 7 + cs80::modern::kMsegMaxPoints * 3;
constexpr int modernSize = modernMsegOffset + cs80::modern::kMsegCount * modernMsegStride;
constexpr int tuningSize = 256;
static_assert(modernSize == 374);

void encodeModern(const cs80::modern::ModernConfig& config, std::array<float, modernSize>& out)
{
    out.fill(0.0f);
    out[0] = 1.0f;
    for (int i = 0; i < cs80::modern::kModSlots; ++i)
    {
        const auto& slot = config.slots[static_cast<std::size_t>(i)];
        const auto at = static_cast<std::size_t>(modernSlotOffset + i * modernSlotStride);
        out[at] = static_cast<float>(slot.source);
        out[at + 1] = static_cast<float>(slot.via);
        out[at + 2] = static_cast<float>(slot.destination);
        out[at + 3] = static_cast<float>(slot.target);
    }
    for (int i = 0; i < cs80::modern::kMsegCount; ++i)
    {
        const auto& shape = config.msegs[static_cast<std::size_t>(i)];
        const auto at = static_cast<std::size_t>(modernMsegOffset + i * modernMsegStride);
        out[at] = static_cast<float>(shape.count);
        out[at + 1] = static_cast<float>(shape.loopStart);
        out[at + 2] = static_cast<float>(shape.loopEnd);
        out[at + 3] = static_cast<float>(shape.loop);
        out[at + 4] = static_cast<float>(shape.trigger);
        out[at + 5] = shape.sync ? 1.0f : 0.0f;
        out[at + 6] = shape.bipolar ? 1.0f : 0.0f;
        for (int p = 0; p < shape.count; ++p)
        {
            const auto& point = shape.points[static_cast<std::size_t>(p)];
            const auto pos = at + 7 + static_cast<std::size_t>(p * 3);
            out[pos] = point.time;
            out[pos + 1] = point.level;
            out[pos + 2] = point.curve;
        }
    }
}

bool integerInRange(float value, int minimum, int maximum)
{
    return std::isfinite(value) && value >= static_cast<float>(minimum)
        && value <= static_cast<float>(maximum) && std::trunc(value) == value;
}

bool decodeModern(const float* input, int count, cs80::modern::ModernConfig& out)
{
    if (!input || count != modernSize || input[0] != 1.0f) return false;
    for (int i = 0; i < count; ++i) if (!std::isfinite(input[i])) return false;
    cs80::modern::ModernConfig next;
    for (int i = 0; i < cs80::modern::kModSlots; ++i)
    {
        const int at = modernSlotOffset + i * modernSlotStride;
        if (!integerInRange(input[at], 0, cs80::modern::kModSourceCount - 1)
            || !integerInRange(input[at + 1], 0, cs80::modern::kModSourceCount - 1)
            || !integerInRange(input[at + 2], 0, cs80::modern::kModDestinationCount - 1)
            || !integerInRange(input[at + 3], 0, 2)) return false;
        auto& slot = next.slots[static_cast<std::size_t>(i)];
        slot.source = static_cast<cs80::modern::ModSource>(static_cast<int>(input[at]));
        slot.via = static_cast<cs80::modern::ModSource>(static_cast<int>(input[at + 1]));
        slot.destination = static_cast<cs80::modern::ModDestination>(static_cast<int>(input[at + 2]));
        slot.target = static_cast<cs80::modern::ModTarget>(static_cast<int>(input[at + 3]));
    }
    for (int i = 0; i < cs80::modern::kMsegCount; ++i)
    {
        const int at = modernMsegOffset + i * modernMsegStride;
        if (!integerInRange(input[at], 2, cs80::modern::kMsegMaxPoints)) return false;
        const int points = static_cast<int>(input[at]);
        if (!integerInRange(input[at + 1], 0, points - 1)
            || !integerInRange(input[at + 2], static_cast<int>(input[at + 1]), points - 1)
            || !integerInRange(input[at + 3], 0, 2)
            || !integerInRange(input[at + 4], 0, 2)
            || !integerInRange(input[at + 5], 0, 1)
            || !integerInRange(input[at + 6], 0, 1)) return false;
        auto& shape = next.msegs[static_cast<std::size_t>(i)];
        shape.count = points;
        shape.loopStart = static_cast<int>(input[at + 1]);
        shape.loopEnd = static_cast<int>(input[at + 2]);
        shape.loop = static_cast<cs80::modern::MsegLoop>(static_cast<int>(input[at + 3]));
        shape.trigger = static_cast<cs80::modern::MsegTrigger>(static_cast<int>(input[at + 4]));
        shape.sync = input[at + 5] != 0;
        shape.bipolar = input[at + 6] != 0;
        float previous = 0;
        for (int p = 0; p < points; ++p)
        {
            const int pos = at + 7 + p * 3;
            const float time = input[pos], level = input[pos + 1], curve = input[pos + 2];
            if ((p == 0 && time != 0) || time < previous || time > cs80::modern::kMsegMaxTime
                || level < 0 || level > 1 || curve < -1 || curve > 1) return false;
            shape.points[static_cast<std::size_t>(p)] = { time, level, curve };
            previous = time;
        }
        shape = cs80::modern::sanitizeShape(shape);
    }
    out = next;
    return true;
}

bool decodeParameters(const float* values, int count, cs80::ParamValues& out)
{
    if (!values || count != cs80::P_numParams) return false;
    cs80::ParamValues next;
    for (int i = 0; i < count; ++i)
    {
        if (!std::isfinite(values[i])) return false;
        const auto& definition = cs80::paramDef(i);
        next[i] = std::clamp(values[i], definition.min, definition.max);
    }
    out = next;
    return true;
}

bool decodeTuning(const float* values, int count, cs80::tuning::TuningTable& out)
{
    if (!values || count != tuningSize) return false;
    cs80::tuning::TuningTable next;
    for (int note = 0; note < 128; ++note)
    {
        const float pitch = values[note];
        if (!std::isfinite(pitch) || !integerInRange(values[128 + note], 0, 1)) return false;
        const float frequency = 440.0f * std::pow(2.0f, (pitch - 69.0f) / 12.0f);
        if (!std::isfinite(frequency) || !(frequency > 0.0f)) return false;
        next.pitch[static_cast<std::size_t>(note)] = pitch;
        next.mapped[static_cast<std::size_t>(note)] = values[128 + note] != 0;
    }
    out = next;
    return true;
}

// Keep browser recall admission aligned with PluginProcessorLibrary.cpp:
// only negotiated MPE managers (or unassigned channel 1) select programs.
bool acceptsMidiProgramChannel(const cs80::Engine& engine, int channel) noexcept
{
    if (!engine.isMpeEnabled()) return true;
    const auto role = engine.getMpeZones().role(channel);
    return role == cs80::MpeZoneLayout::Role::lowerMaster
        || role == cs80::MpeZoneLayout::Role::upperMaster
        || (channel == 1 && role == cs80::MpeZoneLayout::Role::none);
}

// These describe the player's setup and survive a sound recall in the native
// adapter too (Cs80AudioProcessor::isPhysicalSetupParameter).
bool isPhysicalSetupParameter(int index) noexcept
{
    return index == cs80::P_kasScanTiming || index == cs80::P_velocityCurve
        || index == cs80::P_pressureCurve || index == cs80::P_pressureThreshold
        || index == cs80::P_ribbonCcEnable || index == cs80::P_ribbonCc
        || index == cs80::P_tuningMode || index == cs80::P_footswitchPlugged
        || index == cs80::P_footswitchPressed || index == cs80::P_footMode
        || index == cs80::P_outputLevel || index == cs80::P_oversampling
        || index == cs80::P_outputJack || index == cs80::P_driftModel;
}

struct WebState
{
    // The shared clock must outlive both engines, as in PluginProcessor.
    cs80::ReleaseOrderClock releaseOrder;
    cs80::Engine first;
    cs80::Engine second;
    cs80::ParamValues values;
    std::array<float, maxFrames * 2> output {};
    std::array<float, maxFrames * 2> extensionOutput {};
    // Native library selection is shared across all accepted MIDI channels.
    int bankMsb = 0;
    int bankLsb = 0;
    std::array<float, modernSize> modernSnapshot {};
    cs80::tuning::TuningTable scalaTuning;
    std::array<float, tuningSize> tuningSnapshot {};
    cs80::HighResolutionVelocity velocity;
    cs80::modern::Transport transport { 120.0, 0.0, true, true };
    double sampleRate = 48000.0;
    float expression = 1.0f;
    int preset = -1;
    bool modified = false;
    bool extensionActive = false;

    template <class Function>
    void forEachActive(Function&& function)
    {
        function(first);
        if (extensionActive) function(second);
    }

    void apply(cs80::ParamValues next)
    {
        // Match the shipping product's useCircuitEngine boundary. The older
        // diagnostic policies remain in core, but never become browser modes.
        next[cs80::P_parityMode] = 0.0f;
        next[cs80::P_sourcePerformance] = 1.0f;
        values = next;
        first.setParams(values);
        const bool wantsExtension = first.getVoiceMode() == 1;
        if (wantsExtension)
        {
            second.setParams(values);
            second.setModernConfig(first.getModernConfig());
            second.setTransport(first.getModernTransport());
            if (!extensionActive)
            {
                second.reset();
                second.inheritControllerStateFrom(first);
            }
            second.setExpression(expression);
        }
        else if (extensionActive)
        {
            second.allNotesOff(false, 0);
        }
        extensionActive = wantsExtension;
        first.setExpression(expression);
    }

    void noteOn(int note, float amount, int channel)
    {
        auto& target = extensionActive
            ? cs80::SixteenVoiceRouter::noteOnTarget(first, second) : first;
        target.noteOn(note, amount, channel);
    }

    void noteOff(int note, int channel)
    {
        if (extensionActive && cs80::SixteenVoiceRouter::noteOff(first, second, note, channel))
            return;
        forEachActive([&](cs80::Engine& engine) { engine.noteOff(note, channel); });
    }
};

std::unique_ptr<WebState> state;
const char* lastError = "";
std::string detailedError;

int reject(const char* message)
{
    lastError = message;
    return 0;
}

int accept()
{
    lastError = "";
    return 1;
}

int rejectDetail(const std::string& message)
{
    detailedError = message;
    lastError = detailedError.c_str();
    return 0;
}

bool validChannel(int channel) { return channel >= 1 && channel <= 16; }
bool validNote(int note) { return note >= 0 && note <= 127; }
bool validParameter(int index) { return index >= 0 && index < cs80::P_numParams; }

void appendQuoted(std::string& out, const std::string& value)
{
    static constexpr char hex[] = "0123456789abcdef";
    out += '"';
    for (const unsigned char character : value)
    {
        if (character == '"' || character == '\\')
        {
            out += '\\';
            out += static_cast<char>(character);
        }
        else if (character < 0x20)
        {
            out += "\\u00";
            out += hex[character >> 4];
            out += hex[character & 15];
        }
        else
        {
            out += static_cast<char>(character);
        }
    }
    out += '"';
}

std::string makeMetadata()
{
    std::string out;
    out.reserve(500000);
    out += "{\"schema\":1,\"engine\":\"CS-80 Reference\",\"revision\":";
    appendQuoted(out, cs80::curatedLibraryRevision);
    out += ",\"sourceCommit\":";
    appendQuoted(out, CS80_WEB_SOURCE_COMMIT);
    out += ",\"defaultPreset\":" + std::to_string(cs80::programIndexForCurated(0));
    out += ",\"maxFrames\":" + std::to_string(maxFrames);
    out += ",\"params\":[";
    for (int i = 0; i < cs80::P_numParams; ++i)
    {
        if (i != 0) out += ',';
        const auto& definition = cs80::paramDef(i);
        const int channel = i >= cs80::P_ch1Start && i < cs80::P_legacyNumParams
            ? (i < cs80::P_ch2Start ? 1 : 2) : 0;
        out += "{\"index\":" + std::to_string(i) + ",\"id\":";
        appendQuoted(out, cs80::paramId(i));
        out += ",\"name\":";
        appendQuoted(out, definition.name);
        out += ",\"min\":" + std::to_string(definition.min);
        out += ",\"max\":" + std::to_string(definition.max);
        const float initial = i == cs80::P_sourcePerformance ? 1.0f
            : i == cs80::P_parityMode ? 0.0f : definition.def;
        out += ",\"default\":" + std::to_string(initial);
        out += ",\"skew\":" + std::to_string(definition.skew);
        out += ",\"unit\":";
        appendQuoted(out, definition.unit);
        out += ",\"group\":";
        appendQuoted(out, definition.group);
        out += ",\"channel\":" + std::to_string(channel);
        out += ",\"readOnly\":";
        out += i == cs80::P_parityMode || i == cs80::P_sourcePerformance ? "true" : "false";
        out += '}';
    }
    out += "],\"presets\":[";
    const auto& bank = cs80::programLibrary();
    for (std::size_t i = 0; i < bank.size(); ++i)
    {
        if (i != 0) out += ',';
        const auto& preset = bank[i];
        out += "{\"index\":" + std::to_string(i) + ",\"name\":";
        appendQuoted(out, preset.name);
        out += ",\"category\":";
        appendQuoted(out, preset.category);
        out += ",\"description\":";
        appendQuoted(out, preset.description);
        out += ",\"library\":";
        appendQuoted(out, preset.library == cs80::ProgramLibrary::filmScoring ? "Film Scoring"
            : preset.library == cs80::ProgramLibrary::curated ? "Curated" : "Original");
        out += ",\"tags\":[";
        for (std::size_t tag = 0; tag < preset.tags.size(); ++tag)
        {
            if (tag != 0) out += ',';
            appendQuoted(out, preset.tags[tag]);
        }
        out += "]}";
    }
    out += "],\"modern\":{\"schema\":1,\"count\":" + std::to_string(modernSize);
    out += ",\"slots\":16,\"slotOffset\":1,\"slotStride\":4,\"msegs\":3,\"msegOffset\":65,\"msegStride\":103,\"maxPoints\":32";
    out += ",\"sourceNames\":[";
    for (int i = 0; i < cs80::modern::kModSourceCount; ++i)
    {
        if (i) out += ',';
        appendQuoted(out, cs80::modern::sourceName(static_cast<cs80::modern::ModSource>(i)));
    }
    out += "],\"destinationNames\":[";
    for (int i = 0; i < cs80::modern::kModDestinationCount; ++i)
    {
        if (i) out += ',';
        appendQuoted(out, cs80::modern::destinationName(static_cast<cs80::modern::ModDestination>(i)));
    }
    out += "],\"targetNames\":[\"Both layers\",\"Layer I\",\"Layer II\"]";
    out += ",\"loopNames\":[\"Off\",\"While held\",\"Always\"],\"triggerNames\":[\"Per note\",\"Mono phrase\",\"Free running\"]";
    std::array<float, modernSize> defaultModern;
    encodeModern(cs80::modern::ModernConfig {}, defaultModern);
    out += ",\"defaults\":[";
    for (int i = 0; i < modernSize; ++i)
    {
        if (i) out += ',';
        out += std::to_string(defaultModern[static_cast<std::size_t>(i)]);
    }
    out += "]},\"tuning\":{\"count\":256,\"pitchOffset\":0,\"mappedOffset\":128,\"notes\":128},\"browserFeatures\":{\"modernConfig\":true,\"scala\":true,\"externalAudioInput\":false}}";
    return out;
}
} // namespace

extern "C"
{
CS80_WEB_EXPORT int cs80_web_init(double sampleRate)
{
    if (!std::isfinite(sampleRate) || sampleRate < 8000.0 || sampleRate > 192000.0)
        return reject("Sample rate must be between 8000 and 192000 Hz.");
    // Reinitialization is a disconnected lifecycle operation, not a patch
    // transaction. Release the old delay banks before allocating replacements
    // so repeated starts fit the same fixed WebAssembly memory budget.
    state.reset();
    // Construct/prepare off the live graph. Both instruments and all FX storage
    // exist before note playback, including the optional 16-voice extension.
    auto next = std::unique_ptr<WebState>(new (std::nothrow) WebState);
    if (!next) return reject("Unable to allocate the synthesizer.");
    next->sampleRate = sampleRate;
    next->first.bindReleaseOrderClock(next->releaseOrder);
    next->second.bindReleaseOrderClock(next->releaseOrder);
    next->first.prepare(sampleRate);
    next->second.prepare(sampleRate);
    next->first.setTransport(next->transport);
    next->second.setTransport(next->transport);
    const auto& bank = cs80::programLibrary();
    next->preset = cs80::programIndexForCurated(0);
    if (next->preset < 0 || next->preset >= static_cast<int>(bank.size()))
        return reject("The factory library is unavailable.");
    next->apply(bank[static_cast<std::size_t>(next->preset)].values);
    state = std::move(next);
    return accept();
}

CS80_WEB_EXPORT void cs80_web_shutdown(void)
{
    state.reset();
    lastError = "";
}

CS80_WEB_EXPORT const char* cs80_web_error(void) { return lastError; }
CS80_WEB_EXPORT int cs80_web_max_frames(void) { return maxFrames; }
CS80_WEB_EXPORT int cs80_web_param_count(void) { return cs80::P_numParams; }
CS80_WEB_EXPORT int cs80_web_preset_count(void) { return static_cast<int>(cs80::programLibrary().size()); }

CS80_WEB_EXPORT const float* cs80_web_factory_values(int index)
{
    const auto& bank = cs80::programLibrary();
    if (index < 0 || static_cast<std::size_t>(index) >= bank.size()) return nullptr;
    return bank[static_cast<std::size_t>(index)].values.v.data();
}

CS80_WEB_EXPORT const char* cs80_web_metadata(void)
{
    static const std::string metadata = makeMetadata();
    return metadata.c_str();
}

CS80_WEB_EXPORT float* cs80_web_render(int frames)
{
    if (!state)
    {
        reject("The synthesizer has not been initialized.");
        return nullptr;
    }
    if (frames < 1 || frames > maxFrames)
    {
        reject("Render size is outside the supported range.");
        return nullptr;
    }
    state->first.setTransport(state->transport);
    state->first.render(state->output.data(), frames);
    if (state->extensionActive)
    {
        state->second.setTransport(state->transport);
        state->second.render(state->extensionOutput.data(), frames);
        for (int i = 0; i < frames * 2; ++i)
            state->output[static_cast<std::size_t>(i)] += state->extensionOutput[static_cast<std::size_t>(i)];
    }
    if (state->transport.playing)
        state->transport.ppq += frames / state->sampleRate * state->transport.bpm / 60.0;
    // Never propagate an exceptional DSP value into the browser's audio graph.
    // No limiter or altered gain is applied to normal engine output.
    for (int i = 0; i < frames * 2; ++i)
        if (!std::isfinite(state->output[static_cast<std::size_t>(i)]))
        {
            state->output[static_cast<std::size_t>(i)] = 0.0f;
            lastError = "Nonfinite audio was silenced.";
        }
    return state->output.data();
}

CS80_WEB_EXPORT int cs80_web_active_voices(void)
{
    return state ? state->first.activeVoices()
        + (state->extensionActive ? state->second.activeVoices() : 0) : 0;
}

CS80_WEB_EXPORT int cs80_web_latency_samples(void)
{
    return state ? state->first.getLatencySamples() : 0;
}

CS80_WEB_EXPORT const float* cs80_web_params(void) { return state ? state->values.v.data() : nullptr; }

CS80_WEB_EXPORT float cs80_web_get_param(int index)
{
    if (!state || !validParameter(index))
    {
        reject("Invalid parameter or uninitialized synthesizer.");
        return std::numeric_limits<float>::quiet_NaN();
    }
    return state->values[index];
}

CS80_WEB_EXPORT int cs80_web_set_param(int index, float value)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (!validParameter(index) || !std::isfinite(value)) return reject("Invalid parameter value.");
    const auto& definition = cs80::paramDef(index);
    const float accepted = index == cs80::P_sourcePerformance ? 1.0f
        : index == cs80::P_parityMode ? 0.0f : std::clamp(value, definition.min, definition.max);
    if (state->values[index] == accepted) return accept();
    auto next = state->values;
    next[index] = accepted;
    state->apply(next);
    state->modified = true;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_set_params(const float* values, int count)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (values == nullptr || count != cs80::P_numParams) return reject("Invalid parameter snapshot size.");
    cs80::ParamValues next;
    if (!decodeParameters(values, count, next)) return reject("Parameter snapshots must contain only finite values.");
    state->apply(next);
    state->modified = true;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_load_preset(int index)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    const auto& bank = cs80::programLibrary();
    if (index < 0 || index >= static_cast<int>(bank.size())) return reject("Invalid preset index.");
    auto next = bank[static_cast<std::size_t>(index)].values;
    for (int i = 0; i < cs80::P_numParams; ++i)
        if (isPhysicalSetupParameter(i)) next[i] = state->values[i];
    state->apply(next);
    state->preset = index;
    state->modified = false;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_current_preset(void) { return state ? state->preset : -1; }
CS80_WEB_EXPORT int cs80_web_is_modified(void) { return state && state->modified ? 1 : 0; }

CS80_WEB_EXPORT int cs80_web_ribbon(float displacement)
{
    if (!state || !std::isfinite(displacement) || std::abs(displacement) > 1.0f)
        return reject("Invalid ribbon displacement or inactive synthesizer.");
    state->forEachActive([&](cs80::Engine& engine) { engine.setRibbon(displacement); });
    return accept();
}

CS80_WEB_EXPORT int cs80_web_note_on(int note, float velocity, int channel)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (!validNote(note) || !validChannel(channel) || !std::isfinite(velocity))
        return reject("Invalid note, velocity, or MIDI channel.");
    if (velocity <= 0.0f) state->noteOff(note, channel);
    else state->noteOn(note, std::min(1.0f, velocity), channel);
    return accept();
}

CS80_WEB_EXPORT int cs80_web_note_off(int note, int channel)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (!validNote(note) || !validChannel(channel)) return reject("Invalid note or MIDI channel.");
    state->noteOff(note, channel);
    return accept();
}

CS80_WEB_EXPORT int cs80_web_accepts_program_channel(int channel)
{
    return state && validChannel(channel) && acceptsMidiProgramChannel(state->first, channel) ? 1 : 0;
}

CS80_WEB_EXPORT int cs80_web_midi(int status, int data1, int data2)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (status < 0x80 || status > 0xef || data1 < 0 || data1 > 127 || data2 < 0 || data2 > 127)
        return reject("Invalid MIDI channel message.");
    const int channel = (status & 15) + 1;
    const int type = status & 0xf0;
    switch (type)
    {
        case 0x80:
            state->velocity.noteOff(channel);
            state->noteOff(data1, channel);
            break;
        case 0x90:
            if (data2 == 0)
            {
                state->velocity.noteOff(channel);
                state->noteOff(data1, channel);
            }
            else
                state->noteOn(data1, state->velocity.noteOnVelocity(channel, data2), channel);
            break;
        case 0xa0:
        {
            const auto role = state->first.getMpeZones().role(channel);
            if (!(state->first.isMpeEnabled()
                && (role == cs80::MpeZoneLayout::Role::lowerMember
                    || role == cs80::MpeZoneLayout::Role::upperMember)))
                state->forEachActive([&](cs80::Engine& e) { e.polyPressure(data1, data2 / 127.0f, channel); });
            break;
        }
        case 0xb0:
        {
            if (acceptsMidiProgramChannel(state->first, channel))
            {
                if (data1 == 0) state->bankMsb = data2;
                if (data1 == 32) state->bankLsb = data2;
            }
            if (data1 == 88) state->velocity.controlChange(channel, data2);
            if (data1 == 11) state->expression = data2 / 127.0f;
            if (data1 == 121)
            {
                state->expression = 1.0f;
                state->velocity.resetChannel(channel);
            }
            const auto previousRoles = state->first.getMpeZones().channelRoles();
            state->forEachActive([&](cs80::Engine& e) { e.controlChange(data1, data2 / 127.0f, channel); });
            if (data1 == 6 && state->first.isMpeEnabled())
            {
                const auto changed = state->first.getMpeZones().changedRoleMask(previousRoles);
                for (int c = 1; c <= 16; ++c)
                    if ((changed & (1u << (c - 1))) != 0) state->velocity.resetChannel(c);
            }
            break;
        }
        case 0xc0:
        {
            if (!acceptsMidiProgramChannel(state->first, channel)) return accept();
            const int index = cs80::programIndexForMidi(state->bankMsb, state->bankLsb, data1);
            if (index < 0) return reject("MIDI bank/program address is unavailable.");
            return cs80_web_load_preset(index);
        }
        case 0xd0:
            state->forEachActive([&](cs80::Engine& e) { e.channelPressure(channel, data1 / 127.0f); });
            break;
        case 0xe0:
        {
            const float bend = ((data1 | (data2 << 7)) - 8192) / 8192.0f;
            state->forEachActive([&](cs80::Engine& e) { e.pitchBend(channel, bend); });
            break;
        }
        default:
            return reject("Unsupported MIDI channel message.");
    }
    return accept();
}

CS80_WEB_EXPORT int cs80_web_sysex(const unsigned char* data, int size)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (data == nullptr || size < 2 || size > 4096 || data[0] != 0xf0 || data[size - 1] != 0xf7)
        return reject("Invalid or oversized System Exclusive message.");
    const bool applied = state->first.handleSysEx(data, size);
    // Keep tuning tables ready when the second instrument is dormant.
    state->second.handleSysEx(data, size);
    return applied ? accept() : reject("Unsupported MIDI tuning message.");
}

CS80_WEB_EXPORT void cs80_web_panic(void)
{
    if (!state) return;
    state->first.reset();
    state->second.reset();
    state->expression = 1.0f;
    state->first.setExpression(state->expression);
    state->second.setExpression(state->expression);
    state->velocity.reset();
    state->output.fill(0.0f);
    state->extensionOutput.fill(0.0f);
    lastError = "";
}

CS80_WEB_EXPORT int cs80_web_set_tempo(double bpm)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (!std::isfinite(bpm) || bpm < 20.0 || bpm > 400.0) return reject("Tempo must be between 20 and 400 BPM.");
    state->transport.bpm = bpm;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_set_transport(double bpm, int playing, double ppq)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (!std::isfinite(bpm) || bpm < 20.0 || bpm > 400.0 || !std::isfinite(ppq)
        || std::abs(ppq) > 1.0e12 || (playing != 0 && playing != 1))
        return reject("Invalid transport settings.");
    state->transport = { bpm, ppq, true, playing != 0 };
    return accept();
}

CS80_WEB_EXPORT int cs80_web_modern_size(void) { return modernSize; }

CS80_WEB_EXPORT const float* cs80_web_modern_data(void)
{
    if (!state)
    {
        reject("The synthesizer has not been initialized.");
        return nullptr;
    }
    encodeModern(state->first.getModernConfig(), state->modernSnapshot);
    return state->modernSnapshot.data();
}

CS80_WEB_EXPORT int cs80_web_set_modern(const float* values, int count)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    cs80::modern::ModernConfig next;
    if (!decodeModern(values, count, next))
        return reject("Invalid modulation configuration: check routing, point order, levels, and loop bounds.");
    // Validate the complete copy first, then publish it to both instruments.
    // Keep dormant extension configuration ready for the next voice-mode edit.
    state->first.setModernConfig(next);
    state->second.setModernConfig(next);
    state->modified = true;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_reset_modern(void)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    state->first.setModernConfig(cs80::modern::ModernConfig {});
    state->second.setModernConfig(cs80::modern::ModernConfig {});
    state->modified = true;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_tuning_size(void) { return tuningSize; }

CS80_WEB_EXPORT const float* cs80_web_tuning_data(void)
{
    if (!state)
    {
        reject("The synthesizer has not been initialized.");
        return nullptr;
    }
    for (int note = 0; note < 128; ++note)
    {
        state->tuningSnapshot[static_cast<std::size_t>(note)] = state->scalaTuning.pitch[static_cast<std::size_t>(note)];
        state->tuningSnapshot[static_cast<std::size_t>(128 + note)] = state->scalaTuning.mapped[static_cast<std::size_t>(note)] ? 1.0f : 0.0f;
    }
    return state->tuningSnapshot.data();
}

CS80_WEB_EXPORT int cs80_web_set_tuning(const float* values, int count)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (!values || count != tuningSize) return reject("Invalid tuning table size.");
    cs80::tuning::TuningTable next;
    if (!decodeTuning(values, count, next))
        return reject("Invalid tuning table: pitches must be renderable and mapped flags must be 0 or 1.");
    state->scalaTuning = next;
    state->first.setScalaTuning(next);
    state->second.setScalaTuning(next);
    state->modified = true;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_load_scala(const char* scl, int sclSize, const char* kbm, int kbmSize)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    if (!scl || sclSize < 1 || sclSize > 65536 || kbmSize < 0 || kbmSize > 65536 || (kbmSize > 0 && !kbm))
        return reject("Invalid Scala/KBM text size (maximum 64 KiB each).");
    // Parsing is an explicit suspended-graph operation; regular rendering and
    // parameter/MSEG/routing edits never construct strings or parse text.
    cs80::tuning::Scale scale;
    auto error = cs80::tuning::parseScale(std::string(scl, static_cast<std::size_t>(sclSize)), scale);
    if (!error.empty()) return rejectDetail("Scala scale: " + error);
    auto mapping = cs80::tuning::defaultMapping(scale);
    if (kbmSize > 0)
    {
        error = cs80::tuning::parseKeyboardMapping(std::string(kbm, static_cast<std::size_t>(kbmSize)), mapping);
        if (!error.empty()) return rejectDetail("Scala keyboard mapping: " + error);
    }
    cs80::tuning::TuningTable next;
    error = cs80::tuning::buildTable(scale, mapping, next);
    if (!error.empty()) return rejectDetail("Scala tuning: " + error);
    state->scalaTuning = next;
    state->first.setScalaTuning(next);
    state->second.setScalaTuning(next);
    auto parameters = state->values;
    parameters[cs80::P_tuningMode] = 1.0f;
    state->apply(parameters);
    state->modified = true;
    return accept();
}

CS80_WEB_EXPORT int cs80_web_set_patch(const float* params, int paramCount,
                                      const float* modern, int modernCount,
                                      const float* tuning, int tuningCount,
                                      double bpm, int preset)
{
    if (!state) return reject("The synthesizer has not been initialized.");
    cs80::ParamValues parameters;
    cs80::modern::ModernConfig configuration;
    cs80::tuning::TuningTable table;
    // No engine, controller, patch identity, or transport state is touched until
    // every field passes the same semantic validators as the individual APIs.
    if (!decodeParameters(params, paramCount, parameters)) return reject("Invalid patch parameter snapshot.");
    if (!decodeModern(modern, modernCount, configuration)) return reject("Invalid patch modulation configuration.");
    if (!decodeTuning(tuning, tuningCount, table)) return reject("Invalid patch tuning table.");
    if (!std::isfinite(bpm) || bpm < 20.0 || bpm > 400.0) return reject("Patch tempo must be between 20 and 400 BPM.");
    if (preset < -1 || preset >= static_cast<int>(cs80::programLibrary().size())) return reject("Invalid patch preset identity.");
    state->first.setModernConfig(configuration);
    state->second.setModernConfig(configuration);
    state->scalaTuning = table;
    state->first.setScalaTuning(table);
    state->second.setScalaTuning(table);
    state->transport.bpm = bpm;
    state->apply(parameters);
    state->preset = preset;
    state->modified = true;
    return accept();
}

CS80_WEB_EXPORT double cs80_web_tempo(void) { return state ? state->transport.bpm : 0.0; }
} // extern "C"
