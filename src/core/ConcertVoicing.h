#pragma once

#include "FactoryPresets.h"
#include "InstrumentBody.h"

#include <algorithm>
#include <string_view>

// Final articulation of the factory cards. Only called while building the
// immutable banks. No metadata, analysis or extra DSP in the render loop.
namespace cs80::concert
{
struct Rank
{
    ParamValues& p;
    int ch;

    float& operator[](int key) const { return p[chParam(ch, key)]; }
    void set(int key, float value) const
    {
        const auto& d = paramDef(key);
        p[key] = std::clamp(value, d.min, d.max);
    }
    void scale(int key, float factor) const { set(chParam(ch, key), (*this)[key] * factor); }
    int model() const { return p[bodyParam(ch, 1)] > 0 ? int(p[bodyParam(ch, 0)]) : body::off; }

    // The modal body is mixed independently of the filtered oscillators.
    // Follow both signal paths, leaving a pure bypass sine alone.
    void colour(float brightness, float cutoff) const
    {
        const int tone = bodyParam(ch, 2);
        if (model()) set(tone, p[tone] + brightness);
        if ((*this)[CP_lpfOn] && (model() || (*this)[CP_saw] || (*this)[CP_pulse] || (*this)[CP_noise]))
            scale(CP_lpfCutoff, cutoff);
    }
    void loss(float factor) const
    {
        const int decay = bodyParam(ch, 3);
        if (model()) set(decay, p[decay] * factor);
    }
};

inline void voice(FactoryPreset& preset)
{
    auto& p = preset.values;
    const std::string_view family = preset.category, name = preset.name;
    if (family == "Init") return;
    const auto has = [name](std::string_view word) { return name.find(word) != name.npos; };
    const Rank low { p, 0 }, high { p, 1 };

    // Let the second card reach its filter crest after the fundamental has
    // spoken. Keep stabs percussive and don't soften the bite of sforzandi.
    if (family == "Brass" && !low.model() && !high.model())
    {
        const bool stab = has("Stab") || has("Bite");
        low.scale(CP_fA, stab ? 0.72f : 0.84f);
        high.scale(CP_fA, stab ? 0.88f : 1.28f);
        high.scale(CP_fD, stab ? 0.78f : 1.12f);
        high.scale(CP_afterBrill, 1.14f);
        low.colour(0, 0.92f);
        high.colour(0, has("Noir") ? 0.90f : 1.09f);
    }

    if (family == "Hardware Studies")
    {
        // Row II programs exchange the two cards. Keep the named instrument
        // close to centre and trim the support on a hard strike.
        const Rank main = has("Tone II:") ? high : low;
        const Rank support = main.ch ? low : high;
        main.scale(CP_pan, 0.62f);
        support.scale(CP_initLevel, 0.86f);
        support.scale(CP_vR, has("String") ? 1.12f : 0.82f);
        support.colour(-0.06f, 0.83f);
        main.scale(CP_afterBrill, 1.12f);
    }

    if (family == "Strings")
    {
        const bool shortBow = has("Spiccato") || has("Marcato") || has("Pizzicato");
        const bool dark = has("Cello") || has("Dark") || has("Velvet");
        if (has("Solo") || shortBow)
        {
            // Second rank is a brief bow catch or finger release.
            high.scale(CP_vD, shortBow ? 0.75f : 0.84f);
            high.loss(0.88f);
            high.colour(0.05f, 1.11f);
            low.scale(CP_vR, shortBow ? 0.78f : 0.94f);
        }
        else
        {
            high.scale(CP_vA, has("Swell") ? 1.23f : 1.09f);
            high.scale(CP_fA, 1.13f);
            high.scale(CP_vR, 0.86f);
            high.colour(dark ? -0.08f : 0.035f, dark ? 0.78f : 1.06f);
        }
        low.colour(dark ? -0.045f : -0.02f, 0.94f);
        low.scale(CP_afterBrill, 1.16f);
    }

    if (family == "Winds")
    {
        const bool breath = has("Breathy") || has("Shakuhachi");
        const bool pipe = low.model() == body::flute;
        const bool round = has("Bass") || has("English") || has("Ocarina");
        low.colour(round ? -0.055f : pipe ? -0.025f : 0.04f, round ? 0.89f : 1.04f);
        low.scale(CP_vA, breath ? 1.18f : pipe ? 0.94f : 0.83f);
        high.scale(CP_noise, breath ? 1.28f : 0.86f);
        high.scale(CP_vD, breath ? 1.25f : 0.8f);
        high.scale(CP_vR, 0.72f);
        low.scale(CP_afterBrill, round ? 1.12f : 1.24f);
    }

    if (family == "Brass" && (low.model() || high.model()))
    {
        const bool mute = has("Muted");
        const bool covered = has("Covered") || has("Distant") || has("Velvet") || has("Low") || has("Tuba");
        const bool punch = has("Fanfare") || has("Stab") || has("Sforzando") || has("Cuivre");
        low.colour(covered ? -0.065f : 0.02f, covered ? 0.83f : 0.96f);
        high.colour(mute ? 0.085f : covered ? -0.09f : 0.05f, covered ? 0.72f : 1.12f);
        if (mute) high.scale(CP_hpfCutoff, 1.5f);
        low.scale(CP_vA, punch ? 0.72f : covered ? 1.16f : 0.96f);
        high.scale(CP_vR, punch || mute ? 0.73f : 0.92f);
        high.scale(CP_afterBrill, punch ? 1.18f : 1.08f);
    }

    if (family == "Keys" && low.model() == body::piano)
    {
        // Separate the short hammer spectrum from the speaking string.
        const bool felt = has("Soft");
        low.colour(felt ? -0.07f : -0.035f, 0.94f);
        low.loss(has("Honky") ? 0.87f : 1.12f);
        high.loss(felt ? 0.72f : 0.86f);
        high.scale(CP_vD, 0.84f);
        high.colour(felt ? -0.10f : 0.04f, felt ? 0.8f : 1.1f);
        high.scale(CP_vR, 0.79f);
    }

    if (family == "Keys" && (low.model() == body::tine || low.model() == body::reed))
    {
        const bool reed = low.model() == body::reed;
        low.colour(reed ? 0.045f : name == "Electric Piano II" ? 0.0f : -0.055f, 0.94f);
        low.loss(reed ? 0.94f : 1.09f);
        high.colour(reed ? -0.035f : 0.065f, 1.06f);
        high.loss(reed ? 1.14f : 0.80f);
        high.scale(CP_vD, reed ? 1.11f : 0.8f);
        // Preserve the 4-foot tine strike above the softer fundamental.
        if (name == "Electric Piano II") p[P_mix] = 0.26f;
        high.scale(CP_vR, 0.86f);
    }

    if (family == "Plucked" || (family == "Keys" && low.model() >= body::clav && low.model() <= body::steel))
    {
        const bool muted = has("Muted") || has("Lute") || has("Funky") || has("Banjo");
        const bool open = name == "Harp" || has("Dulcimer") || has("Drone") || name == "Zither";
        const bool soft = low.model() == body::nylon || has("Kalimba");
        low.loss(muted ? 0.75f : open ? 1.16f : soft ? 1.08f : 0.97f);
        low.colour(soft || muted ? -0.055f : 0.025f, muted ? 0.72f : 0.98f);
        high.colour(soft ? -0.02f : 0.055f, 1.08f);
        high.loss(name == "Koto" ? 1.08f : 0.81f);
        high.scale(CP_vD, muted ? 0.68f : 0.86f);
        high.scale(CP_vR, open ? 1.11f : 0.76f);
    }

    if ((family == "Bells" || family == "Keys") && low.model() >= body::vibes)
    {
        const bool wood = low.model() == body::marimba;
        const bool hard = int(p[P_body1Variant]) == body::xylophone || has("Glock") || has("Toy");
        const bool shell = int(p[P_body1Variant]) == body::steelpan;
        low.colour(hard ? 0.06f : wood ? -0.07f : -0.04f, wood ? 0.92f : 1.07f);
        low.loss(hard ? 0.87f : wood ? 0.93f : 1.12f);
        high.loss(shell ? 1.12f : hard ? 0.82f : 0.9f);
        high.scale(CP_vD, hard ? 0.71f : 0.86f);
        high.scale(CP_vR, wood ? 0.68f : 0.87f);
    }

    if (family == "Bells" && low.model() < body::vibes)
    {
        const bool large = has("Gong") || has("Tubular") || has("Choir") || has("Pad");
        const bool shortRing = has("Clock") || has("Agogo");
        const bool mellow = large || has("Dark") || has("Temple");
        low.colour(mellow ? -0.06f : 0.025f, mellow ? 0.85f : 1.03f);
        low.loss(large ? 1.17f : shortRing ? 0.84f : 1.06f);
        high.loss(shortRing ? 0.72f : 0.88f);
        high.scale(CP_vD, shortRing ? 0.70f : 0.89f);
        high.scale(CP_vR, large ? 1.08f : 0.86f);
    }

    if (family == "Organ")
    {
        // Different pipe lengths speak at different rates. Combo and
        // percussion registrations should still respond like contacts.
        const bool pipes = has("Pipe") || has("Church") || has("Chapel");
        const bool contact = has("Percussive") || has("Combo");
        low.scale(CP_vA, pipes ? 1.22f : contact ? 0.76f : 1.09f);
        high.scale(CP_vA, pipes ? 0.82f : contact ? 0.88f : 0.92f);
        high.scale(CP_vD, contact ? 0.77f : 1.0f);
        high.scale(CP_vR, pipes ? 1.15f : 0.85f);
        high.colour(has("Flute") || has("Mellow") ? -0.035f : 0.055f, contact ? 1.18f : 1.05f);
    }

    if (family == "Pads" && low.model() == body::organ)
    {
        // Rounded oo section first. Open the ah rank later, with more
        // response to pressure, rather than detuning the vowel formants.
        const bool open = int(p[P_body2Variant]) == body::choirAh;
        low.colour(-0.055f, 0.91f);
        high.colour(open ? 0.055f : -0.04f, open ? 1.08f : 0.85f);
        high.scale(CP_vA, open ? 1.24f : 1.14f);
        high.scale(CP_afterBrill, open ? 1.32f : 1.18f);
        high.scale(CP_vR, 0.88f);
    }

    if (family == "Bass")
    {
        const bool picked = has("Pick") || has("Pluck") || has("Funk");
        const bool longNote = has("Pedal") || has("Fretless") || has("Upright");
        const bool round = has("Round") || has("Sub") || has("Dark");
        if (!has("Wide")) low.scale(CP_pan, 0.5f);
        low.scale(CP_vR, longNote ? 1.09f : 0.78f);
        low.colour(round ? -0.06f : -0.025f, round ? 0.78f : 0.95f);
        high.scale(CP_vD, picked ? 0.76f : 0.94f);
        high.scale(CP_fD, picked ? 0.68f : 0.86f);
        high.scale(CP_vR, longNote ? 0.92f : 0.7f);
        high.colour(picked ? 0.06f : 0.025f, picked ? 1.13f : 0.94f);
    }

    if (family == "Leads")
    {
        const bool pressure = name == "Pressure Lead" || name == "Electric Leads 136";
        const bool lyrical = has("Glide") || has("Ribbon") || has("Soft") || has("Sine");
        // No fixed-level floor on the two pressure-only voices.
        low.scale(CP_vA, lyrical ? 1.24f : 0.86f);
        low.scale(CP_vR, pressure ? 0.8f : lyrical ? 1.08f : 0.85f);
        high.scale(CP_vR, pressure ? 0.74f : 0.81f);
        low.scale(CP_afterBrill, pressure ? 1.28f : 1.09f);
        high.scale(CP_fD, lyrical ? 1.18f : 0.78f);
        high.colour(lyrical ? -0.04f : 0.04f, lyrical ? 0.86f : 1.12f);
    }

    if (family == "Pads" && low.model() != body::organ)
    {
        const bool longRise = has("Slow") || has("Cathedral") || has("Haze") || has("Evolving");
        const bool cool = has("Glass") || has("Crystal") || has("Arctic") || has("Frozen");
        // A quieter tail on the faster part keeps overlapping chord changes
        // intelligible. Preserve the two clean sine ranks and pitch routes.
        low.scale(CP_vA, longRise ? 1.12f : 0.90f);
        low.scale(CP_vR, 0.86f);
        high.scale(CP_vA, longRise ? 1.22f : 1.09f);
        high.scale(CP_fA, cool ? 0.81f : 1.13f);
        high.colour(0, cool ? 1.16f : has("Noir") || has("Velvet") ? 0.76f : 0.94f);
        high.scale(CP_afterBrill, 1.14f);
    }

    if (family == "Polysynth")
    {
        const bool shortNote = has("Stab") || has("Pluck");
        const bool sweep = has("Swell") || has("Sweep");
        low.scale(CP_vA, shortNote ? 0.74f : sweep ? 1.14f : 0.9f);
        high.scale(CP_vA, sweep ? 1.21f : 0.9f);
        high.scale(CP_fD, shortNote ? 0.73f : 1.16f);
        high.scale(CP_vR, shortNote ? 0.74f : 0.85f);
        high.colour(0, has("Bright") ? 1.18f : has("Dark") ? 0.78f : 1.08f);
    }
    if (family == "Sequences")
    {
        // Preserve the resonant bell rank, but leave air before each
        // sequenced front. Never change tempo or the order of notes.
        const float step = 1.0f / std::max(0.25f, p[P_arpRate]);
        for (Rank rank : {low, high})
        {
            if (!rank.ch && rank.model() == body::bell) continue;
            rank.scale(CP_vA, rank.ch ? 0.78f : 0.89f);
            rank.scale(CP_fD, rank.ch ? 0.8f : 0.94f);
            rank.set(chParam(rank.ch, CP_vR), std::min(rank[CP_vR] * 0.92f, step * (rank.ch ? 0.16f : 0.23f)));
        }
    }

    if (family == "FX")
    {
        const bool weather = has("Wind") || has("Surf") || has("Rain") || has("Breath");
        const bool shortNote = has("Clock") || has("Laser") || has("Blips") || has("Glitch");
        low.scale(CP_vR, shortNote ? 0.72f : 1.06f);
        high.scale(CP_vR, name == "Thunder" ? 0.51f : 0.84f);
        if (name == "Thunder")
        {
            // A short, bright crack leads the slower, darker roll.
            low[CP_vA] = 0.155f;
            low[CP_lpfCutoff] = 218.0f;
            low[CP_vLevel] = 0.46f;
            high.scale(CP_vA, 0.84f);
            high[CP_vLevel] = 0.126f;
            high[CP_vD] = 0.118f;
        }
        else
        {
            low.scale(CP_vA, weather ? 0.85f : 0.94f);
            // Foam arrives after the swell but drains before the low wash.
            high.scale(CP_vA, name == "Surf" ? 1.08f : weather ? 1.31f : 0.84f);
            if (name == "Surf") high[CP_vD] = 2.65f;
            else high.scale(CP_vD, shortNote ? 0.8f : 1.1f);
        }
        high.colour(0.065f, has("Space") ? 0.76f : 1.11f);
    }
    // A dry take still benefits from the calibrated transparent preamp.
    if (name == "Dry Ensemble") p[P_fx1Mix] = 0.0f;
}
} // namespace cs80::concert
