#pragma once

#include "ConcertVoicing.h"

#include <initializer_list>

namespace cs80::concert
{
// These are edits to the two already voiced cards. Work from the published
// role and musical name so moving a program doesn't change its sound.
namespace scoring
{
struct Cue
{
    ParamValues& p;
    std::string_view name;
    Rank a { p, 0 }, b { p, 1 };

    bool has(std::initializer_list<std::string_view> words) const
    {
        for (auto word : words)
            if (name.find(word) != name.npos) return true;
        return false;
    }

    // Discrete panel positions, in footage.
    static constexpr float eightFoot = 1, fourFoot = 3, twoFoot = 5;

    static void layer(Rank r, body::Model model, float amount, float tone, float size)
    {
        r.p[bodyParam(r.ch, 0)] = static_cast<float>(model);
        r.p[bodyParam(r.ch, 1)] = amount;
        r.p[bodyParam(r.ch, 2)] = tone;
        r.p[bodySizeParam(r.ch)] = size;
        r.p[bodyVariantParam(r.ch)] = body::standard;
        r.p[bodyMaterialParam(r.ch)] = body::defaultMaterial;
    }

    static void envelope(Rank r, float attack, float decay, float sustain, float release)
    {
        r[CP_vA] = attack;
        r[CP_vD] = decay;
        r[CP_vS] = sustain;
        r[CP_vR] = release;
    }

    void brass() const
    {
        const bool distant = has({"Mist", "Distant", "Elegy", "Velvet", "Sunset", "Frost"});
        if (p[P_voiceMode] >= 2) // Trailer unison. Leave room for the sub octave after the blare.
        {
            const bool horn = has({"Horn"});
            const bool hard = has({"Iron", "Shattered", "War", "Crusher"});
            a.colour(hard ? 0.13f : 0.045f, 0.86f);
            a.scale(CP_vA, hard ? 0.48f : 0.73f);
            b.scale(CP_fA, horn ? 1.44f : 0.78f);
            b.scale(CP_fD, hard ? 0.52f : 0.81f);
            b[CP_vS] = horn ? 0.75f : 0.52f;
            b.scale(CP_vR, 0.56f);
            if (has({"Rift", "Seismic"}))
            {
                b[CP_vA] = 0.037f;
                b[CP_noise] = 0.21f;
                b[CP_vD] = 0.78f;
            }
            if (horn) layer(b, body::brass, 0.39f, hard ? 0.74f : 0.56f, 1.74f);
        }
        else if (!a.model())
        {
            const bool call = has({"Fanfare", "Overture", "Flare", "Valkyrie", "Overdrive"});
            const bool bloom = has({"Swell", "Halo", "Pad", "Cathedral"});
            a.scale(CP_vA, call ? 0.31f : 0.88f);
            a.scale(CP_fA, call ? 0.34f : 0.82f);
            b.scale(CP_vA, call ? 0.44f : bloom ? 1.67f : 1.12f);
            b.scale(CP_fA, call ? 0.38f : bloom ? 1.68f : 1.26f);
            b.scale(CP_vR, call ? 0.31f : bloom ? 1.14f : 0.76f);
            b.scale(CP_lpfCutoff, distant ? 0.73f : call ? 1.3f : 1.08f);
            if (has({"Olympus", "Citadel"}))
            {
                b[CP_feet] = fourFoot;
                p[P_mix] = 0.32f;
            }
            if (has({"Horn", "Trumpet", "Fanfare"}))
            {
                const bool trumpet = has({"Trumpet", "Fanfare"});
                layer(a, body::brass, 0.58f, trumpet ? 0.71f : 0.42f, trumpet ? 0.91f : 1.54f);
                p[P_detune] *= 0.56f;
            }
        }
        else if (has({"Foghorn", "Ghost Ship"}))
        {
            const bool ghost = has({"Ghost"});
            envelope(b, ghost ? 0.68f : 0.17f, 1.15f, 0.85f, ghost ? 0.98f : 0.32f);
            b.colour(ghost ? -0.13f : 0.12f, ghost ? 0.77f : 1.14f);
            p[P_detune] = ghost ? 7.3f : 1.4f;
            p[P_mix] = ghost ? 0.43f : 0.33f;
        }
        else if (p[P_body1Size] < 1.3f)
        {
            // Stopped bells speak through a narrower, higher band. Let the
            // flugelhorn round out instead of doubling the muted trumpet.
            const bool flugel = has({"Flugel"});
            const bool horn = has({"Horn"});
            if (horn) p[P_body1Size] = has({"Muted"}) ? 1.17f : 1.38f;
            a.colour(flugel ? -0.12f : horn ? -0.16f : 0.055f, flugel ? 0.76f : 0.95f);
            a.scale(CP_vA, flugel ? 2.1f : horn ? 1.7f : 0.83f);
            b[CP_hpfCutoff] = flugel ? 390.0f : horn ? 780.0f : 1210.0f;
            b.scale(CP_vD, flugel ? 1.45f : 0.71f);
            b[CP_vS] = flugel ? 0.13f : 0.4f;
            p[P_initBend] = has({"Noir"}) ? 0.16f : 0.05f;
            if (has({"Fractured", "Rust"}))
            {
                b[CP_vA] = 0.006f;
                b[CP_vD] = 0.16f;
                b[CP_vS] = 0.18f;
                b[CP_afterBrill] = 0.68f;
                p[P_body2Mix] = 0.72f;
            }
        }
        else
        {
            const bool open = has({"Heroic", "Noble", "Royal", "Stormfront"});
            a.colour(distant ? -0.105f : open ? 0.07f : -0.02f, distant ? 0.74f : 0.94f);
            a.scale(CP_vA, open ? 0.63f : distant ? 1.42f : 0.86f);
            b.scale(CP_vA, distant ? 1.82f : open ? 0.78f : 1.27f);
            b.scale(CP_vR, open ? 0.66f : 0.83f);
            b.colour(distant ? -0.07f : 0.09f, distant ? 0.83f : 1.08f);
            b[CP_afterBrill] = open ? 0.69f : 0.57f;
            if (has({"Trombone"})) p[P_initBend] = 0.12f;
        }
    }

    void strings() const
    {
        if (a.model() == body::organ)
        {
            // Separate breaths without losing the defining vowel.
            const bool dark = static_cast<int>(p[P_body1Variant]) == body::choirOo;
            const bool high = has({"Soprano", "Boys", "Angel"});
            a.colour(dark ? -0.09f : -0.04f, dark ? 0.82f : 0.94f);
            a.scale(CP_vA, high ? 0.73f : 0.86f);
            b.scale(CP_vA, dark ? 1.32f : 1.17f);
            b.scale(CP_vR, dark ? 0.76f : 0.87f);
            b[CP_afterLevel] = high ? 0.36f : 0.44f;
            if (has({"Gregorian", "Ancient"})) p[P_detune] *= 0.48f;
            if (has({"Whisper"}))
            {
                p[P_body2Mix] = 0.81f;
                b[CP_saw] = 0;
                b[CP_noise] = 0.73f;
                b[CP_hpfCutoff] = 540.0f;
            }
        }
        else if (b.model() == body::organ)
        {
            const bool close = has({"Chamber", "Silk", "Elegy"});
            if (close) p[P_body2Variant] = body::choirOo;
            if (has({"Violins"})) p[P_body1Size] = 0.98f;
            a.scale(CP_vA, has({"Bowed"}) ? 0.42f : 0.75f);
            a.colour(close ? -0.085f : 0.025f, 0.94f);
            b.scale(CP_vA, 1.25f);
            b[CP_afterLevel] = 0.49f;
            p[P_mix] = has({"Chamber Choir"}) ? 0.55f : 0.39f;
        }
        else if (!a.model())
        {
            a.scale(CP_lpfCutoff, 0.82f);
            b.scale(CP_pwmDepth, 1.24f);
            b.scale(CP_vA, 1.31f);
        }
        else
        {
            const bool edge = has({"Ponticello", "Razor", "Fractured", "Thriller", "Tension"});
            const bool tender = has({"Adagio", "Velvet", "Legato", "Window", "Mist", "Shadow"});
            a.scale(CP_vA, edge ? 0.47f : tender ? 0.83f : 0.69f);
            a.colour(edge ? 0.07f : tender ? -0.14f : -0.055f, edge ? 1.18f : 0.89f);
            b.scale(CP_vA, edge ? 0.73f : has({"Swell", "Sweeping"}) ? 1.48f : 1.12f);
            b.scale(CP_vR, edge ? 0.51f : 0.76f);
            b.colour(tender ? -0.12f : 0.045f, tender ? 0.81f : 1.04f);
            b[CP_afterBrill] = edge ? 0.54f : 0.46f;
            if (has({"Razor", "Ponticello"}))
            {
                // A fast scrape above the quieter continuous bow.
                b[CP_hpfCutoff] = 610.0f;
                b[CP_vA] = 0.021f;
                b[CP_vD] = 0.47f;
                b[CP_vS] = 0.62f;
            }
            if (has({"Viola"}))
            {
                a[CP_feet] = b[CP_feet] = eightFoot;
                p[P_body1Size] = 1.33f;
                p[P_body2Size] = 1.19f;
            }
            if (has({"Harmonic"}))
            {
                b[CP_feet] = fourFoot;
                b.colour(-0.31f, 0.74f);
                p[P_detune] = 1.4f;
            }
            if (has({"Tremolo", "Fractured"}))
            {
                p[P_subOriginalSpeed] = has({"Tremolo"}) ? 8.7f : 6.2f;
                p[P_subVca] = has({"Tremolo"}) ? 0.42f : 0.23f;
                p[P_subAtVco] = 0.018f;
            }
        }
    }

    void solo() const
    {
        if (a.model() == body::flute)
        {
            const bool whistle = has({"Whistle"});
            const bool airy = has({"Breath", "Mist"});
            a.colour(whistle ? 0.15f : airy ? -0.05f : -0.12f, whistle ? 1.14f : 0.92f);
            a[CP_vA] = whistle ? 0.011f : airy ? 0.043f : 0.015f;
            envelope(b, 0.005f, airy ? 0.155f : 0.064f, airy ? 0.30f : 0.12f, 0.042f);
            b[CP_hpfCutoff] = whistle ? 2200.0f : 1130.0f;
            b[CP_noise] = airy ? 0.94f : 0.59f;
            p[P_subAtVco] = whistle ? 0.046f : 0.078f;
        }
        else if (a.model() == body::bowed)
        {
            const bool cello = has({"Cello"});
            a.colour(cello ? -0.065f : -0.105f, cello ? 0.87f : 0.91f);
            a[CP_vA] = cello ? 0.051f : 0.029f;
            b[CP_hpfCutoff] = cello ? 640.0f : 1050.0f;
            b[CP_vD] = cello ? 0.17f : 0.084f;
            p[P_mix] = cello ? 0.19f : 0.14f;
            p[P_subOriginalSpeed] = cello ? 4.85f : 5.9f;
        }
        else if (a.model() == body::organ)
        {
            envelope(b, 0.29f, 1.2f, 0.82f, 0.29f);
            b[CP_afterLevel] = 0.53f;
            p[P_detune] = 0.72f;
        }
        else if (has({"Saxophone"}))
        {
            // Combine the full harmonic series of a conical bore with
            // a separate bell response. Pressure brings out the latter.
            layer(a, body::bassoon, 1, 0.46f, 0.78f);
            layer(b, body::brass, 0.98f, 0.45f, 1.09f);
            envelope(a, 0.029f, 0.62f, 0.91f, 0.13f);
            envelope(b, 0.047f, 0.45f, 0.79f, 0.084f);
            b[CP_hpfCutoff] = 410.0f;
            b[CP_afterBrill] = 0.53f;
            b[CP_afterLevel] = 0.57f;
            p[P_mix] = 0.36f;
            p[P_detune] = 0.67f;
            p[P_initBend] = 0.22f;
        }
        else if (a.model())
        {
            const bool duduk = has({"Duduk"});
            const bool whisper = has({"Whisper"});
            const bool clarinet = a.model() == body::clarinet;
            if (duduk) layer(b, body::bassoon, 1, 0.35f, 1.24f);
            if (whisper)
            {
                layer(a, body::clarinet, 1, 0.38f, 1.09f);
                layer(b, body::off, 0, 0.5f, 1);
                b[CP_saw] = 0;
                b[CP_noise] = 0.87f;
                b[CP_hpfCutoff] = 860.0f;
            }
            a.colour(duduk ? -0.16f : -0.08f, duduk ? 0.71f : 0.88f);
            a[CP_vA] = duduk ? 0.044f : whisper ? 0.032f : clarinet ? 0.021f : 0.014f;
            envelope(b, 0.009f, duduk ? 0.48f : 0.13f, duduk ? 0.72f : 0.20f, 0.052f);
            p[P_detune] = duduk ? 0.9f : 1.3f;
            p[P_mix] = duduk || whisper ? 0.26f : 0.17f;
            p[P_subAtVco] = clarinet ? 0.035f : duduk ? 0.117f : 0.072f;
        }
        else
        {
            const bool fast = p[P_voiceMode] >= 2;
            const bool lyrical = has({"Ribbon", "Noir", "Rain", "Soul", "Goodbye", "Memory"});
            a.scale(CP_fA, fast ? 0.53f : lyrical ? 1.27f : 0.77f);
            a.scale(CP_vR, fast ? 0.42f : 0.69f);
            b.scale(CP_fD, fast ? 0.48f : lyrical ? 1.14f : 0.72f);
            b.scale(CP_vR, fast ? 0.36f : 0.52f);
            b[CP_afterBrill] = fast ? 0.64f : 0.72f;
            b.scale(CP_lpfCutoff, lyrical ? 0.78f : fast ? 1.22f : 1.08f);
            if (lyrical && !fast) p[P_detune] *= 0.69f;
            if (has({"Solo"}) && !fast)
            {
                b[CP_feet] = eightFoot;
                b[CP_vS] = 0.57f;
                p[P_mix] = 0.33f;
                p[P_subAtVco] = 0.094f;
            }
        }
    }

    void keys() const
    {
        const int model = a.model();
        if (model == body::piano)
        {
            const bool felt = has({"Felt", "Soft Hammer", "Whispering"});
            const bool grand = has({"Grand", "Ballroom"});
            a.colour(felt ? -0.091f : grand ? 0.038f : -0.045f, 1);
            a.loss(felt ? 0.84f : grand ? 1.34f : 0.97f);
            a.scale(CP_vA, felt ? 1.38f : grand ? 0.9f : 1.09f);
            a.scale(CP_vD, felt ? 0.71f : grand ? 1.24f : 0.91f);
            a.scale(CP_vR, felt ? 0.66f : grand ? 1.28f : 0.87f);
            b[CP_hpfCutoff] = felt ? 245.0f : grand ? 560.0f : 375.0f;
            b.scale(CP_lpfCutoff, felt ? 0.65f : grand ? 1.16f : 0.89f);
            b.scale(CP_vD, felt ? 0.49f : grand ? 0.83f : 0.66f);
        }
        else if (model == body::organ)
        {
            // Reedy, close unison on the hand organ. A high flute stop
            // breathes over the carousel, long 16' pipes under the nave.
            if (has({"Organette"}))
            {
                layer(b, body::clarinet, 0.71f, 0.52f, 0.89f);
                b[CP_feet] = eightFoot;
                envelope(b, 0.035f, 0.49f, 0.84f, 0.07f);
                a.colour(-0.13f, 0.77f);
            }
            else if (has({"Carousel"}))
            {
                layer(b, body::flute, 0.86f, 0.74f, 0.81f);
                p[P_subOriginalSpeed] = 4.13f;
                p[P_subVca] = 0.15f;
                p[P_mix] = 0.44f;
                b[CP_vR] = 0.31f;
            }
            else
            {
                a[CP_vA] = 0.116f;
                b[CP_vA] = 0.083f;
                a.colour(-0.19f, 0.64f);
                b.colour(-0.14f, 0.69f);
            }
        }
        else if (model == body::celesta || model == body::bell)
        {
            const bool comb = static_cast<int>(p[P_body1Material]) == body::musicBox;
            const bool felt = has({"Celesta"});
            const bool hard = has({"Glockenspiel", "Toy", "Clockwork"});
            const bool bronze = has({"Bronze", "Carillon", "Crypt"});
            a.colour(felt ? -0.19f : bronze ? -0.11f : hard ? 0.13f : 0.045f, 1);
            a.loss(hard ? 0.72f : bronze ? 1.22f : comb ? 0.79f : 1.06f);
            a.scale(CP_vR, felt ? 0.35f : comb ? 0.51f : hard ? 0.39f : 1.08f);
            b.scale(CP_vD, hard ? 0.38f : comb ? 0.52f : 0.73f);
            if (felt)
            {
                // A single felt-struck bar. Keep both ranks at the bar's
                // pitch so the transient does not sound like an octave stop.
                b[CP_feet] = a[CP_feet];
                b[CP_hpfCutoff] = 970.0f;
                b[CP_lpfCutoff] = 8150.0f;
                a[CP_vA] = 0.0032f;
            }
            if (has({"Toy", "Clockwork"})) p[P_detune] = 6.5f;
        }
        else if (model == body::tine)
        {
            const bool thumb = static_cast<int>(p[P_body1Material]) == body::kalimba;
            const bool soft = has({"Moonlit", "Submerged"});
            a.colour(thumb ? -0.14f : soft ? -0.09f : 0.035f, soft ? 0.79f : 1.02f);
            a.loss(thumb ? 0.71f : soft ? 1.17f : 1.04f);
            b.scale(CP_vD, thumb ? 0.43f : soft ? 0.52f : 0.88f);
            if (thumb) a[CP_vR] = 0.94f;
        }
        else
        {
            const bool harp = static_cast<int>(p[P_body1Material]) == body::harp;
            const bool muted = has({"Lute", "Pizzicato", "Oud", "Clavichord"});
            const bool wire = model == body::steel || model == body::harpsichord;
            const bool bright = has({"Celtic", "Starborn", "Koto", "Zither"});
            a.colour(bright ? 0.095f : wire ? 0.055f : -0.115f, 1);
            a.loss(muted ? 0.59f : harp ? 1.15f : wire ? 0.96f : 0.86f);
            a.scale(CP_vA, harp && !bright ? 1.63f : 1.05f);
            a.scale(CP_vR, muted ? 0.67f : harp ? 1.13f : 0.91f);
            b[CP_hpfCutoff] = harp ? 660.0f : muted ? 235.0f : 540.0f;
            b.scale(CP_vD, wire ? 0.88f : muted ? 0.48f : 0.65f);
            if (harp)
            {
                p[P_body1Size] = bright ? 0.92f : 1.18f;
                p[P_body2Mix] = 1;
                p[P_mix] = bright ? 0.21f : 0.12f;
            }
            if (has({"Pizzicato"}))
            {
                layer(b, body::bass, 1, 0.44f, 1.32f);
                envelope(a, 0.004f, 0.66f, 0, 0.12f);
            }
            if (has({"Dulcimer", "Oud"}))
            {
                // Double courses ring together beyond the plectrum.
                p[P_detune] = wire ? 4.1f : 2.7f;
                p[P_mix] = 0.31f;
                p[P_body2Decay] = wire ? 1.16f : 0.78f;
                b[CP_vD] = wire ? 3.5f : 1.8f;
                b[CP_vR] = wire ? 0.86f : 0.27f;
            }
        }
    }

    void pad() const
    {
        if (a.model() == body::organ)
        {
            const bool halo = has({"Halo"});
            a[CP_vA] = halo ? 0.63f : 0.38f;
            b[CP_vA] = halo ? 1.49f : 0.85f;
            b[CP_feet] = halo ? fourFoot : eightFoot;
            b.colour(halo ? 0.07f : -0.14f, halo ? 1.12f : 0.83f);
            p[P_mix] = halo ? 0.29f : 0.52f;
            p[P_body1Size] = halo ? 0.92f : 1.16f;
            return;
        }
        const bool dark = a[CP_feet] == 0;
        const bool glass = has({"Glass", "Crystal", "Prism", "Diamond", "Ice", "Rain", "Dew"});
        const bool slow = has({"Swell", "Mist", "Drift", "Cloud", "Fog", "Bloom"});
        const bool close = has({"Memory", "Warm", "Linen", "Hearth", "Lullaby", "Velvet", "Quiet"});
        a.scale(CP_vA, close ? 0.57f : glass ? 0.73f : 0.87f);
        a.scale(CP_fA, dark ? 1.28f : 0.89f);
        b.scale(CP_vA, slow ? 1.33f : glass ? 0.81f : 1.12f);
        b.scale(CP_fD, glass ? 0.48f : slow ? 1.52f : 0.82f);
        b.scale(CP_vR, dark ? 0.67f : close ? 0.72f : 0.93f);
        b.scale(CP_lpfCutoff, close ? 0.68f : glass ? 1.36f : dark ? 0.82f : 1.12f);
        if (glass)
        {
            // A pitched edge gives way to the sustained analogue pad.
            layer(b, body::vibes, 0.29f, 0.79f, 0.91f);
            p[P_body2Decay] = 1.84f;
        }
        if (close) p[P_detune] *= 0.61f;
    }

    void drone() const
    {
        if (a.model() == body::bell)
        {
            const bool mountain = has({"Mountain"});
            const bool monastery = has({"Monastery"});
            a[CP_vA] = mountain ? 0.34f : monastery ? 0.006f : 0.042f;
            a.colour(mountain ? -0.12f : monastery ? 0.26f : 0.09f, 1);
            a.loss(mountain ? 1.19f : monastery ? 0.86f : 1.12f);
            b[CP_vA] = mountain ? 0.68f : monastery ? 1.77f : 1.07f;
            p[P_body2Size] = mountain ? 1.08f : monastery ? 1.32f : 1.22f;
            p[P_mix] = mountain ? 0.66f : monastery ? 0.32f : 0.49f;
        }
        else if (a.model())
        {
            const bool pipe = a.model() == body::organ;
            a.scale(CP_vA, pipe ? 0.58f : 0.79f);
            b.scale(CP_vA, pipe ? 0.46f : 1.13f);
            b.colour(pipe ? 0.055f : -0.11f, pipe ? 1.06f : 0.78f);
        }
        else
        {
            const bool wind = has({"Wind", "Whisper", "Static", "Tundra"});
            const bool metal = has({"Rusty", "Iron", "Metal", "Reactor", "Boiler", "Engine"});
            const bool hum = has({"Hum", "Velvet", "Calm", "Cryosleep"});
            a.scale(CP_lpfCutoff, hum ? 0.64f : 0.86f);
            b.scale(CP_fA, metal ? 0.51f : wind ? 1.33f : 1.17f);
            b.scale(CP_lpfCutoff, metal ? 1.4f : wind ? 1.62f : hum ? 0.68f : 0.91f);
            b.scale(CP_vR, metal ? 0.59f : 0.83f);
            if (wind || metal) b[CP_noise] = wind ? 0.57f : 0.14f;
            if (wind)
            {
                b[CP_saw] = 0;
                b[CP_sine] = 0.09f;
                b[CP_hpfCutoff] = 390.0f;
            }
            if (hum) p[P_detune] *= 0.4f;
        }
    }

    // Two sine registers sharing a short onset. The upper partial should
    // disappear before the return, leaving a clear single-pitch ping.
    void ping(float duration) const
    {
        layer(a, body::off, 0, 0.5f, 1);
        p[P_body1Decay] = 1;
        a[CP_saw] = a[CP_pulse] = b[CP_saw] = b[CP_pulse] = 0;
        a[CP_noise] = b[CP_noise] = 0;
        a[CP_feet] = fourFoot;
        b[CP_feet] = twoFoot;
        a[CP_sine] = 0.72f;
        b[CP_sine] = 0.38f;
        envelope(a, 0.004f, duration, 0, duration * 0.61f);
        envelope(b, 0.002f, duration * 0.23f, 0, duration * 0.18f);
        p[P_mix] = 0.22f;
        p[P_detune] = 0;
        p[P_ringAmount] *= 0.14f;
    }

    void pulse() const
    {
        const bool low = has({"Sub", "Bass", "Heart", "Bunker", "Deep Cover"});
        const bool clock = has({"Clock", "Tick", "Countdown", "Morse", "Pendulum"});
        const bool hard = has({"Shockwave", "Impact", "Hammer", "Titan", "War", "Steel"});
        a.scale(CP_lpfCutoff, low ? 0.74f : hard ? 1.16f : 0.91f);
        a[CP_sine] = low ? 0.39f : clock ? 0.09f : 0.21f;
        b.scale(CP_hpfCutoff, clock ? 3.1f : hard ? 1.85f : 1.3f);
        b.scale(CP_fD, clock ? 0.38f : hard ? 0.55f : 0.82f);
        b[CP_initBrill] = hard ? 0.57f : 0.45f;
        // Keep the filtered clock tick clear of the repeating echo.
        if (clock)
        {
            a.scale(CP_vLevel, 1.23f);
            b.scale(CP_vLevel, 1.29f);
        }
        if (clock || hard || has({"Glass", "Crystalline"}))
        {
            layer(b, clock ? body::marimba : hard ? body::steel : body::celesta,
                  0.48f, clock ? 0.82f : 0.68f, 1);
            p[P_body2Decay] = clock ? 0.38f : 0.67f;
            b[CP_lpfCutoff] = clock ? 5300.0f : 3200.0f;
        }
        else if (has({"Beacon", "Sonar", "Radar"})) ping(0.44f);
    }

    void impact() const
    {
        if (has({"Depth Charge"}))
        {
            // Water impact, then the sub pressure wave. Both contours must
            // die while a key is held, including the filter sweep.
            envelope(a, 0.027f, 2.48f, 0, 1.76f);
            envelope(b, 0.002f, 0.49f, 0, 0.24f);
            a[CP_pulse] = 0;
            a[CP_sine] = 0.81f;
            a[CP_fA] = 0.016f;
            a[CP_fD] = 0.42f;
            a[CP_lpfCutoff] = 275.0f;
            a[CP_lpfRes] = 0.21f;
            a[CP_pan] = 0;
            b[CP_saw] = 0;
            b[CP_noise] = 0.87f;
            b[CP_fA] = 0.006f;
            b[CP_fD] = 0.23f;
            p[P_mix] = 0.34f;
        }
        else if (has({"Sonar"})) ping(0.92f);
        else if (a.model() == body::bell)
        {
            const bool glass = has({"Crystalline"});
            const bool swipe = has({"Swipe", "Laser"});
            const bool anvil = has({"Anvil"});
            if (glass)
            {
                p[P_body1Material] = body::tubular;
                a[CP_feet] = fourFoot;
                b[CP_noise] = 0.61f;
            }
            if (anvil)
            {
                a[CP_feet] = eightFoot;
                b[CP_hpfCutoff] = 1170.0f;
                b[CP_noise] = 0.45f;
            }
            // Bring the short contact up at the cards, before the ring
            // modulator. No additional master gain on the reverb tail.
            a[CP_vLevel] = 1.0f;
            b[CP_vLevel] = 0.86f;
            if (swipe || has({"Dimensional"}))
            {
                const bool laser = has({"Laser"});
                p[P_ringDepth] = laser ? 0.39f : swipe ? 0.22f : 0.14f;
                p[P_ringAttack] = laser ? 0.001f : swipe ? 0.069f : 0.18f;
                p[P_ringDecay] = laser ? 0.11f : swipe ? 0.24f : 0.68f;
            }
            a.loss(swipe ? 0.26f : anvil ? 0.59f : 0.81f);
            a.scale(CP_vD, swipe ? 0.18f : anvil ? 0.48f : 0.78f);
            b[CP_vD] = anvil ? 0.15f : glass ? 0.57f : swipe ? 0.31f : 0.82f;
            b[CP_fD] = b[CP_vD] * 0.56f;
            b[CP_vR] = b[CP_vD] * 0.72f;
        }
        else if (a[CP_vS] > 0)
        {
            const bool pass = has({"Whoosh", "Sweep", "Transition"});
            const bool air = has({"Wind", "Breath", "Storm", "Shatter"});
            a.scale(CP_fA, pass ? 0.47f : 0.83f);
            b.scale(CP_fA, pass ? 0.64f : 1.08f);
            b[CP_noise] = air ? 0.86f : pass ? 0.62f : 0.32f;
            b.scale(CP_lpfCutoff, air ? 1.57f : 1.19f);
            if (pass)
            {
                envelope(a, 0.82f, 0.79f, 0, 0.41f);
                envelope(b, 1.04f, 0.55f, 0, 0.52f);
                b[CP_saw] = 0;
            }
        }
        else
        {
            // The high transient can precede the pressure wave or arrive
            // after contact as debris. A dry footfall leaves much less ring
            // than a vault or a cannon. All envelope times are in seconds.
            struct Impact
            {
                std::string_view sound;
                float lowAttack, lowDecay, noise, highPass, contact, decay;
            };
            static constexpr Impact impacts[] = {
                { "Colossal",   0.007f, 3.9f, 0.21f,   52, 0.002f, 0.79f },
                { "Tectonic",   0.017f, 2.7f, 0.41f,  110, 0.004f, 0.34f },
                { "Thunder",    0.048f, 3.5f, 0.86f,  310, 0.001f, 0.61f },
                { "Footstep",   0.009f, 1.2f, 0.32f,  145, 0.002f, 0.19f },
                { "Gate",       0.014f, 1.8f, 0.42f,  265, 0.005f, 0.37f },
                { "Nuclear",    0.095f, 4.6f, 0.53f,  125, 0.011f, 1.36f },
                { "Iron",       0.021f, 2.1f, 0.37f,  470, 0.002f, 0.82f },
                { "Gravity",    0.066f, 3.1f, 0.24f,   68, 0.008f, 1.14f },
                { "Shockwave",  0.011f, 2.4f, 0.48f,  140, 0.054f, 1.49f },
                { "Dark",       0.019f, 3.2f, 0.19f,   48, 0.003f, 0.48f },
                { "Cataclysm",  0.046f, 3.7f, 0.64f,  170, 0.002f, 0.73f },
                { "Cannon",     0.024f, 2.5f, 0.76f,  185, 0.001f, 0.27f },
                { "Cavern",     0.018f, 4.1f, 0.31f,   82, 0.004f, 0.68f },
                { "Avalanche",  0.006f, 3.3f, 0.83f,  220, 0.170f, 2.24f },
                { "Downlifter", 0.174f, 4.3f, 0.28f,  240, 0.020f, 1.77f },
                { "EMP",        0.031f, 1.4f, 0.67f,  580, 0.002f, 0.33f },
                { "Dissolve",   0.240f, 4.8f, 0.36f,  115, 0.110f, 2.40f }
            };
            for (const auto& hit : impacts)
            {
                if (!has({hit.sound})) continue;
                envelope(a, hit.lowAttack, hit.lowDecay, 0, hit.lowDecay * 0.68f);
                envelope(b, hit.contact, hit.decay, 0, hit.decay * 0.76f);
                a.scale(CP_fD, hit.lowDecay * 0.22f);
                b[CP_fD] = hit.decay * 0.53f;
                b[CP_noise] = hit.noise;
                b[CP_hpfCutoff] = hit.highPass;
                break;
            }
            if (has({"Drop", "Downlifter"})) b[CP_feet] = eightFoot;
            if (has({"Iron", "Gate"}))
            {
                layer(b, body::bell, 0.41f, 0.81f, 1);
                p[P_body2Material] = body::gong;
                b[CP_lpfCutoff] = 3450.0f;
            }
        }
    }

    void noir() const
    {
        if (has({"Sonar"})) ping(1.56f);
        else if (a.model() == body::bell)
        {
            const bool beacon = has({"Beacon"});
            a.loss(beacon ? 0.46f : 1.14f);
            a.scale(CP_vD, beacon ? 0.25f : 1.09f);
            if (beacon) p[P_body1Mix] = 0.42f;
            b.scale(CP_vD, beacon ? 0.51f : 0.73f);
        }
        else
        {
            const bool dark = has({"Noir", "Smoky", "Midnight", "Fog", "Shadow", "Rain", "Velvet"});
            const bool slow = has({"Pad", "Swell", "Halo", "Dream", "Glow", "Drift"});
            const bool pluck = has({"Keys", "Arpeggio", "Pulse", "Pluck"});
            a.scale(CP_lpfCutoff, dark ? 0.68f : 0.94f);
            a.scale(CP_vA, slow ? 1.2f : pluck ? 0.58f : 0.8f);
            b.scale(CP_fA, slow ? 1.36f : pluck ? 0.44f : 1.11f);
            b.scale(CP_vR, pluck ? 0.43f : slow ? 1.16f : 0.79f);
            b.scale(CP_lpfCutoff, dark ? 0.79f : 1.15f);
            if (pluck)
            {
                envelope(b, 0.003f, 0.54f, 0, 0.26f);
                b[CP_fA] = 0.005f;
                b[CP_fD] = 0.29f;
                if (has({"Keys"})) layer(b, body::tine, 0.57f, 0.62f, 1.15f);
            }
            if (has({"Brass"})) layer(a, body::brass, 0.38f, 0.61f, 1.16f);
        }
    }
};
} // namespace scoring

inline void score(FactoryPreset& preset)
{
    if (preset.library != ProgramLibrary::filmScoring) return;
    const scoring::Cue cue { preset.values, preset.name };
    for (const auto& tag : preset.tags)
    {
        if (tag == "brass-braams") return cue.brass();
        if (tag == "pads-atmospheres") return cue.pad();
        if (tag == "strings-choirs") return cue.strings();
        if (tag == "pulses-ostinatos") return cue.pulse();
        if (tag == "drones-subscapes") return cue.drone();
        if (tag == "leads-themes") return cue.solo();
        if (tag == "keys-plucks-bells") return cue.keys();
        if (tag == "impacts-risers") return cue.impact();
        if (tag == "scifi-noir") return cue.noir();
    }
}
} // namespace cs80::concert
