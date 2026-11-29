import assert from 'node:assert/strict';

export async function checkSwarmBootstrap(browser, baseURL) {
  async function blockedPage(options, run) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    await context.route(/\/_astro\/.*\.js(?:\?.*)?$/, async route => {
      await gate;
      await route.continue();
    });
    try {
      await run(page, release);
    } finally {
      release();
      await context.unrouteAll({ behavior: 'wait' });
      await context.close();
    }
  }
  const waitPending = page => page.waitForFunction(() => document.documentElement.dataset.agentBoot === 'pending', null, { timeout: 2000 });
  const isClipped = locator => locator.evaluate(element => getComputedStyle(element).clipPath !== 'none');

  await blockedPage({}, async (page, release) => {
    await page.goto(baseURL, { waitUntil: 'commit' });
    await waitPending(page);
    await page.locator('h1').waitFor({ state: 'attached' });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('h1')).clipPath !== 'none');
    assert(await isClipped(page.locator('h1')), 'The first paint must hide finished content before the module loads');
    assert.equal(await page.locator('[data-agent-state]').count(), 0, 'This check must run before swarm initialization');
    release();
    await page.waitForFunction(() => document.documentElement.dataset.agentBoot === 'ready');
    assert(await page.locator('[data-agent-state="queued"], [data-agent-state="building"]').count() > 0, 'Initialization must start with construction instead of a finished page');
  });

  await blockedPage({}, async (page, release) => {
    await page.goto(`${baseURL}/retreat-to-tatopani/`, { waitUntil: 'commit', referer: `${baseURL}/about/` });
    await waitPending(page);
    await page.locator('.prose > p').first().waitFor({ state: 'attached' });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.article h1')).clipPath !== 'none');
    assert(await isClipped(page.locator('.article h1')), 'Internal navigation must hide new content on its first paint');
    assert(await isClipped(page.locator('.article .prose > p').first()), 'Markdown blocks must be hidden before dynamic target registration');
    assert(await page.locator('.site-header [data-agent-build]').evaluateAll(elements => elements.every(element => getComputedStyle(element).clipPath === 'none')), 'The existing menu must stay visible during navigation');
    const articleLink = page.locator('.article .prose a').first();
    await articleLink.focus();
    assert(await articleLink.evaluate(element => getComputedStyle(element.parentElement).clipPath === 'none'), 'Keyboard focus must reveal Markdown content even before the module loads');
    release();
    await page.waitForFunction(() => document.documentElement.dataset.agentBoot === 'ready');
    assert(await page.locator('.site-header [data-agent-build]').evaluateAll(elements => elements.every(element => element.dataset.agentState === 'complete')), 'The menu must stay complete after initialization');
  });

  await blockedPage({}, async (page, release) => {
    await page.goto(baseURL, { waitUntil: 'commit' });
    await page.waitForFunction(() => document.documentElement.dataset.agentBoot === 'fallback', null, { timeout: 6000 });
    assert(!(await isClipped(page.locator('h1'))), 'A failed module load must reveal readable content');
    release();
    await page.waitForFunction(() => document.querySelectorAll('.agent-cursor').length === 5 && document.querySelector('[data-agent-swarm]')?.hidden === false);
    assert(await page.locator('[data-agent-build]').evaluateAll(elements => elements.every(element => element.dataset.agentState === 'complete')), 'A late module must not hide the page again after fallback');
  });

  await blockedPage({ reducedMotion: 'reduce' }, async page => {
    await page.goto(baseURL, { waitUntil: 'commit' });
    await page.locator('h1').waitFor({ state: 'attached' });
    assert.notEqual(await page.locator('html').getAttribute('data-agent-boot'), 'pending', 'Reduced motion must not wait for animated construction');
    assert(!(await isClipped(page.locator('h1'))), 'Reduced-motion content must be readable before JavaScript loads');
  });
  console.log('Passed: first-paint construction, stable menu navigation, Markdown preparation, failed/late script fallback, reduced-motion first paint.');
}
