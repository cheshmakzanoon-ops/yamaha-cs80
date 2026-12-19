const COMPUTER_KEYS = new Map([
  ['KeyA', 0], ['KeyW', 1], ['KeyS', 2], ['KeyE', 3], ['KeyD', 4],
  ['KeyF', 5], ['KeyT', 6], ['KeyG', 7], ['KeyY', 8], ['KeyH', 9],
  ['KeyU', 10], ['KeyJ', 11], ['KeyK', 12],
]);
const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const BLACK_NOTES = new Set([1, 3, 6, 8, 10]);
const FIRST_OCTAVE = 0;
const LAST_OCTAVE = 6;

/** Connects the visual and computer keyboards to the owning audio client. */
export function setupKeyboard({ audio }) {
  const keyboard = document.getElementById('keyboard');
  const octaveDown = document.getElementById('octave-down');
  const octaveUp = document.getElementById('octave-up');
  const octaveValue = document.getElementById('octave-value');
  if (!keyboard || !octaveDown || !octaveUp || !octaveValue) throw new Error('The piano keyboard is missing its controls.');
  const keyboardBed = keyboard.closest('.keyboard-bed');
  const keyboardNavigation = document.getElementById('keyboard-navigation');
  const viewLower = document.getElementById('keyboard-view-lower');
  const viewHigher = document.getElementById('keyboard-view-higher');

  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  const sources = new Map();
  const owners = new Map();
  const buttons = new Map();
  const pointers = new Map();
  const clickTimers = new Map();
  let octave = 3;

  const canPlay = () => audio.ready && audio.context?.state === 'running';
  const baseNote = () => (octave + 1) * 12;
  const firstNote = () => Math.max(0, baseNote() - 24);
  const sourceForPointer = (pointerId) => `pointer:${pointerId}`;
  const setPressed = (note, pressed) => {
    const button = buttons.get(note);
    button?.classList.toggle('pressed', pressed);
    button?.setAttribute('aria-pressed', String(pressed));
  };

  function release(source) {
    if (!sources.has(source)) return;
    const note = sources.get(source);
    sources.delete(source);
    const held = owners.get(note);
    held?.delete(source);
    if (!held?.size) {
      owners.delete(note);
      audio.send('note-off', { note, channel: 1 });
      setPressed(note, false);
    }
  }

  function press(source, note, velocity = 0.75) {
    if (sources.get(source) === note) return;
    release(source);
    if (!canPlay() || !Number.isInteger(note) || note < 0 || note > 127) return;
    if (!owners.has(note)) {
      if (!audio.send('note-on', { note, velocity, channel: 1 })) return;
      owners.set(note, new Set());
    }
    owners.get(note).add(source);
    sources.set(source, note);
    setPressed(note, true);
  }

  function releaseAll() {
    for (const note of owners.keys()) {
      audio.send('note-off', { note, channel: 1 });
      setPressed(note, false);
    }
    sources.clear();
    owners.clear();
    for (const [pointerId, button] of pointers) {
      if (button.hasPointerCapture?.(pointerId)) button.releasePointerCapture(pointerId);
    }
    pointers.clear();
    for (const timer of clickTimers.values()) clearTimeout(timer);
    clickTimers.clear();
  }

  function focusedButton(target) {
    const button = target?.closest?.('button[data-note]');
    return button && keyboard.contains(button) ? button : null;
  }

  function isEditing(target) {
    return Boolean(target?.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'));
  }

  function focusNote(note) {
    const next = buttons.get(note);
    if (!next) return;
    for (const button of buttons.values()) button.tabIndex = button === next ? 0 : -1;
    next.focus({ preventScroll: true });
    // Reveal the focused key inside its own scroller without jumping the page.
    if (keyboardBed) {
      const keyBounds = next.getBoundingClientRect();
      const bedBounds = keyboardBed.getBoundingClientRect();
      const left = bedBounds.left + keyboardBed.clientLeft + 4;
      const right = left + keyboardBed.clientWidth - 8;
      if (keyBounds.left < left) keyboardBed.scrollLeft += keyBounds.left - left;
      else if (keyBounds.right > right) keyboardBed.scrollLeft += keyBounds.right - right;
      refreshScrollControls();
    }
  }

  function refreshScrollControls() {
    if (!keyboardBed || !keyboardNavigation || !viewLower || !viewHigher) return;
    const maximum = Math.max(0, keyboardBed.scrollWidth - keyboardBed.clientWidth);
    keyboardNavigation.hidden = maximum <= 1;
    viewLower.disabled = keyboardBed.scrollLeft <= 1;
    viewHigher.disabled = keyboardBed.scrollLeft >= maximum - 1;
  }

  function panKeyboard(direction) {
    if (!keyboardBed) return;
    keyboardBed.scrollLeft += direction * keyboardBed.clientWidth * 0.75;
    refreshScrollControls();
  }

  function draw() {
    const fragment = document.createDocumentFragment();
    const first = firstNote();
    const whiteWidth = 100 / 36;
    const blackWidth = whiteWidth * 0.61;
    const letters = new Map([...COMPUTER_KEYS].map(([code, offset]) => [baseNote() + offset, code.slice(3)]));
    let whites = 0;
    buttons.clear();
    for (let offset = 0; offset <= 60; offset++) {
      const note = first + offset;
      const black = BLACK_NOTES.has(note % 12);
      const name = `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `key ${black ? 'black' : 'white'}`;
      button.dataset.note = String(note);
      button.setAttribute('aria-label', `${name.replace('♯', ' sharp ')}${letters.has(note) ? `, computer key ${letters.get(note)}` : ''}`);
      button.setAttribute('aria-pressed', 'false');
      button.tabIndex = note === baseNote() ? 0 : -1;
      if (black) {
        button.style.left = `${whites * whiteWidth - blackWidth / 2}%`;
        button.style.width = `${blackWidth}%`;
      } else whites++;
      const letter = document.createElement('span');
      letter.textContent = letters.get(note) || '';
      letter.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'key-note';
      label.textContent = note % 12 === 0 ? name : '';
      label.setAttribute('aria-hidden', 'true');
      button.append(letter, label);
      buttons.set(note, button);
      fragment.append(button);
    }
    keyboard.replaceChildren(fragment);
    octaveValue.textContent = String(octave);
    octaveDown.disabled = octave === FIRST_OCTAVE;
    octaveUp.disabled = octave === LAST_OCTAVE;
    if (keyboardBed) {
      const root = buttons.get(baseNote());
      keyboardBed.scrollLeft = root.offsetLeft - keyboardBed.clientWidth * 0.18;
    }
    refreshScrollControls();
  }

  function changeOctave(delta) {
    const next = Math.max(FIRST_OCTAVE, Math.min(LAST_OCTAVE, octave + delta));
    if (next === octave) return;
    releaseAll();
    octave = next;
    draw();
  }

  keyboard.addEventListener('pointerdown', (event) => {
    const button = focusedButton(event.target);
    if (!button || (event.pointerType === 'mouse' && event.button !== 0) || !canPlay()) return;
    event.preventDefault();
    pointers.set(event.pointerId, button);
    button.setPointerCapture?.(event.pointerId);
    focusNote(Number(button.dataset.note));
    const velocity = event.pointerType === 'pen' && event.pressure > 0 ? Math.max(0.1, event.pressure) : 0.75;
    press(sourceForPointer(event.pointerId), Number(button.dataset.note), velocity);
  }, options);

  keyboard.addEventListener('pointermove', (event) => {
    if (!pointers.has(event.pointerId)) return;
    event.preventDefault();
    const source = sourceForPointer(event.pointerId);
    // Capture retains reliable releases; hit-testing still allows glissando.
    const button = focusedButton(document.elementFromPoint(event.clientX, event.clientY));
    if (button) press(source, Number(button.dataset.note));
    else release(source);
  }, options);

  function endPointer(event) {
    const button = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    release(sourceForPointer(event.pointerId));
    if (button?.hasPointerCapture?.(event.pointerId)) button.releasePointerCapture(event.pointerId);
  }
  window.addEventListener('pointerup', endPointer, options);
  window.addEventListener('pointercancel', endPointer, options);
  keyboard.addEventListener('lostpointercapture', endPointer, options);

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || isEditing(event.target)) return;
    const button = focusedButton(event.target);
    if (button && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const note = Number(button.dataset.note);
      const target = event.key === 'Home' ? firstNote() : event.key === 'End' ? firstNote() + 60 : note + (event.key === 'ArrowLeft' ? -1 : 1);
      focusNote(Math.min(firstNote() + 60, Math.max(firstNote(), target)));
      return;
    }
    if (button && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      if (!event.repeat) press(`button:${event.code}`, Number(button.dataset.note));
      return;
    }
    if (!COMPUTER_KEYS.has(event.code) || !canPlay()) return;
    event.preventDefault();
    if (!event.repeat) press(`computer:${event.code}`, baseNote() + COMPUTER_KEYS.get(event.code));
  }, options);

  document.addEventListener('keyup', (event) => {
    // Releases are attributed to the original press even if focus or octave
    // changed while held, or a modifier key is down when the key is released.
    release(`computer:${event.code}`);
    release(`button:${event.code}`);
    if (focusedButton(event.target) && (event.code === 'Space' || event.code === 'Enter')) event.preventDefault();
  }, options);

  keyboard.addEventListener('click', (event) => {
    // Assistive-technology activation has no pointer/key hold to pair with.
    const button = focusedButton(event.target);
    if (!button || event.detail !== 0 || !canPlay()) return;
    const note = Number(button.dataset.note);
    const source = `activation:${note}`;
    press(source, note);
    clearTimeout(clickTimers.get(source));
    clickTimers.set(source, setTimeout(() => { release(source); clickTimers.delete(source); }, 220));
  }, options);

  octaveDown.addEventListener('click', () => changeOctave(-1), options);
  octaveUp.addEventListener('click', () => changeOctave(1), options);
  viewLower?.addEventListener('click', () => panKeyboard(-1), options);
  viewHigher?.addEventListener('click', () => panKeyboard(1), options);
  keyboardBed?.addEventListener('scroll', refreshScrollControls, options);
  window.addEventListener('resize', refreshScrollControls, options);
  window.addEventListener('blur', releaseAll, options);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); }, options);
  document.addEventListener('cs80-panic', releaseAll, options);
  audio.addEventListener('status', ({ detail }) => { if (detail !== 'running') releaseAll(); }, options);
  audio.addEventListener('error', releaseAll, options);
  draw();
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(refreshScrollControls) : null;
  if (keyboardBed) resizeObserver?.observe(keyboardBed);

  return () => { releaseAll(); listeners.abort(); resizeObserver?.disconnect(); };
}
