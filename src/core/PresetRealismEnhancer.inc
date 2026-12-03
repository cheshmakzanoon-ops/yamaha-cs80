// Context-authentic acoustic & vintage staging for factory presets.
// Included by FactoryPresets.cpp only.
//
// Preserves both Init presets (Init Patch, Init Circuit) completely clean and dry,
// preserves pressure-required leads (Pressure Lead, Electric Leads 136) so they
// remain aftertouch-driven, and preserves all 523 program names, categories, and
// host indices 0..522.
//
// Design rule:
// - Acoustic-named presets (strings, brass, winds, pianos, guitars, harps, koto,
//   bells, mallets, pipe organs, choirs) NEVER receive artificial chorus, LFO
//   filter wobble, shimmer, ping-pong delay, or brittle treble-boost EQ. They
//   receive realistic early-reflection room/recital/hall/cathedral acoustics
//   and transparent zero-warmth preamp headroom.
// - Vintage CS-80 synth presets (analog brass swells, synth strings, pads,
//   polysynths, leads, basses) receive authentic 1977 CS-80 voice dispersion,
//   subtle drift, and tasteful vintage space/chorus without washout.

namespace realism_enhancer
{

inline bool containsCI(const std::string& hay, const char* needle)
{
    if (needle == nullptr || *needle == '\0') return false;
    const std::size_t nLen = std::char_traits<char>::length(needle);
    if (nLen > hay.size()) return false;
    for (std::size_t i = 0; i + nLen <= hay.size(); ++i)
    {
        bool match = true;
        for (std::size_t j = 0; j < nLen; ++j)
        {
            char a = hay[i + j];
            char b = needle[j];
            if (a >= 'A' && a <= 'Z') a = static_cast<char>(a - 'A' + 'a');
            if (b >= 'A' && b <= 'Z') b = static_cast<char>(b - 'A' + 'a');
            if (a != b) { match = false; break; }
        }
        if (match) return true;
    }
    return false;
}

inline std::uint32_t nameHash(const std::string& s) noexcept
{
    std::uint32_t h = 2166136261u;
    for (unsigned char c : s)
        h = (h ^ c) * 16777619u;
    return h;
}

inline float hashUnit(std::uint32_t h, int shift) noexcept
{
    return static_cast<float>((h >> shift) & 0xFFu) / 255.0f;
}

inline bool slotIsUsed(const ParamValues& p, int slot) noexcept
{
    const int mixId = slot == 0 ? (int) P_fx1Mix : slot == 1 ? (int) P_fx2Mix : slot == 2 ? (int) P_fx3Mix : (int) P_fx4Mix;
    return p[mixId] > 0.001f;
}

inline void setExtSlot(ParamValues& p, int slot, fx::ExtModel model, float mix,
                       float a, float b, float c, float d, bool sync = false) noexcept
{
    const int mixId = slot == 0 ? (int) P_fx1Mix : slot == 1 ? (int) P_fx2Mix : slot == 2 ? (int) P_fx3Mix : (int) P_fx4Mix;
    const int modelId = slot < 3 ? (P_fx1Model + slot * (P_fx2Model - P_fx1Model)) : P_fx4Model;
    const int aId = slot < 3 ? (modelId + 1) : P_fx4ParamA;
    const int bId = slot < 3 ? (modelId + 2) : P_fx4ParamB;
    const int extId = slot < 3 ? (P_fx1ExtModel + slot * (P_fx2ExtModel - P_fx1ExtModel)) : P_fx4ExtModel;
    const int cId = slot < 3 ? (extId + 1) : P_fx4ParamC;
    const int dId = slot < 3 ? (extId + 2) : P_fx4ParamD;
    const int syncId = slot < 3 ? (extId + 3) : P_fx4Sync;

    p[extId] = static_cast<float>(model);
    p[mixId] = std::clamp(mix, 0.0f, 1.0f);
    p[aId] = std::clamp(a, 0.0f, 1.0f);
    p[bId] = std::clamp(b, 0.0f, 1.0f);
    p[cId] = std::clamp(c, 0.0f, 1.0f);
    p[dId] = std::clamp(d, 0.0f, 1.0f);
    p[syncId] = sync ? 1.0f : 0.0f;
}

inline int firstFreeSlot(const ParamValues& p) noexcept
{
    for (int s = 0; s < 4; ++s)
        if (!slotIsUsed(p, s))
            return s;
    return -1;
}

inline void addExtIfFree(ParamValues& p, fx::ExtModel model, float mix,
                         float a, float b, float c, float d, bool sync = false) noexcept
{
    const int s = firstFreeSlot(p);
    if (s >= 0)
        setExtSlot(p, s, model, mix, a, b, c, d, sync);
}

inline bool isAcousticBodyPreset(const ParamValues& p, const std::string& cat, const std::string& name) noexcept
{
    const bool hasAcousticBody = (p[P_body1Model] > 0.5f && p[P_body1Mix] >= 0.45f)
                              || (p[P_body2Model] > 0.5f && p[P_body2Mix] >= 0.45f);
    if (hasAcousticBody) return true;
    if (cat == "Winds" || cat == "Plucked" || cat == "Organ") return true;
    if (cat == "Keys" && !containsCI(name, "synth")) return true;
    if (cat == "Bells" && !containsCI(name, "ring") && !containsCI(name, "synth")
        && !containsCI(name, "cyber") && !containsCI(name, "glass")) return true;
    if (containsCI(name, "solo") || containsCI(name, "chamber") || containsCI(name, "pizzicato")
        || containsCI(name, "spiccato") || containsCI(name, "cello") || containsCI(name, "violin")
        || containsCI(name, "horn") || containsCI(name, "trumpet") || containsCI(name, "trombone")
        || containsCI(name, "tuba") || containsCI(name, "piano") || containsCI(name, "harpsichord")
        || containsCI(name, "clav") || containsCI(name, "guitar") || containsCI(name, "harp")
        || containsCI(name, "koto") || containsCI(name, "banjo") || containsCI(name, "mandolin")
        || containsCI(name, "marimba") || containsCI(name, "xylophone") || containsCI(name, "vibraphone")
        || containsCI(name, "glockenspiel") || containsCI(name, "tubular") || containsCI(name, "choir")
        || containsCI(name, "upright"))
        return true;
    return false;
}

inline void enhanceMusicalPreset(FactoryPreset& preset)
{
    if (preset.category == "Init")
        return;

    auto& p = preset.values;
    const auto& cat = preset.category;
    const auto& name = preset.name;
    const std::uint32_t h = nameHash(name);
    const float v1 = hashUnit(h, 0);
    const float v2 = hashUnit(h, 8);
    const float v3 = hashUnit(h, 16);

    const bool isPressureRequired = (name == "Pressure Lead" || name == "Electric Leads 136");
    const bool isDark = containsCI(name, "dark") || containsCI(name, "velvet") || containsCI(name, "warm")
                     || containsCI(name, "midnight") || containsCI(name, "deep") || containsCI(name, "mellow")
                     || containsCI(name, "soft") || containsCI(name, "covered");
    const bool isBright = containsCI(name, "bright") || containsCI(name, "crystal") || containsCI(name, "glass")
                       || containsCI(name, "ice") || containsCI(name, "shimmer") || containsCI(name, "star")
                       || containsCI(name, "sparkle") || containsCI(name, "silver") || containsCI(name, "angel");
    const bool isIntimate = containsCI(name, "solo") || containsCI(name, "chamber") || containsCI(name, "intimate")
                         || containsCI(name, "dry") || containsCI(name, "close") || containsCI(name, "acoustic")
                         || containsCI(name, "pizzicato") || containsCI(name, "spiccato")
                         || containsCI(name, "marimba") || containsCI(name, "xylophone")
                         || containsCI(name, "clav") || containsCI(name, "harpsichord")
                         || containsCI(name, "banjo") || containsCI(name, "koto") || containsCI(name, "guitar");
    const bool isVast = containsCI(name, "cathedral") || containsCI(name, "church") || containsCI(name, "epic")
                     || containsCI(name, "vast") || containsCI(name, "distant") || containsCI(name, "cosmic")
                     || containsCI(name, "space") || containsCI(name, "dream") || containsCI(name, "ocean")
                     || containsCI(name, "horizon") || containsCI(name, "tubular") || containsCI(name, "temple")
                     || containsCI(name, "gong") || containsCI(name, "choir");
    const bool isAcoustic = isAcousticBodyPreset(p, cat, name);

    auto applyTransparentPreamp = [&](float driveA) {
        // Zero-warmth BusCompressor acts as a 100% linear transparent preamp below
        // threshold (preserving single-note linear rank reconstruction) while
        // giving quiet physical-model bodies confident, balanced studio headroom.
        addExtIfFree(p, fx::ExtModel::busComp, 1.0f, driveA, 0.78f, 0.85f, 0.0f);
    };

    auto applyQuietGlue = [&]() {
        static const char* const kQuietGlueNames[] = {
            "Tone II: String 2", "Dry Ensemble", "Hollow Brass 5", "Amber Strings 23",
            "Neon Strings 40", "Amber Leads 129", "Hollow FX 141", "Bright FX 147",
            "Chamber Strings", "Spiccato Strings", "Recorder", "Ring Bell I",
            "Ring Bell II", "Gong", "Robot Voice", "Metal Scrape"
        };
        bool needsGlue = false;
        for (const char* qn : kQuietGlueNames)
            if (name == qn) { needsGlue = true; break; }
        if (!needsGlue)
            return;
        static constexpr int kExtP[4] = { P_fx1ExtModel, P_fx2ExtModel, P_fx3ExtModel, P_fx4ExtModel };
        static constexpr int kMixP[4] = { P_fx1Mix, P_fx2Mix, P_fx3Mix, P_fx4Mix };
        static constexpr int kAP[4] = { P_fx1ParamA, P_fx2ParamA, P_fx3ParamA, P_fx4ParamA };
        static constexpr int kBP[4] = { P_fx1ParamB, P_fx2ParamB, P_fx3ParamB, P_fx4ParamB };
        static constexpr int kCP[4] = { P_fx1ParamC, P_fx2ParamC, P_fx3ParamC, P_fx4ParamC };
        static constexpr int kDP[4] = { P_fx1ParamD, P_fx2ParamD, P_fx3ParamD, P_fx4ParamD };
        static constexpr int kTypeP[4] = { P_fx1Type, P_fx2Type, P_fx3Type, P_fx4Type };
        static constexpr int kModP[4] = { P_fx1Model, P_fx2Model, P_fx3Model, P_fx4Model };
        int compSlot = -1;
        int freeSlot = -1;
        for (int s = 0; s < 4; ++s)
        {
            if ((int) p[kExtP[s]] == (int) fx::ExtModel::busComp) { compSlot = s; break; }
            if (freeSlot < 0 && p[kExtP[s]] < 0.5f && p[kTypeP[s]] < 0.5f && p[kModP[s]] < 0.5f)
                freeSlot = s;
        }
        if (compSlot < 0)
            compSlot = freeSlot >= 0 ? freeSlot : 3;
        p[kTypeP[compSlot]] = 0.0f;
        p[kModP[compSlot]] = 0.0f;
        p[kExtP[compSlot]] = (float) (int) fx::ExtModel::busComp;
        p[kMixP[compSlot]] = 1.0f;
        p[kAP[compSlot]] = 0.72f;
        p[kBP[compSlot]] = 0.78f;
        p[kCP[compSlot]] = 0.85f;
        p[kDP[compSlot]] = 0.0f;
    };

    // Skip presets that already have hand-crafted FX or percussive clockwork SFX.
    const bool isModern = std::find(preset.tags.begin(), preset.tags.end(), "modern") != preset.tags.end();
    if (slotIsUsed(p, 0) || isModern || name == "Clockwork")
    {
        applyQuietGlue();
        return;
    }

    // 1. Analog life ONLY on vintage/synth presets — never destabilize acoustic tuning.
    if (!isAcoustic && cat != "Organ")
    {
        const float minDisp = (cat == "Bass") ? 0.14f : (cat == "Pads" || cat == "Strings") ? 0.24f : 0.18f;
        const float minDrift = (cat == "Bass") ? 0.08f : (cat == "Pads" || cat == "Strings" || cat == "Brass") ? 0.14f : 0.10f;
        p[P_voiceDispersion] = std::max(p[P_voiceDispersion], minDisp + 0.06f * v1);
        p[P_drift] = std::max(p[P_drift], minDrift + 0.04f * v2);
    }

    // Pressure-required leads need fast silence when pressure is released.
    if (isPressureRequired)
    {
        addExtIfFree(p, fx::ExtModel::studioEq, 0.45f, 0.52f, 0.54f, 0.54f, 0.50f);
        applyTransparentPreamp(0.45f);
        return;
    }

    const bool hasHwChorus = p[P_chorusOn] >= 0.5f;
    const float dampBias = isDark ? -0.10f : (isBright ? +0.10f : 0.0f);
    const float sizeBias = isVast ? +0.16f : (isIntimate ? -0.14f : 0.0f);
    const float wetBias = isVast ? +0.06f : (isIntimate ? -0.05f : 0.0f);

    if (cat == "Brass")
    {
        if (!isAcoustic && !hasHwChorus)
            addExtIfFree(p, fx::ExtModel::dimChorus, 0.10f + 0.03f * v1,
                         0.22f + 0.08f * v2, 0.24f + 0.06f * v3, 0.30f, 0.28f);
        const float hallMix = isIntimate ? 0.12f : (hasHwChorus ? 0.08f : (0.18f + 0.04f * v2 + wetBias));
        addExtIfFree(p, fx::ExtModel::hall, hallMix,
                     0.42f + 0.10f * v1 + sizeBias, 0.54f + sizeBias,
                     0.52f + dampBias, 0.18f + 0.06f * v3);
        if (isAcoustic)
            applyTransparentPreamp(0.66f);
        else
            addExtIfFree(p, fx::ExtModel::busComp, 0.40f, 0.28f, 0.55f, 0.30f, 0.18f);
    }
    else if (cat == "Strings")
    {
        if (!isAcoustic && !hasHwChorus)
            addExtIfFree(p, fx::ExtModel::dimChorus, 0.14f + 0.05f * v1,
                         0.20f + 0.08f * v2, 0.30f + 0.08f * v3, 0.38f, 0.36f);
        const float hallMix = isIntimate ? 0.12f : (0.20f + 0.06f * v2 + wetBias);
        addExtIfFree(p, fx::ExtModel::hall, hallMix,
                     0.44f + 0.12f * v1 + sizeBias, 0.58f + sizeBias,
                     0.54f + dampBias, 0.20f + 0.06f * v3);
        if (isAcoustic)
            applyTransparentPreamp(0.68f);
    }
    else if (cat == "Pads")
    {
        const bool isVocal = containsCI(name, "choir") || containsCI(name, "voice") || containsCI(name, "vox");
        if (!hasHwChorus && (!isVocal || containsCI(name, "pad")))
            addExtIfFree(p, fx::ExtModel::dimChorus, 0.12f + 0.04f * v1,
                         0.18f + 0.08f * v2, 0.26f + 0.08f * v3, 0.34f, 0.34f);
        if (!isVocal && (isBright || containsCI(name, "shimmer") || containsCI(name, "angel") || containsCI(name, "cosmic")))
        {
            addExtIfFree(p, fx::ExtModel::shimmer, 0.20f + 0.06f * v2 + wetBias,
                         0.56f + 0.12f * v1, 0.30f + 0.10f * v3, 0.58f + dampBias, 0.28f);
        }
        else
        {
            addExtIfFree(p, fx::ExtModel::hall, 0.22f + 0.06f * v2 + wetBias,
                         0.54f + 0.14f * v1 + sizeBias, 0.66f + sizeBias,
                         0.54f + dampBias, 0.24f + 0.08f * v3);
        }
        if (isVocal)
            applyTransparentPreamp(0.58f);
        else
            addExtIfFree(p, fx::ExtModel::studioEq, 0.65f, 0.52f, 0.50f, 0.52f, 0.30f);
    }
    else if (cat == "Polysynth")
    {
        if (!hasHwChorus)
            addExtIfFree(p, fx::ExtModel::dimChorus, 0.12f + 0.04f * v1,
                         0.24f + 0.10f * v2, 0.26f + 0.08f * v3, 0.32f, 0.30f);
        if (containsCI(name, "echo") || containsCI(name, "space") || containsCI(name, "wave") || containsCI(name, "dream"))
            addExtIfFree(p, fx::ExtModel::pingPong, 0.12f + 0.04f * v2, 0.44f, 0.32f, 0.56f + dampBias, 0.50f, true);
        addExtIfFree(p, fx::ExtModel::hall, 0.16f + 0.05f * v3 + wetBias,
                     0.40f + 0.12f * v1 + sizeBias, 0.52f + sizeBias, 0.56f + dampBias, 0.18f);
        addExtIfFree(p, fx::ExtModel::studioEq, 0.65f, 0.52f, 0.50f, 0.52f, 0.30f);
    }
    else if (cat == "Keys")
    {
        // Clean studio room with early reflections — NO harsh treble-boost EQ, NO fake chorus!
        const float roomMix = isIntimate ? 0.10f : (0.14f + 0.04f * v2 + wetBias);
        addExtIfFree(p, fx::ExtModel::hall, roomMix,
                     0.30f + 0.10f * v1 + sizeBias, 0.42f + sizeBias, 0.54f + dampBias, 0.12f);
        applyTransparentPreamp(0.68f);
    }
    else if (cat == "Organ")
    {
        const bool isRotary = containsCI(name, "jazz") || containsCI(name, "rock") || containsCI(name, "drawbar")
                           || containsCI(name, "rotary") || containsCI(name, "theatre") || containsCI(name, "gospel");
        if (isRotary && !hasHwChorus)
            addExtIfFree(p, fx::ExtModel::dimChorus, 0.14f + 0.04f * v1, 0.34f + 0.12f * v2, 0.30f, 0.42f, 0.36f);
        const float organMix = isVast ? 0.28f : 0.18f + 0.05f * v2;
        addExtIfFree(p, fx::ExtModel::hall, organMix,
                     (isVast ? 0.72f : 0.46f) + 0.08f * v1, isVast ? 0.82f : 0.58f,
                     0.54f + dampBias, isVast ? 0.26f : 0.18f);
    }
    else if (cat == "Winds")
    {
        // Natural recital/concert hall + transparent linear preamp (zero chorus, zero EQ hiss).
        addExtIfFree(p, fx::ExtModel::hall, 0.15f + 0.04f * v1 + wetBias,
                     0.38f + 0.08f * v2 + sizeBias, 0.48f + sizeBias, 0.54f + dampBias, 0.15f);
        applyTransparentPreamp(0.70f);
    }
    else if (cat == "Plucked")
    {
        // Pure natural wooden room or concert hall — NEVER ping-pong delay on acoustic Harp/Koto/Guitar/Kalimba!
        const bool isDryPluck = containsCI(name, "banjo") || containsCI(name, "mandolin")
                             || containsCI(name, "koto") || containsCI(name, "kalimba")
                             || containsCI(name, "funk") || containsCI(name, "clav");
        const float pluckMix = isDryPluck ? 0.11f : (0.16f + 0.05f * v2 + wetBias);
        addExtIfFree(p, fx::ExtModel::hall, pluckMix,
                     (isDryPluck ? 0.26f : 0.40f) + 0.08f * v1 + sizeBias,
                     (isDryPluck ? 0.38f : 0.52f) + sizeBias, 0.56f + dampBias, 0.14f);
        applyTransparentPreamp(0.64f);
    }
    else if (cat == "Bass")
    {
        if (isAcoustic)
        {
            addExtIfFree(p, fx::ExtModel::hall, 0.08f, 0.22f, 0.34f, 0.46f, 0.08f);
            applyTransparentPreamp(0.60f);
        }
        else
        {
            addExtIfFree(p, fx::ExtModel::studioEq, 0.50f, 0.56f + 0.03f * v1, 0.52f, 0.50f, 0.46f);
            addExtIfFree(p, fx::ExtModel::busComp, 0.46f, 0.32f, 0.42f, 0.34f, 0.24f);
        }
    }
    else if (cat == "Leads")
    {
        if (!isAcoustic)
            addExtIfFree(p, fx::ExtModel::pingPong, 0.14f + 0.05f * v1, 0.44f, 0.36f, 0.56f + dampBias, 0.60f, true);
        addExtIfFree(p, fx::ExtModel::hall, 0.18f + 0.05f * v2 + wetBias,
                     0.42f + 0.12f * v3 + sizeBias, 0.54f + sizeBias, 0.56f + dampBias, 0.18f);
        addExtIfFree(p, fx::ExtModel::busComp, 0.36f, 0.26f, 0.45f, 0.28f, isAcoustic ? 0.0f : 0.20f);
    }
    else if (cat == "Bells")
    {
        if (isAcoustic)
        {
            // Acoustic mallets/bells get natural studio room or cathedral hall — NEVER shimmer or ping-pong!
            const float bMix = isVast ? 0.24f : (isIntimate ? 0.10f : 0.16f);
            const float bDec = isVast ? 0.66f : (isIntimate ? 0.26f : 0.44f);
            const float bSize = isVast ? 0.76f : (isIntimate ? 0.36f : 0.54f);
            addExtIfFree(p, fx::ExtModel::hall, bMix, bDec, bSize, 0.56f + dampBias, isVast ? 0.20f : 0.10f);
            applyTransparentPreamp(0.72f);
        }
        else
        {
            addExtIfFree(p, fx::ExtModel::shimmer, 0.20f + 0.06f * v1 + wetBias,
                         0.52f + 0.12f * v2, 0.26f + 0.10f * v3, 0.64f + dampBias, 0.22f);
            addExtIfFree(p, fx::ExtModel::pingPong, 0.12f + 0.04f * v2,
                         0.56f, 0.36f, 0.64f, 0.64f, true);
        }
    }
    else if (cat == "Sequences")
    {
        addExtIfFree(p, fx::ExtModel::pingPong, 0.16f + 0.05f * v1,
                     0.33f, 0.40f, 0.58f + dampBias, 0.64f, true);
        addExtIfFree(p, fx::ExtModel::hall, 0.14f + 0.05f * v2,
                     0.34f, 0.46f, 0.56f, 0.14f);
        addExtIfFree(p, fx::ExtModel::busComp, 0.40f, 0.32f, 0.38f, 0.32f, 0.22f);
    }
    else // FX fallback
    {
        addExtIfFree(p, fx::ExtModel::hall, 0.22f + 0.08f * v1 + wetBias,
                     0.50f + 0.14f * v2 + sizeBias, 0.62f + sizeBias, 0.58f + dampBias, 0.24f);
    }

    applyQuietGlue();
}

} // namespace realism_enhancer
