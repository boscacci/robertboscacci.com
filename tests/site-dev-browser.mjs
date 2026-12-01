import assert from 'node:assert/strict';
import { chromium } from 'playwright';

export async function smoke(baseURL, commit, measurementID = null) {
  const origin = new URL(baseURL).origin;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    // Verify initialization without creating synthetic analytics traffic from dev.
    await page.route(/googletagmanager\.com|google-analytics\.com/, route => route.fulfill({ body: '', contentType: 'text/javascript' }));
    for (const path of ['/', '/about/', '/blog/', '/projects/', '/tags/', '/tags/outdoors/', '/404.html']) {
      const response = await page.goto(new URL(`${path}?release=${commit}`, baseURL).href);
      assert.equal(response.status(), 200, path);
      assert.ok(await page.title(), path);
      await page.locator('main').waitFor();
      const stylesheet = page.locator('link[rel="stylesheet"][href*="/css/main.bundle."][integrity]');
      const styles = await stylesheet.evaluate(link => ({
        origin: new URL(link.href).origin,
        loaded: Boolean(link.sheet?.cssRules.length),
      }));
      assert.equal(styles.origin, origin, `${path} loads its stylesheet from the preview host`);
      assert.ok(styles.loaded, `${path} stylesheet rules are available to the browser`);
      const scriptOrigins = await page.locator('script[src][integrity]').evaluateAll(elements =>
        elements.map(script => new URL(script.src).origin));
      assert.ok(scriptOrigins.length > 0 && scriptOrigins.every(host => host === origin),
        `${path} loads its scripts from the preview host`);
      assert.equal(await page.locator('script[src*="googletagmanager.com/gtag/js"]').count(), measurementID ? 1 : 0, path);
      if (measurementID) {
        const configs = await page.evaluate(() => Array.from(window.dataLayer ?? [], call => Array.from(call)).filter(call => call[0] === 'config').map(call => call[1]));
        assert.deepEqual(configs, [measurementID], path);
      } else assert.match(await page.locator('meta[name="robots"]').getAttribute('content'), /noindex/);
      assert.match(response.headers()['x-robots-tag'], /noindex/);
      if (path === '/') await page.locator('nav a[href$="/tags/"]').waitFor();
      if (path === '/tags/') await page.locator('main h2 a[href$="/tags/outdoors/"]').waitFor();
      if (path === '/tags/outdoors/') await page.locator('main h3 a[href$="/blog/2025/rainier-backpacking/"]').waitFor();
    }
  } finally { await browser.close(); }
}
