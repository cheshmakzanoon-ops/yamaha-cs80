// Optional integration check. Serve the built site over localhost and run
// with Playwright available to Node. No browser dependencies ship in web/dist.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function exercise(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
  const element = selector => page.locator(selector);
  const click = selector => element(selector).click();
  const value = selector => element(selector).inputValue();
  await page.goto(process.argv[2] ?? 'http://localhost:8080/');
  await page.waitForFunction(() => document.querySelectorAll('.key').length === 61);
  await page.evaluate(() => document.fonts.ready);

  // Select a tone, then a scoring role, all before the user enables audio.
  assert.equal(await element('.tone').count(), 22);
  await click('.tone[data-tone="3"]');
  assert.match(await element('#preset-name').innerText(), /String 4/i);
  await click('#open-library');
  await element('#category-filter').selectOption('impacts-risers');
  assert.equal(await element('.preset-item').count(), 45);
  await element('#preset-search').fill('sonar ping abyss');
  assert.equal(await element('.preset-item').count(), 1);
  await page.keyboard.press('Enter');
  assert.match(await element('#preset-name').innerText(), /Sonar Ping Abyss/i);
  await click('#open-library');
  await click('#clear-filter');
  await element('#preset-search').fill('Brass Swell I');
  await page.keyboard.press('Enter');

  // Require a real worklet meter update alongside the keyboard animation.
  await click('#demo');
  await page.waitForFunction(() =>
    document.querySelector('#demo').getAttribute('aria-pressed') === 'true' &&
    document.querySelector('.auditioned') &&
    Number(document.querySelector('#voice-count').textContent) > 0 &&
    document.querySelector('#performance-readout').textContent.includes('dBFS'));
  await click('#panic');
  assert.equal(await element('.auditioned').count(), 0);

  await page.keyboard.down('a');
  await page.waitForSelector('.key.pressed');
  const strip = await element('#pitch-strip').boundingBox();
  const x = strip.x + 0.28 * strip.width;
  const y = strip.y + strip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  assert.equal(Number(await value('#pitch-strip')), 0);
  await page.mouse.move(x + 0.31 * strip.width, y, { steps: 4 });
  assert.ok(Math.abs(Number(await value('#pitch-strip')) - 0.31) < 0.01);
  await page.mouse.up();
  assert.equal(Number(await value('#pitch-strip')), 0);
  await page.keyboard.up('a');
  assert.equal(await element('.pressed').count(), 0);

  const saw = '#panel-ch1_saw';
  const on = await value(saw);
  await click(saw);
  assert.notEqual(await value(saw), on);
  const cutoff = '#panel-ch1_lpf_cutoff';
  const original = await value(cutoff);
  await element(cutoff).press('ArrowUp');
  assert.notEqual(await value(cutoff), original);
  await element(cutoff).dblclick();
  assert.equal(await value(cutoff), original);
  for (const tab of ['sound', 'effects', 'all', 'studio', 'help', 'performance']) {
    await click('[data-tab="' + tab + '"]');
    assert.ok(await element('#panel-' + tab).isVisible());
  }
  await click('#start-audio');
  await page.waitForFunction(() => document.getElementById('audio-status').textContent === 'Audio paused');

  for (const width of [1280, 1024, 1000, 931, 930, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width > 500 ? 768 : 844 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const dimensions = await page.evaluate(() => {
      const panel = document.getElementById('panel-performance');
      const bed = document.querySelector('.keyboard-bed');
      const box = bed.getBoundingClientRect();
      const key = document.querySelector('.key[tabindex="0"]').getBoundingClientRect();
      return {
        body: document.body.scrollWidth,
        hiddenPanel: panel.scrollWidth - panel.clientWidth,
        hiddenKeys: bed.scrollWidth - bed.clientWidth,
        computerKeyVisible: key.x >= box.x && key.right <= box.right,
      };
    });
    assert.equal(dimensions.body, width);
    assert.ok(dimensions.hiddenPanel <= 1, 'Panel at ' + width);
    assert.ok(dimensions.computerKeyVisible, 'Computer keyboard octave at ' + width);
    if (width > 930) {
      assert.ok(dimensions.hiddenKeys <= 1, 'Full piano at ' + width);
      continue;
    }
    const section = name => page.getByRole('button', { name, exact: true }).click();
    for (const name of ['VCO', 'VCF', 'VCA', 'Touch', 'Tones']) {
      await section(name);
      if (name === 'Tones') assert.equal(await element('.tone:visible').count(), 22);
      else assert.equal(await element('.rank:not(.deck) .bank:visible').count(), name === 'Touch' ? 4 : 2);
    }
    await section('VCO');
  }
  assert.equal(await element('#error-message').textContent(), '');
  assert.deepEqual(errors, []);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  try {
    await exercise(await browser.newPage({ viewport: { width: 1440, height: 900 } }));
    console.log('PASS tone and library recall, worklet playback, ribbon, edits, panic and responsive panel');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
