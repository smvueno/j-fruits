import { test, expect } from '@playwright/test';

test.describe('landing page', () => {
    test('shows the J-FRUITS wordmark', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1 })).toContainText('J-FRUITS');
    });

    test('is the landing page, not the game', async ({ page }) => {
        await page.goto('/');
        await page.waitForLoadState('networkidle');
        await expect(page.getByRole('heading', { level: 1 })).toContainText('J-FRUITS');
        // The game's start screen has a PLAY button and a #root; the landing page has neither.
        await expect(page.getByRole('button', { name: /^\s*play\s*$/i })).toHaveCount(0);
        await expect(page.locator('#root')).toHaveCount(0);
    });

    test('has at least two Play now links into the game', async ({ page }) => {
        await page.goto('/');
        const links = page.getByRole('link', { name: /play now/i });
        expect(await links.count()).toBeGreaterThanOrEqual(2);
        await expect(links.first()).toHaveAttribute('href', 'play/');
    });

    test('every JSON-LD block parses and one is a VideoGame', async ({ page }) => {
        await page.goto('/');
        const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
        expect(blocks.length).toBeGreaterThan(0);
        const types = blocks.map((b) => JSON.parse(b)['@type']);
        expect(types).toContain('VideoGame');
        expect(types).toContain('Person');
        expect(types).toContain('FAQPage');
    });

    test('FAQ JSON-LD matches the visible FAQ', async ({ page }) => {
        await page.goto('/');
        const visible = (await page.locator('#faq summary').allTextContents()).map((s) => s.trim());
        expect(visible.length).toBeGreaterThanOrEqual(5);
        const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
        const faq = blocks.map((b) => JSON.parse(b)).find((b) => b['@type'] === 'FAQPage');
        expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(visible);
    });

    test('shows the licence table', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Free to use. Not free to sell.' })).toBeVisible();
        await expect(page.getByRole('cell', { name: 'Needs a deal' }).first()).toBeVisible();
    });

    test('raw HTML has no plain email address', async ({ request }) => {
        const res = await request.get('/');
        expect(res.status()).toBe(200);
        expect(await res.text()).not.toContain('jens@harudigi.com');
    });

    test('deal button gets its mailto link from the script', async ({ page }) => {
        await page.goto('/');
        const deal = page.locator('a[data-mail]').first();
        await expect(deal).toHaveAttribute('href', /^mailto:jens@harudigi\.com/);
    });

    test('tip button goes to Ko-fi', async ({ page }) => {
        await page.goto('/');
        await expect(page.locator('a[href="https://ko-fi.com/jensmadsen"]').first()).toBeVisible();
    });

    test('robots.txt allows AI crawlers', async ({ request }) => {
        const res = await request.get('/robots.txt');
        expect(res.status()).toBe(200);
        expect(await res.text()).toContain('ClaudeBot');
    });

    test('sitemap.xml lists the landing page and the game', async ({ request }) => {
        const res = await request.get('/sitemap.xml');
        expect(res.status()).toBe(200);
        const body = await res.text();
        expect(body).toContain('<urlset');
        expect(body).toContain('https://smvueno.github.io/j-fruits/play/');
    });

    test('llms.txt describes the game', async ({ request }) => {
        const res = await request.get('/llms.txt');
        expect(res.status()).toBe(200);
        const body = await res.text();
        expect(body).toContain('# J-FRUITS');
        expect(body).toContain('https://smvueno.github.io/j-fruits/play/');
    });
});

test.describe('landing page without JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('Play now is a plain link to the game', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('link', { name: /play now/i }).first()).toHaveAttribute('href', 'play/');
    });

    test('deal button falls back to the FAQ', async ({ page }) => {
        await page.goto('/');
        await expect(page.locator('a[data-mail]').first()).toHaveAttribute('href', '#faq');
    });
});

test.describe('landing page on a phone', () => {
    test.use({ viewport: { width: 375, height: 812 } });

    test('Play now is visible without scrolling', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('link', { name: /play now/i }).first()).toBeInViewport({ ratio: 1 });
    });
});

test.describe('social and search meta', () => {
    for (const path of ['/', '/play/']) {
        test(`og:image on ${path} is an absolute https URL`, async ({ page }) => {
            await page.goto(path);
            const og = await page.locator('meta[property="og:image"]').getAttribute('content');
            expect(og).toMatch(/^https:\/\//);
        });
    }

    test('/play/ has og:image and a meta description', async ({ page }) => {
        await page.goto('/play/');
        await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
        const desc = await page.locator('meta[name="description"]').getAttribute('content');
        expect((desc ?? '').length).toBeGreaterThan(40);
    });
});
