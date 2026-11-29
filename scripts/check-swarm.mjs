import assert from 'node:assert/strict';

export async function checkSwarm(browser, baseURL) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'no-preference',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const states = () => page.locator('[data-agent-build]').evaluateAll(elements =>
    elements.map(element => element.getAttribute('data-agent-state')),
  );
  const waitForBuilding = () => page.waitForFunction(() =>
    document.querySelectorAll('[data-agent-state="building"]').length > 0,
    null, { timeout: 5000 },
  );
  const showPage = async () => {
    await page.locator('[data-agent-show]').click();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.locator('main h1').hover();
  };
  const assertHoverHidden = async locator => {
    await locator.hover();
    await page.waitForFunction(() => document.querySelector('[data-agent-swarm]')?.getAttribute('data-agent-hover') === 'interactive');
    assert.equal(await page.locator('.agent-cursor:visible').count(), 0, 'Clickable elements must hide decorative cursors');
    assert.equal(await page.locator('.agent-selection:visible').count(), 0, 'Clickable elements must hide construction selections');
  };
  const assertShown = async () => {
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-agent-build]')].every(element => element.getAttribute('data-agent-state') === 'complete'),
      null, { timeout: 5000 },
    );
    assert((await states()).every(state => state === 'complete'), 'Showing the page must finish every build target');
    assert.equal(await page.locator('.agent-cursor[data-agent-activity="building"]').count(), 0, 'Finished builds must release every agent');
    assert.equal(await page.locator('.agent-selection:visible').count(), 0, 'Finished builds must hide construction selections');
    assert(await page.locator('[data-agent-build]').evaluateAll(elements =>
      elements.every(element => getComputedStyle(element).clipPath === 'none'),
    ), 'Finished content must have no reveal clipping');
  };
  try {
    await page.goto(baseURL);
    const articleRoutes = await page.locator('.post-card h3 a').evaluateAll(links => links.map(link => new URL(link.href).pathname));
    await waitForBuilding();
    assert((await states()).includes('queued'), 'Offscreen content must wait for scrolling');
    const agentNodes = await page.locator('.agent-cursor[data-agent-name]').elementHandles();
    assert.equal(agentNodes.length, 5, 'Five agents must build the page');
    assert(await page.locator('[data-agent-state="building"]').count() <= 5, 'Desktop must cap concurrent agents at five');
    await page.mouse.move(650, 300);
    assert.equal(await page.locator('[data-agent-activity="following"]').count(), 0, 'Agents must finish visible construction before following the mouse');
    assert.equal(await page.locator('.agent-swarm__toolbar').count(), 0, 'The floating build panel must be removed');
    assert.equal(await page.locator('.site-footer [data-agent-replay]').count(), 1, 'Replay belongs in the footer');
    await showPage();
    await assertShown();
    await page.waitForFunction(() => document.querySelectorAll('[data-agent-activity="pointing"]').length >= 3, null, { timeout: 3000 });
    assert(await page.locator('[data-agent-activity="pointing"]').evaluateAll(elements => new Set(elements.map(element => element.getAttribute('data-agent-point-target'))).size >= 3), 'Idle agents must point at different completed elements');
    assert(await page.locator('[data-agent-activity="pointing"]').evaluateAll(elements => {
      const targets = [...document.querySelectorAll('[data-agent-build]')].filter(element => !element.parentElement?.closest('[data-agent-build]'));
      return elements.every(element => !targets[Number(element.getAttribute('data-agent-point-target'))]?.closest('a[href], button, input, select, textarea, summary, [role="button"], [role="link"]'));
    }), 'Idle agents must not point at clickable targets');
    await assertHoverHidden(page.locator('.hero-copy .pill-link'));
    await assertHoverHidden(page.locator('.hero-copy .pill-link span'));
    await assertHoverHidden(page.locator('.photo-landscape img'));
    await assertHoverHidden(page.getByRole('link', { name: 'Profile', exact: true }));
    await assertHoverHidden(page.getByRole('searchbox'));
    await assertHoverHidden(page.getByRole('button', { name: 'Books', exact: true }));
    await assertHoverHidden(page.locator('[data-agent-replay]'));
    await page.locator('.hero .intro').hover();
    await page.waitForFunction(() => [...document.querySelectorAll('.agent-cursor')].some(element => !element.hidden && getComputedStyle(element).visibility === 'visible'), null, { timeout: 3000 });
    await page.mouse.move(650, 300);
    await page.waitForFunction(() => document.querySelectorAll('[data-agent-activity="following"]').length >= 3, null, { timeout: 3000 });
    for (const node of agentNodes) assert(await node.evaluate(element => element.isConnected), 'The agents that built the page must become the followers');
    const flockBefore = await page.locator('.agent-cursor').first().evaluate(element => element.style.transform);
    await page.mouse.move(450, 350);
    await page.waitForFunction(previous => document.querySelector('.agent-cursor')?.style.transform !== previous, flockBefore, { timeout: 3000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-agent-activity="following"]').length === 0 && document.querySelectorAll('[data-agent-activity="pointing"]').length >= 3, null, { timeout: 3000 });
    await page.locator('[data-agent-replay]').click();
    await waitForBuilding();
    await assertHoverHidden(page.getByRole('link', { name: 'Profile', exact: true }));
    assert(await page.locator('[data-agent-state="building"]').count() > 0, 'Hover suppression must let construction continue');
    await page.mouse.move(850, 350);
    assert.equal(await page.locator('[data-agent-activity="following"]').count(), 0, 'Replay must return all followers to construction');
    await page.waitForFunction(() => document.querySelector('h1')?.getAttribute('data-agent-state') === 'complete');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-agent-build]')].every(element => {
      const rect = element.getBoundingClientRect();
      return element.closest('[hidden]') || rect.bottom <= 0 || rect.top >= innerHeight * .92 || element.getAttribute('data-agent-state') === 'complete';
    }), null, { timeout: 6000 });
    await page.locator('h1').hover();
    await page.waitForFunction(() => document.querySelectorAll('[data-agent-activity="pointing"]').length >= 3, null, { timeout: 3000 });
    const firstCard = page.locator('.post-card').first();
    assert.equal(await firstCard.getAttribute('data-agent-state'), 'queued');
    await firstCard.scrollIntoViewIfNeeded();
    await page.mouse.move(900, 350);
    assert.equal(await page.locator('[data-agent-activity="following"]').count(), 0, 'New scroll reveals must interrupt ambient cursor behavior');
    await page.waitForFunction(() => document.querySelector('.post-card')?.getAttribute('data-agent-state') === 'complete');
    await page.locator('[data-agent-replay]').click();
    await waitForBuilding();
    await page.getByRole('button', { name: 'Pause motion', exact: true }).click();
    assert.equal(await page.locator('html').getAttribute('data-motion'), 'off');
    await assertShown();
    await page.mouse.move(700, 300);
    assert.equal(await page.locator('.agent-cursor:visible').count(), 0, 'Pause must hide all agents');
    assert(await page.locator('[data-agent-replay]').isDisabled());
    await page.reload();
    await page.waitForSelector('[data-agent-swarm]:not([hidden])', { state: 'attached' });
    await assertShown();
    await page.getByRole('button', { name: 'Resume motion', exact: true }).click();
    assert(await page.locator('[data-agent-replay]').isEnabled());
    await page.locator('[data-agent-replay]').click();
    await waitForBuilding();
    await page.locator('.hero-copy .pill-link').focus();
    assert.equal(await page.locator('.hero-copy .pill-link').getAttribute('data-agent-state'), 'complete', 'Keyboard focus must reveal its target immediately');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await assertShown();
    await page.mouse.move(850, 450);
    assert.equal(await page.locator('.agent-cursor:visible').count(), 0, 'Reduced motion must hide all agents');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(baseURL);
      await waitForBuilding();
      assert(await page.locator('[data-agent-state="building"]').count() <= 2, 'Mobile must cap concurrent agents at two');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Swarm must not overflow at ${width}px`);
      await showPage();
      await assertShown();
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    for (const route of ['/about/', '/resume/', '/contact/', '/404.html', ...articleRoutes]) {
      await page.goto(`${baseURL}${route}`);
      await waitForBuilding();
      assert.equal(await page.locator('[data-agent-swarm]').count(), 1, `${route} must install the swarm once`);
      assert.equal(await page.locator('.site-header nav a[data-agent-build]').count(), 3, `${route} must build every menu link`);
      assert.equal(await page.locator('.site-header > .wordmark[data-agent-build]').count(), 1, `${route} must build the logo`);
      assert(await page.locator('main [data-agent-build]').count() > 0, `${route} must build its content`);
      await page.getByRole('link', { name: 'Profile', exact: true }).hover();
      assert.equal(await page.getByRole('link', { name: 'Profile', exact: true }).getAttribute('data-agent-state'), 'complete', 'Hover must reveal the menu immediately');
      if (articleRoutes.includes(route)) {
        assert(await page.locator('.article .prose > [data-agent-build]').count() > 0, 'Article blocks must build individually');
        const lastBlock = page.locator('.article .prose > [data-agent-build]').last();
        await lastBlock.scrollIntoViewIfNeeded();
        await page.waitForFunction(() => {
          const blocks = document.querySelectorAll('.article .prose > [data-agent-build]');
          return blocks[blocks.length - 1]?.getAttribute('data-agent-state') === 'complete';
        }, null, { timeout: 6000 });
      }
      await showPage();
      await assertShown();
    }
    await page.goto(`${baseURL}/contact/`);
    await page.getByRole('link', { name: 'Profile', exact: true }).click();
    await page.waitForURL('**/about/');
    assert.equal(await page.locator('[data-agent-swarm]').count(), 1, 'Menu navigation must load the next page with one swarm');
    await waitForBuilding();
    assert(await page.locator('.site-header [data-agent-build]').evaluateAll(elements => elements.every(element => element.getAttribute('data-agent-state') === 'complete')), 'Internal navigation must keep the menu fully built');
    await page.locator('[data-agent-replay]').click();
    assert(await page.locator('.site-header [data-agent-build]').evaluateAll(elements => elements.some(element => element.getAttribute('data-agent-state') !== 'complete')), 'Explicit replay must rebuild the menu');
    assert.deepEqual(errors, [], 'Swarm interactions must not throw browser errors');
    console.log('Passed: five shared agents, construction before follow, persistent pointing, sitewide builds, menu navigation, article blocks, replay, pause persistence, keyboard focus, reduced motion, mobile concurrency.');
  } finally {
    await context.close();
  }
}
