// Check what survives both ranks and the factory effects in a played note.
// These comparisons measure articulation and relative tone in the mix.
#include "core/Engine.h"
#include "core/FactoryPresets.h"
#include "core/InstrumentBodyMaterials.h"
#include "core/InstrumentBodyVariants.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <map>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

using namespace cs80;

namespace
{
int failures = 0;

void bankConsistency()
{
    // A different master trim alone must not turn one program into two.
    std::map<std::array<float, P_numParams>, std::string> voices;
    for (const auto& preset : programLibrary())
    {
        auto values = preset.values;
        for (int i = 0; i < P_numParams; ++i)
            if (!std::isfinite(values[i]) || values[i] < paramDef(i).min || values[i] > paramDef(i).max)
                throw std::runtime_error(preset.name + " has an invalid " + paramId(i));

        for (int ch = 0; ch < 2; ++ch)
        {
            const int model = static_cast<int>(values[bodyParam(ch, 0)]);
            const int variant = static_cast<int>(values[bodyVariantParam(ch)]);
            const int material = static_cast<int>(values[bodyMaterialParam(ch)]);
            if (body::compatibleVariant(model, variant) != variant ||
                body::compatibleMaterial(model, material) != material)
            {
                ++failures;
                std::printf("FAIL %s rank %d falls back to the standard body\n", preset.name.c_str(), ch + 1);
            }
        }

        values[P_volume] = 0.0f;
        const auto [it, unique] = voices.emplace(values.v, preset.name);
        if (!unique)
        {
            ++failures;
            std::printf("FAIL duplicate voicing for %s and %s\n", it->second.c_str(), preset.name.c_str());
        }
    }
    std::printf("%zu distinct factory voicings in %zu programs\n", voices.size(), programLibrary().size());
}

constexpr int rate = 44100;
constexpr int frame(int ms) { return ms * rate / 1000; }

struct Window
{
    double levelDb;
    double brightnessDb;
};

Window measure(const std::vector<float>& stereo, int beginMs, int endMs)
{
    // The first difference weights higher frequencies more strongly. Divide
    // its energy by signal energy so a gain change cannot count as a change
    // in colour. Combine channel powers to avoid stereo phase cancellation.
    double energy = 0.0, difference = 0.0;
    const auto first = static_cast<size_t>(2 * frame(beginMs));
    const auto last = static_cast<size_t>(2 * frame(endMs));
    for (auto i = first; i < last; ++i)
    {
        const double sample = stereo[i];
        const double delta = i < 2 ? 0.0 : sample - stereo[i - 2];
        energy += sample * sample;
        difference += delta * delta;
    }
    const auto db = [](double power) { return 10.0 * std::log10(std::max(power, 1.0e-20)); };
    return { db(energy / static_cast<double>(last - first)), db(difference) - db(energy) };
}

struct Note
{
    Window opening, attack, body, late;
    double lateRelativeDb() const { return late.levelDb - attack.levelDb; }
};

Note play(const char* name, int note = 60, float velocity = 0.9f, bool press = false)
{
    const auto& bank = programLibrary();
    const auto found = std::find_if(bank.begin(), bank.end(), [name](const auto& p) { return p.name == name; });
    if (found == bank.end()) throw std::runtime_error(std::string("Missing program ") + name);

    auto engine = std::make_unique<Engine>();
    engine->prepare(rate);
    engine->setParams(found->values);
    engine->noteOn(note, velocity, 1);
    std::vector<float> audio(2 * frame(1100));
    int at = 0;
    for (const int end : { frame(150), frame(1100) })
    {
        if (press && at == frame(150)) engine->channelPressure(1, 0.9f);
        while (at < end)
        {
            const int count = std::min(256, end - at);
            engine->render(audio.data() + 2 * at, count);
            at += count;
        }
    }
    for (float sample : audio)
        if (!std::isfinite(sample) || std::abs(sample) >= 1.0f)
            throw std::runtime_error(found->name + " produced nonfinite or full-scale audio");

    Note result { measure(audio, 0, 30), measure(audio, 30, 150),
                  measure(audio, 350, 700), measure(audio, 700, 1100) };
    // Even the gradual riser must have signal in the measured windows.
    // A detached note is free to fade completely in the final window.
    if (result.attack.levelDb < -65.0 || result.body.levelDb < -65.0 ||
        std::max(result.attack.levelDb, result.body.levelDb) < -55.0)
        throw std::runtime_error(found->name + " has insufficient attack or body for comparison");
    return result;
}

void contrast(const std::string& label, double measuredDb, double minimumDb)
{
    const bool pass = measuredDb >= minimumDb;
    if (!pass) ++failures;
    std::printf("%s %-65s %+.2f dB (minimum %+.1f)\n", pass ? "PASS" : "FAIL", label.c_str(), measuredDb, minimumDb);
}

void windAndBrass()
{
    const auto mist = play("Highland Mist Flute");
    const auto moon = play("Moonlit Flute Theme");
    const auto reed = play("Velvet Oboe Soliloquy");
    const auto rise = [](const Note& n) { return n.attack.levelDb - n.opening.levelDb; };
    contrast("The two flute entrances differ in timing or breath colour",
             std::max(std::abs(rise(mist) - rise(moon)),
                      std::abs(mist.opening.brightnessDb - moon.opening.brightnessDb)), 1.5);
    contrast("Sustained oboe has more upper energy than the flutes",
             reed.body.brightnessDb - std::max(mist.body.brightnessDb, moon.body.brightnessDb), 3.0);
    contrast("Muted trumpet has more edge than the covered horn",
             play("Muted Trumpet").body.brightnessDb - play("Covered Horn").body.brightnessDb, 3.0);

    // Time-matched reference renders separate aftertouch from natural swells.
    struct Gesture { const char* name; int note; };
    for (const auto& [name, note] : { Gesture { "Cuivre Brass", 60 }, Gesture { "Pressure Bass", 48 } })
    {
        const auto reference = play(name, note);
        const auto pressed = play(name, note, 0.9f, true);
        contrast(std::string(name) + " brightens under pressure",
                 pressed.body.brightnessDb - reference.body.brightnessDb, 1.0);
    }
}

void struckAndPlucked()
{
    const auto felt = play("Nordic Felt Piano");
    const auto soft = play("Nordic Felt Piano", 60, 0.3f);
    const auto grand = play("Velvet Grand Cinema");
    contrast("Firmer felt-piano strike increases level", felt.attack.levelDb - soft.attack.levelDb, 4.0);
    contrast("Firmer felt-piano strike also brightens the hammer",
             felt.attack.brightnessDb - soft.attack.brightnessDb, 1.0);
    contrast("Grand retains more of its attack level than felt piano",
             grand.lateRelativeDb() - felt.lateRelativeDb(), 1.0);
    contrast("Steel guitar has a brighter pick than nylon",
             play("Tone II: Guitar 2").attack.brightnessDb - play("Tone I: Guitar 1").attack.brightnessDb, 1.0);
    contrast("Koto has a sharper pluck than harp",
             play("Golden Koto Echoes").attack.brightnessDb - play("Ethereal Cinema Harp").attack.brightnessDb, 3.0);
    contrast("Metal bars ring longer than wooden bars",
             play("Vibraphone").lateRelativeDb() - play("Marimba").lateRelativeDb(), 4.0);
}

void cinematicArticulation()
{
    const auto violin = play("Silk Violin Theme");
    const auto pluck = play("Shadow Pizzicato");
    contrast("Bowed string sustains while pizzicato damps on the held key",
             violin.lateRelativeDb() - pluck.lateRelativeDb(), 15.0);
    contrast("Ghost ship brass swells later than the siren foghorn",
             play("Ghost Ship Brass").lateRelativeDb() - play("Siren Foghorn").lateRelativeDb(), 1.5);

    const auto impact = play("Colossal Sub Boom");
    const auto riser = play("Photon Surge Riser");
    contrast("Riser grows on a held key", riser.lateRelativeDb(), 6.0);
    contrast("Sub impact recedes from its initial hit", -impact.lateRelativeDb(), 4.0);
    contrast("Depth charge strikes and fades on a held key", -play("Abyssal Depth Charge").lateRelativeDb(), 6.0);

    const auto anvil = play("Anvil Clang Impact");
    contrast("Anvil has more high-frequency attack than the sub impact",
             anvil.attack.brightnessDb - impact.attack.brightnessDb, 6.0);
    contrast("Anvil has a sharper initial transient than the sonar ping",
             anvil.opening.brightnessDb - play("Sonar Ping Abyss").opening.brightnessDb, 3.0);
}
} // namespace

int main()
{
    try
    {
        bankConsistency();
        windAndBrass();
        struckAndPlucked();
        cinematicArticulation();
    }
    catch (const std::exception& e)
    {
        ++failures;
        std::printf("FAIL %s\n", e.what());
    }
    return failures == 0 ? 0 : 1;
}
