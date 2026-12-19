#pragma once

#include "FactoryPresets.h"
#include "InstrumentBody.h"
#include "CinematicFxModels.h"

#include <algorithm>
#include <string_view>

namespace cs80::concert
{
// Retain the effect chain (including its ordering, drive, tempo and routing).
// Work on room returns independently from the VCA and instrument damping.
// For the hall, A maps to 0.45 * 31^A seconds and D to 1 + 79*D ms.
inline void space(FactoryPreset& preset)
{
    using fx::ExtModel;
    struct Slot { int model, mix, a, b, c, d; };
    constexpr Slot slots[] = {
        { P_fx1ExtModel, P_fx1Mix, P_fx1ParamA, P_fx1ParamB, P_fx1ParamC, P_fx1ParamD },
        { P_fx2ExtModel, P_fx2Mix, P_fx2ParamA, P_fx2ParamB, P_fx2ParamC, P_fx2ParamD },
        { P_fx3ExtModel, P_fx3Mix, P_fx3ParamA, P_fx3ParamB, P_fx3ParamC, P_fx3ParamD },
        { P_fx4ExtModel, P_fx4Mix, P_fx4ParamA, P_fx4ParamB, P_fx4ParamC, P_fx4ParamD }
    };
    const auto role = [&](std::string_view tag) {
        return std::find(preset.tags.begin(), preset.tags.end(), tag) != preset.tags.end();
    };
    const auto has = [&](std::string_view word) { return preset.name.find(word) != preset.name.npos; };
    auto& p = preset.values;
    for (auto slot : slots)
    {
        const auto model = static_cast<ExtModel>(int(p[slot.model]));
        float& mix = p[slot.mix];
        float& a = p[slot.a];
        float& b = p[slot.b];
        float& c = p[slot.c];
        float& d = p[slot.d];
        if (mix <= 0) continue;

        if (role("brass-braams") && model == ExtModel::hall)
        {
            const bool far = has("Ghost Ship") || has("Distant") || has("Echo");
            const bool call = has("Fanfare") || has("Foghorn") || has("Trumpet");
            const bool sub = p[P_voiceMode] >= 2;
            mix *= far ? 1.08f : call ? 0.66f : sub ? 0.70f : 0.86f;
            a = std::min(0.91f, a * (far ? 1.08f : sub ? 0.78f : 0.92f));
            c *= far ? 0.68f : 0.94f;
            d = far ? 0.08f : call ? 0.39f : 0.32f;
        }

        if (role("pads-atmospheres"))
        {
            if (model == ExtModel::shimmer)
            {
                // Let the main vowel remain intelligible below the return.
                const bool cloud = has("Cloud") || has("Mist");
                mix *= cloud ? 0.95f : 0.78f;
                b *= has("Halo") ? 0.89f : 0.72f;
                c *= cloud ? 0.7f : 0.91f;
            }
            if (model == ExtModel::hall)
            {
                const bool close = has("Faded") || has("Warm") || has("Quiet");
                a *= close ? 0.72f : 0.92f;
                b *= close ? 0.78f : 0.96f;
                mix *= close ? 0.72f : 0.94f;
                d = close ? 0.12f : 0.44f;
            }
        }

        if (role("strings-choirs"))
        {
            const bool close = has("Chamber") || has("Solo") || has("Adagio");
            const bool singing = has("Choir") || has("Voice") || has("Angel");
            if (model == ExtModel::hall)
            {
                mix *= close ? 0.71f : singing ? 0.89f : 0.87f;
                a *= close ? 0.74f : 0.92f;
                c *= singing ? 0.82f : 0.94f;
                d = close ? 0.19f : singing ? 0.52f : 0.38f;
            }
            // Protect the centre image of the bowed ranks and vowels.
            if (model == ExtModel::dimChorus) { mix *= 0.68f; b *= 0.79f; }
        }

        if (role("pulses-ostinatos"))
        {
            // Keep clocked subdivisions readable behind the dry pulse.
            const bool bounce = has("Echo") || has("Sonar") || has("Glass");
            if (model == ExtModel::pingPong)
            {
                mix *= bounce ? 1.08f : 0.81f;
                b *= bounce ? 0.97f : 0.74f;
                c *= bounce ? 0.96f : 0.81f;
            }
            if (model == ExtModel::hall)
            {
                a *= bounce ? 0.95f : 0.71f;
                mix *= bounce ? 0.88f : 0.65f;
                d = bounce ? 0.24f : 0.13f;
            }
        }

        if (role("drones-subscapes") && model == ExtModel::hall)
        {
            const bool bell = has("Bell") || has("Tibetan");
            const bool low = has("Sub") || has("Tectonic") || has("Abyss");
            mix *= low ? 0.62f : bell ? 0.89f : 0.80f;
            a *= low ? 0.76f : bell ? 0.91f : 0.97f;
            c *= has("Mountain") ? 0.66f : low ? 0.84f : 0.93f;
            d = bell ? 0.48f : 0.19f;
        }

        if (role("leads-themes"))
        {
            const bool distant = has("Distant") || has("Mist") || has("Dawn");
            const bool dry = has("Saxophone") || has("Whisper") || has("Solo");
            if (model == ExtModel::hall)
            {
                mix *= distant ? 1.03f : dry ? 0.60f : 0.76f;
                a *= distant ? 0.95f : dry ? 0.72f : 0.87f;
                c *= distant ? 0.78f : 0.95f;
                d = distant ? 0.13f : 0.47f;
            }
            if (model == ExtModel::pingPong) { mix *= 0.88f; b *= 0.78f; }
        }

        if (role("keys-plucks-bells"))
        {
            const bool close = has("Felt") || has("Music Box") || has("Organette") || has("Clock");
            const bool far = has("Distant") || has("Ballroom") || has("Cathedral");
            if (model == ExtModel::hall)
            {
                mix *= close ? 0.57f : far ? 1.04f : 0.84f;
                a *= close ? 0.62f : far ? 0.98f : 0.84f;
                b *= close ? 0.72f : 0.96f;
                c *= close || far ? 0.75f : 0.96f;
                d = close ? 0.15f : far ? 0.07f : 0.36f;
            }
            if (model == ExtModel::shimmer) { mix *= 0.79f; b *= 0.81f; }
            if (model == ExtModel::pingPong && !has("Echo")) b *= 0.7f;
        }

        // Shortening the metal strikes removes several dB of energy from
        // the first 50 ms. Recover presence on the existing compressor.
        if (role("impacts-risers") && model == ExtModel::busComp && static_cast<int>(p[P_body1Model]) == body::bell)
        {
            a = 0.65f;
            d = 0.52f;
        }

        if (role("impacts-risers") && model == ExtModel::hall)
        {
            const bool ping = has("Sonar");
            const bool rise = has("Riser") || has("Swell") || has("Whoosh");
            const bool strike = has("Anvil") || has("Clang") || has("Gate");
            // Keep the dry transient in front of the early reflections.
            mix *= ping ? 0.68f : rise ? 0.89f : strike ? 0.81f : 0.66f;
            a *= ping ? 0.94f : rise ? 0.8f : strike ? 0.87f : 0.72f;
            c *= ping ? 0.76f : strike ? 0.98f : 0.84f;
            d = ping ? 0.72f : rise ? 0.09f : 0.42f;
        }

        if (role("scifi-noir"))
        {
            const bool slow = has("Halo") || has("Glow") || has("Swell") || has("Dream");
            const bool dark = has("Fog") || has("Noir") || has("Midnight");
            if (model == ExtModel::hall)
            {
                mix *= slow ? 0.97f : dark ? 0.87f : 0.74f;
                a *= slow ? 0.96f : 0.84f;
                c *= dark ? 0.64f : 0.91f;
                d = slow ? 0.19f : 0.45f;
            }
            if (model == ExtModel::dimChorus) { mix *= slow ? 0.91f : 0.74f; b *= 0.85f; }
        }
    }
}
} // namespace cs80::concert
