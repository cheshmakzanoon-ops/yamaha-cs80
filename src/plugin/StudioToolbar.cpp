#include "StudioToolbar.h"

#include "ArtCommon.h"
#include "PluginProcessor.h"

#include <cmath>

namespace cs80::ui
{

namespace
{
using Rf = juce::Rectangle<float>;

juce::Font toolFont(float height)
{
    return art::spacedFont(juce::jmax(art::kLegendFloorPx, height), 0.06f);
}

juce::String shortcut()
{
#if JUCE_MAC
    return "Cmd";
#else
    return "Ctrl";
#endif
}

juce::ColourGradient vgrad(juce::Colour top, juce::Colour bottom, Rf r)
{
    return juce::ColourGradient(top, r.getX(), r.getY(), bottom, r.getX(), r.getBottom(), false);
}
} // namespace

// ---------------------------------------------------------------------------
// One key of the toolbar: the toolbar keycap (warm grey plastic, lit amber when on), as a plain key,
// one segment of a segmented switch, or an arrow / undo / redo / menu glyph.
// ---------------------------------------------------------------------------
class StudioToolbar::Key final : public juce::Button
{
public:
    enum class Glyph { none, previous, next, undo, redo, menu };
    enum class Segment { whole, left, right };

    Key(const juce::String& text, const juce::String& title, Glyph g = Glyph::none, Segment s = Segment::whole)
        : juce::Button(text), glyph(g), segment(s)
    {
        setTitle(title);
        setWantsKeyboardFocus(true);
        setMouseClickGrabsKeyboardFocus(false);
    }

    void setArmed(bool value) { if (value != armed) { armed = value; repaint(); } }

    void paintButton(juce::Graphics& g, bool hovered, bool down) override
    {
        auto r = getLocalBounds().toFloat().reduced(1.0f);
        const float rad = juce::jmin(4.0f, r.getHeight() * 0.2f);
        const bool on = getToggleState();
        const bool enabled = isEnabled();
        // A raised key has a narrow lit shoulder above its face and a dark
        // skirt beneath. Latching keys stay a little lower than their neighbours.
        const bool lit = on && ! armed;
        const float depth = r.getHeight() * (down ? 0.016f : lit ? 0.052f : 0.092f);
        const bool roundLeft = segment != Segment::right, roundRight = segment != Segment::left;
        auto shape = [&](Rf box)
        {
            juce::Path path;
            path.addRoundedRectangle(box.getX(), box.getY(), box.getWidth(), box.getHeight(),
                                     rad, rad, roundLeft, roundRight, roundLeft, roundRight);
            return path;
        };
        auto shoulder = armed ? juce::Colour(0xffdc765b) : lit ? juce::Colour(0xffffe29c) : juce::Colour(0xff8d8980);
        auto face = armed ? juce::Colour(0xff992e1c) : lit ? juce::Colour(0xffefb851) : juce::Colour(0xff454441);
        auto foot = armed ? juce::Colour(0xff571910) : lit ? juce::Colour(0xffbd7a26) : juce::Colour(0xff2e2d2b);
        if (! enabled)
        {
            shoulder = shoulder.darker(0.36f);
            face = face.darker(0.34f);
            foot = foot.darker(0.20f);
        }
        if (hovered && enabled)
        {
            shoulder = shoulder.brighter(0.14f);
            face = face.brighter(0.16f);
            foot = foot.brighter(0.12f);
        }
        if (down) r = r.withTrimmedTop(0.07f * r.getHeight());
        if (lit) softShadow(g, r, rad, 0.0f, 1.0f, 2.0f, 0.75f);
        g.setColour(foot.darker(0.75f));
        g.fillPath(shape(r));
        g.setColour(art::black(0.9f));
        g.strokePath(shape(r), juce::PathStrokeType(1.4f));
        r = r.withTrimmedBottom(depth);
        auto cap = vgrad(shoulder, foot, r);
        cap.addColour(0.13, face.brighter(0.14f));
        cap.addColour(0.44, face);
        cap.addColour(0.84, lit ? face.brighter(0.18f) : foot.brighter(0.08f));
        const auto surface = shape(r);
        g.setGradientFill(cap);
        g.fillPath(surface);
        g.setColour(art::white(down ? 0.14f : 0.42f));
        g.drawLine(r.getX() + (roundLeft ? rad : 0.0f), r.getY() + 0.9f,
                   r.getRight() - (roundRight ? rad : 0.0f), r.getY() + 0.9f, 0.92f);
        g.setGradientFill(vgrad(art::white(lit ? 0.51f : 0.20f), art::black(0.36f), r));
        g.strokePath(surface, juce::PathStrokeType(1.0f));

        const auto ink = ! enabled ? juce::Colour(0xff918e84)
                       : armed ? juce::Colour(0xffffe6d6)
                       : on ? juce::Colour(0xff241703)
                       : juce::Colour(0xfffff3d9);
        auto area = r.reduced(4.0f, 1.0f);
        if (glyph == Glyph::none || armed)
        {
            const auto shown = armed ? juce::String("?") : getButtonText();
            auto font = fitFontToWidth(toolFont(r.getHeight() * 0.515f), shown, area.getWidth(), 0.85f, art::kLegendFloorPx);
            g.setFont(font);
            g.setColour(lit ? juce::Colours::white.withAlpha(0.48f) : juce::Colours::black.withAlpha(0.6f));
            g.drawFittedText(shown, area.translated(0.0f, 1.0f).toNearestInt(), juce::Justification::centred, 1, 0.85f);
            g.setColour(ink);
            g.drawFittedText(shown, area.toNearestInt(), juce::Justification::centred, 1, 0.85f);
        }
        else
            paintGlyph(g, area, ink);
        if (hasKeyboardFocus(true))
            drawFocusRing(g, getLocalBounds().toFloat());
    }

private:
    void paintGlyph(juce::Graphics& g, Rf area, juce::Colour ink)
    {
        const auto c = area.getCentre();
        const float s = juce::jmin(area.getWidth(), area.getHeight()) * 0.30f;
        juce::Path p;
        switch (glyph)
        {
            case Glyph::previous:
            case Glyph::next:
            {
                const float dir = glyph == Glyph::previous ? -1.0f : 1.0f;
                p.addTriangle(c.x + dir * s, c.y, c.x - dir * s * 0.8f, c.y - s * 1.05f, c.x - dir * s * 0.8f, c.y + s * 1.05f);
                g.setColour(juce::Colours::black.withAlpha(0.6f));
                g.fillPath(p, juce::AffineTransform::translation(0.0f, 1.0f));
                g.setColour(ink);
                g.fillPath(p);
                return;
            }
            case Glyph::undo:
            case Glyph::redo:
            {
                // A hooked arrow: an arc over the top, the head pointing back (undo) or forward (redo).
                const float dir = glyph == Glyph::undo ? -1.0f : 1.0f;
                p.addCentredArc(c.x, c.y + s * 0.35f, s * 1.05f, s * 0.95f, 0.0f,
                                dir < 0.0f ? -1.9f : 1.9f, dir < 0.0f ? 0.9f : -0.9f, true);
                const auto tip = juce::Point<float>(c.x + dir * s * 1.0f, c.y - s * 0.25f);
                juce::Path head;
                head.addTriangle(tip.x + dir * s * 0.62f, tip.y + s * 0.05f, tip.x - dir * s * 0.12f, tip.y - s * 0.55f,
                                 tip.x - dir * s * 0.12f, tip.y + s * 0.62f);
                g.setColour(ink);
                g.strokePath(p, juce::PathStrokeType(juce::jmax(1.4f, s * 0.24f), juce::PathStrokeType::curved, juce::PathStrokeType::rounded));
                g.fillPath(head);
                return;
            }
            case Glyph::menu:
            {
                g.setColour(ink);
                for (int i = -1; i <= 1; ++i)
                    g.fillRoundedRectangle(c.x - s, c.y + (float) i * s * 0.62f - s * 0.12f, s * 2.0f, s * 0.24f, s * 0.1f);
                return;
            }
            case Glyph::none: break;
        }
    }

    Glyph glyph;
    Segment segment;
    bool armed = false;
};

// ---------------------------------------------------------------------------
// The program display: a backlit glass window with the program number, its category and the name. It is
// a button: clicking it opens the library.
// ---------------------------------------------------------------------------
class StudioToolbar::Display final : public juce::Button
{
public:
    Display() : juce::Button("PROGRAM")
    {
        setTitle("Program display");
        setWantsKeyboardFocus(true);
        setMouseClickGrabsKeyboardFocus(false);
        setMouseCursor(juce::MouseCursor::PointingHandCursor);
    }

    void setContent(const PresetDisplay& d)
    {
        if (d == content)
            return;
        content = d;
        setDescription("Program " + d.number + ": " + d.name + (d.edited ? ", edited" : "") + ". Press to open the library.");
        setTooltip(d.name + (d.edited ? "  (unsaved edits)" : "") + "\nClick to open the library.");
        repaint();
    }
    const PresetDisplay& getContent() const noexcept { return content; }

    void paintButton(juce::Graphics& g, bool hovered, bool down) override
    {
        const auto w = getLocalBounds().toFloat().reduced(1.0f);
        drawGlassPanel(g, w, 4.0f, juce::Colour(0xff180e07), 0.95f);
        const float h = w.getHeight();
        const float numberW = h * 1.52f;
        const float split = w.getX() + numberW + 2.0f;
        const auto numberArea = w.withWidth(numberW).reduced(2.0f, 0.0f);
        auto rest = w.withTrimmedLeft(numberW + 6.0f).reduced(4.0f, 1.5f);

        // A lamp behind the number diffuser, then the reflection in the cover glass.
        g.setGradientFill(juce::ColourGradient(juce::Colour(0xffe1781d).withAlpha(hovered || down ? 0.41f : 0.29f),
                                               numberArea.getCentreX(), numberArea.getCentreY() + h * 0.08f,
                                               juce::Colour(0x00e1781d), split + 0.75f * h, w.getY(), true));
        g.fillRoundedRectangle(w.reduced(1.5f), 3.0f);
        g.setGradientFill(vgrad(art::white(0.075f), art::white(0.019f), w));
        g.fillRoundedRectangle(w.reduced(1.5f).withHeight(h * 0.44f), 2.0f);
        g.setColour(juce::Colour(0xffe6b051).withAlpha(0.44f));
        g.fillRect(split, w.getY() + h * 0.14f, 1.0f, h * 0.72f);

        g.setFont(toolFont(h * 0.74f));
        g.setColour(juce::Colour(0xffffb148));
        g.drawFittedText(content.number, numberArea.toNearestInt(), juce::Justification::centred, 1, 0.85f);

        auto tagArea = rest.removeFromTop(rest.getHeight() * 0.40f);
        const auto tagFont = toolFont(h * 0.35f);
        g.setFont(tagFont);
        g.setColour(juce::Colour(0xffe7af62));
        auto tagText = content.tag;
        if (content.edited)
        {
            const float tw = (float) juce::GlyphArrangement::getStringWidthInt(tagFont, "EDITED") + 8.0f;
            const Rf tag(tagArea.getRight() - tw, tagArea.getY() + 0.5f, tw, tagArea.getHeight());
            g.setColour(juce::Colour(0xffffa530).withAlpha(0.16f));
            g.fillRoundedRectangle(tag, 2.0f);
            g.setColour(juce::Colour(0xffffb347).withAlpha(0.85f));
            g.drawRoundedRectangle(tag.reduced(0.5f), 2.0f, 0.9f);
            g.setColour(juce::Colour(0xffffd792));
            g.drawFittedText("EDITED", tag.toNearestInt(), juce::Justification::centred, 1, 0.8f);
            tagArea.removeFromRight(tw + 6.0f);
            g.setColour(juce::Colour(0xffe7af62));
        }
        g.drawFittedText(tagText, tagArea.toNearestInt(), juce::Justification::centredLeft, 1, 0.85f);
        g.setFont(toolFont(h * 0.54f).withExtraKerningFactor(0.025f));
        g.setColour(juce::Colour(0xffffd792));
        g.drawFittedText(content.name, rest.toNearestInt(), juce::Justification::centredLeft, 1, 0.85f);
        if (hasKeyboardFocus(true))
            drawFocusRing(g, getLocalBounds().toFloat());
    }

private:
    PresetDisplay content;
};

// ---------------------------------------------------------------------------
// The toolbar
// ---------------------------------------------------------------------------
StudioToolbar::StudioToolbar(Cs80AudioProcessor& p) : processor(p)
{
    setTitle("Studio toolbar");
    setOpaque(false);
    setFocusContainerType(juce::Component::FocusContainerType::none);

    prev = std::make_unique<Key>("<", "Previous program", Key::Glyph::previous);
    next = std::make_unique<Key>(">", "Next program", Key::Glyph::next);
    library = std::make_unique<Key>("LIBRARY", "Open the preset library");
    compareA = std::make_unique<Key>("A", "Compare: sound A", Key::Glyph::none, Key::Segment::left);
    compareB = std::make_unique<Key>("B", "Compare: sound B", Key::Glyph::none, Key::Segment::right);
    undoKey = std::make_unique<Key>("UNDO", "Undo", Key::Glyph::undo);
    redoKey = std::make_unique<Key>("REDO", "Redo", Key::Glyph::redo);
    fxKey = std::make_unique<Key>("FX", "Toggle global FX bypass");
    studioKey = std::make_unique<Key>("STUDIO", "Show the Studio view");
    menuKey = std::make_unique<Key>("MENU", "Toolbar menu", Key::Glyph::menu);
    display = std::make_unique<Display>();

    prev->setComponentID("toolbar_previous");
    next->setComponentID("toolbar_next");
    library->setComponentID("toolbar_library");
    compareA->setComponentID("toolbar_compare_a");
    compareB->setComponentID("toolbar_compare_b");
    undoKey->setComponentID("toolbar_undo");
    redoKey->setComponentID("toolbar_redo");
    fxKey->setComponentID("toolbar_fx");
    studioKey->setComponentID("toolbar_studio");
    menuKey->setComponentID("toolbar_menu");
    display->setComponentID("toolbar_program");

    prev->setTooltip("Previous program. With unsaved edits, press twice to discard them.");
    next->setTooltip("Next program. With unsaved edits, press twice to discard them.");
    library->setTooltip("Open the preset library: browse, search and load programs.");
    compareA->setTooltip("Compare A: switch to sound A. The first switch to B copies A, so you can edit B and compare.");
    compareB->setTooltip("Compare B: switch to sound B. The first switch to B copies A, so you can edit B and compare.");
    undoKey->setTooltip("Undo the last edit (" + shortcut() + "+Z). Loading a program clears the history; host automation is never recorded.");
    redoKey->setTooltip("Redo (" + shortcut() + "+Shift+Z).");
    fxKey->setTooltip("Built-in Cinematic FX: click to bypass/enable all four FX slots. Open Studio > FX for full controls.");
    studioKey->setTooltip("Studio view: modulation, keyboard and tuning, effects, arpeggiator and settings.");
    menuKey->setTooltip("Menu: save, init, voice monitor, controllers strip, computer keyboard, help and tour.");

    int order = 0;
    for (juce::Component* c : { (juce::Component*) prev.get(), (juce::Component*) display.get(), (juce::Component*) next.get(),
                                (juce::Component*) library.get(), (juce::Component*) compareA.get(), (juce::Component*) compareB.get(),
                                (juce::Component*) undoKey.get(), (juce::Component*) redoKey.get(), (juce::Component*) fxKey.get(),
                                (juce::Component*) studioKey.get(), (juce::Component*) menuKey.get() })
    {
        c->setExplicitFocusOrder(++order);
        addAndMakeVisible(*c);
    }

    prev->onClick = [this] { if (actions.stepPreset) actions.stepPreset(-1); refresh(); };
    next->onClick = [this] { if (actions.stepPreset) actions.stepPreset(1); refresh(); };
    display->onClick = [this] { if (actions.openLibrary) actions.openLibrary(); refresh(); };
    library->onClick = [this] { if (actions.openLibrary) actions.openLibrary(); refresh(); };
    compareA->onClick = [this] { if (actions.selectCompare) actions.selectCompare(0); refresh(); };
    compareB->onClick = [this] { if (actions.selectCompare) actions.selectCompare(1); refresh(); };
    undoKey->onClick = [this] { if (actions.undo) actions.undo(); refresh(); };
    redoKey->onClick = [this] { if (actions.redo) actions.redo(); refresh(); };
    fxKey->onClick = [this]
    {
        if (auto* p = processor.getAPVTS().getParameter(Cs80AudioProcessor::parameterId(cs80::P_fxMasterBypass)))
        {
            const bool bypassed = processor.getParamValue(cs80::P_fxMasterBypass) >= 0.5f;
            p->beginChangeGesture();
            p->setValueNotifyingHost(bypassed ? 0.0f : 1.0f);
            p->endChangeGesture();
        }
        refresh();
    };
    studioKey->onClick = [this] { if (actions.toggleStudio) actions.toggleStudio(); refresh(); };
    menuKey->onClick = [this] { showMenu(); };

    refresh();
    startTimerHz(8);
}

StudioToolbar::~StudioToolbar()
{
    stopTimer();
}

void StudioToolbar::setActions(Actions newActions)
{
    ++actionsGeneration;
    actions = std::move(newActions);
    refresh();
}

void StudioToolbar::refresh()
{
    if (actions.presetDisplay)
        display->setContent(actions.presetDisplay());
    else
    {
        const auto metadata = processor.getPresetMetadata();
        display->setContent({ juce::String(metadata.factoryIndex + 1).paddedLeft('0', 3), metadata.name, {}, false });
    }
    prev->setEnabled((bool) actions.stepPreset);
    next->setEnabled((bool) actions.stepPreset);
    prev->setArmed(actions.stepArmed && actions.stepArmed(-1));
    next->setArmed(actions.stepArmed && actions.stepArmed(1));
    library->setEnabled((bool) actions.openLibrary);
    library->setToggleState(actions.libraryOpen && actions.libraryOpen(), juce::dontSendNotification);
    const bool compare = (bool) actions.selectCompare;
    const int slot = actions.activeCompare ? actions.activeCompare() : 0;
    compareA->setEnabled(compare);
    compareB->setEnabled(compare);
    compareA->setToggleState(compare && slot == 0, juce::dontSendNotification);
    compareB->setToggleState(compare && slot == 1, juce::dontSendNotification);
    const bool canUndo = actions.undo && actions.canUndo && actions.canUndo();
    const bool canRedo = actions.redo && actions.canRedo && actions.canRedo();
    undoKey->setEnabled(canUndo);
    redoKey->setEnabled(canRedo);
    const auto undoName = canUndo && actions.undoName ? actions.undoName() : juce::String();
    const auto redoName = canRedo && actions.redoName ? actions.redoName() : juce::String();
    undoKey->setTitle(undoName.isNotEmpty() ? "Undo " + undoName : juce::String("Undo"));
    redoKey->setTitle(redoName.isNotEmpty() ? "Redo " + redoName : juce::String("Redo"));

    const bool fxEnabled = processor.getParamValue(cs80::P_fxMasterBypass) < 0.5f;
    fxKey->setToggleState(fxEnabled, juce::dontSendNotification);

    studioKey->setEnabled((bool) actions.toggleStudio);
    studioKey->setToggleState(actions.studioOpen && actions.studioOpen(), juce::dontSendNotification);
}

void StudioToolbar::timerCallback()
{
    if (isShowing())
        refresh();
}

juce::PopupMenu StudioToolbar::buildMenu()
{
    juce::PopupMenu menu;
    // JUCE queues Item::action separately from menu dismissal. Preserve the
    // selected callback, but discard it if its toolbar or binding has ended.
    auto guarded = [safe = juce::Component::SafePointer<StudioToolbar>(this), generation = actionsGeneration]
                   (std::function<void()> action)
    {
        return [safe, generation, action = std::move(action)]
        {
            if (safe != nullptr && safe->actionsGeneration == generation)
                action(); // May destroy the toolbar or replace its Actions. Do not touch it afterward.
        };
    };
    auto item = [&menu, &guarded](int id, const juce::String& text, bool enabled, bool ticked, const std::function<void()>& action)
    {
        if (! action)
            return;
        juce::PopupMenu::Item entry(text);
        entry.itemID = id;
        entry.isEnabled = enabled;
        entry.isTicked = ticked;
        entry.action = guarded(action);
        menu.addItem(entry);
    };
    menu.addSectionHeader("PROGRAM");
    item(1, "Save preset...  (" + shortcut() + "+S)", true, false, actions.savePreset);
    item(2, "Init patch", true, false, actions.initPatch);
    item(14, "Randomise within original ranges", true, false, actions.randomise);
    if (actions.copyCompare && actions.selectCompare)
    {
        const int slot = actions.activeCompare ? actions.activeCompare() : 0;
        item(3, juce::String("Copy ") + (slot == 0 ? "A to B" : "B to A"), true, false, actions.copyCompare);
    }
    if (actions.undo || actions.redo)
    {
        menu.addSeparator();
        const bool canUndo = actions.canUndo && actions.canUndo();
        const bool canRedo = actions.canRedo && actions.canRedo();
        const auto undoName = canUndo && actions.undoName ? actions.undoName() : juce::String();
        const auto redoName = canRedo && actions.redoName ? actions.redoName() : juce::String();
        item(4, "Undo" + (undoName.isNotEmpty() ? " " + undoName : juce::String()), canUndo, false, actions.undo);
        item(5, "Redo" + (redoName.isNotEmpty() ? " " + redoName : juce::String()), canRedo, false, actions.redo);
    }
    menu.addSeparator();
    menu.addSectionHeader("VIEW");
    if (actions.setZoom && ! actions.zoomPresets.empty())
    {
        juce::PopupMenu sizes;
        const int current = actions.zoom ? actions.zoom() : 0;
        for (int percent : actions.zoomPresets)
        {
            juce::PopupMenu::Item size(juce::String(percent) + " %   (" + juce::String(16 * percent) + " x " + juce::String(10 * percent) + ")");
            size.itemID = 100 + percent;
            size.isTicked = percent == current;
            size.action = guarded([setZoom = actions.setZoom, percent] { setZoom(percent); });
            sizes.addItem(size);
        }
        menu.addSubMenu("Display size", sizes);
    }
    item(10, "Voice monitor (scope drawer)", true, actions.scopeOpen && actions.scopeOpen(), actions.toggleScope);
    item(11, "Controllers strip: pitch and mod wheels", true,
         actions.controllersShown && actions.controllersShown(), actions.toggleControllers);
    item(12, "Computer keyboard plays notes", true, actions.qwertyEnabled && actions.qwertyEnabled(), actions.toggleQwerty);
    item(13, "Circuit notes in tooltips", true, actions.circuitNotesShown && actions.circuitNotesShown(), actions.toggleCircuitNotes);
    if (actions.clearMidiLearn)
    {
        const int count = actions.midiLearnCount ? actions.midiLearnCount() : 0;
        menu.addSeparator();
        item(20, "Clear MIDI learn (" + juce::String(count) + (count == 1 ? " mapping)" : " mappings)"), count > 0, false, actions.clearMidiLearn);
    }
    menu.addSeparator();
    menu.addSectionHeader("HELP");
    item(30, "Take the tour", true, false, actions.startTour);
    item(31, "Evidence register (Studio > Settings)", true, false, actions.showEvidence);
    return menu;
}

void StudioToolbar::showMenu()
{
    auto menu = buildMenu();
    juce::Component::SafePointer<StudioToolbar> safe(this);
    menu.showMenuAsync(juce::PopupMenu::Options().withTargetComponent(menuKey.get()).withMinimumWidth(240),
                       [safe](int) { if (safe != nullptr) safe->refresh(); });
}

void StudioToolbar::paint(juce::Graphics& g)
{
    // A recessed console rail the keys sit in: dark lacquer with a lit lower lip.
    const auto r = getLocalBounds().toFloat();
    const float rad = juce::jmin(6.0f, r.getHeight() * 0.16f);
    g.setGradientFill(vgrad(juce::Colour(0xff0d0c0a), juce::Colour(0xff1d1b18), r));
    g.fillRoundedRectangle(r, rad);
    g.setGradientFill(vgrad(juce::Colours::black.withAlpha(0.55f), juce::Colours::transparentBlack, r.withHeight(r.getHeight() * 0.3f)));
    g.fillRoundedRectangle(r.withHeight(r.getHeight() * 0.3f), rad);
    g.setColour(juce::Colours::black.withAlpha(0.9f));
    g.drawRoundedRectangle(r.reduced(0.5f), rad, 1.0f);
    g.setColour(juce::Colours::white.withAlpha(0.10f));
    g.drawLine(r.getX() + rad, r.getBottom() - 0.6f, r.getRight() - rad, r.getBottom() - 0.6f, 1.0f);
    // Etched dividers between the groups.
    const float sx = r.getWidth() / kDesignW;
    g.setColour(juce::Colour(0xffcdb878).withAlpha(0.28f));
    for (float x : { 516.0f, 592.0f, 681.0f })
        g.fillRect(x * sx, r.getHeight() * 0.22f, 1.0f, r.getHeight() * 0.56f);
}

void StudioToolbar::resized()
{
    const float sx = (float) getWidth() / kDesignW, sy = (float) getHeight() / kDesignH;
    auto place = [sx, sy](juce::Component& c, float x, float w)
    {
        // Shared segment edges must round to the same pixel at fractional zoom.
        // Rounding each width independently made A and B overlap at 70%.
        const int left = juce::roundToInt(x * sx);
        const int right = juce::roundToInt((x + w) * sx);
        c.setBounds(left, juce::roundToInt(4.0f * sy), right - left, juce::roundToInt(36.0f * sy));
    };
    // Give program names room and keep all controls reachable at minimum zoom.
    place(*prev, 6.0f, 35.0f);
    place(*display, 45.0f, 354.0f);
    place(*next, 403.0f, 35.0f);
    place(*library, 442.0f, 70.0f);
    place(*compareA, 520.0f, 34.0f);
    place(*compareB, 554.0f, 34.0f);
    place(*undoKey, 596.0f, 38.0f);
    place(*redoKey, 638.0f, 38.0f);
    place(*fxKey, 686.0f, 44.0f);
    place(*studioKey, 736.0f, 82.0f);
    place(*menuKey, 822.0f, 36.0f);
}

} // namespace cs80::ui
