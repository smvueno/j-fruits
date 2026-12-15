import { test, expect, Page } from '@playwright/test';

// Headless Chromium cannot start the PixiJS game, so game over cannot be reached by playing.
// These tests mount the real GameOverScreen component through tests/harness/mountGameOver.tsx.

test.use({ serviceWorkers: 'block' });

const URL = 'https://smvueno.github.io/j-fruits/play/';

async function mount(page: Page, score: number, board: { name: string; score: number }[], isNewHigh = true, isPersonalBest = false) {
    await page.goto('/play/');
    await page.evaluate(async ([s, b, h, pb]) => {
        // @ts-ignore served by the Vite dev server
        const m = await import(/* @vite-ignore */ '/tests/harness/mountGameOver.tsx');
        m.mountGameOver(s as number, b as any, h as boolean, pb as boolean);
    }, [score, board, isNewHigh, isPersonalBest] as const);
    await expect(page.getByText('GAME OVER')).toBeVisible();
}

test.describe('Game over: share and Ko-fi', () => {
    test('share button copies score text and url when share is missing', async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
        await mount(page, 12345, []);
        const btn = page.getByRole('button', { name: /share my score/i });
        await expect(btn).toBeVisible();
        await btn.click();
        await expect(page.getByRole('button', { name: /copied!/i })).toBeVisible();
        const clip = await page.evaluate(() => navigator.clipboard.readText());
        expect(clip).toBe(`I scored 12,345 in J-FRUITS 🍉 Can you beat it? ${URL}`);
    });

    test('native share gets score and url; cancelling does not copy', async ({ page }) => {
        await page.addInitScript(() => {
            (window as any).__shared = [];
            Object.defineProperty(navigator, 'share', {
                configurable: true,
                value: (d: any) => { (window as any).__shared.push(d); return Promise.reject(new DOMException('x', 'AbortError')); },
            });
        });
        await mount(page, 1234567, []);
        await page.getByRole('button', { name: /share my score/i }).click();
        await page.waitForTimeout(300);
        const shared = await page.evaluate(() => (window as any).__shared);
        expect(shared).toHaveLength(1);
        expect(shared[0].url).toBe(URL);
        expect(shared[0].text).toBe('I scored 1,234,567 in J-FRUITS 🍉 Can you beat it?');
        await expect(page.getByRole('button', { name: /copied!/i })).toHaveCount(0);
    });

    test('share failure (not cancel) falls back to the clipboard', async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'share', { configurable: true, value: () => Promise.reject(new DOMException('x', 'NotAllowedError')) });
        });
        await mount(page, 800, []);
        await page.getByRole('button', { name: /share my score/i }).click();
        await expect(page.getByRole('button', { name: /copied!/i })).toBeVisible();
        expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(URL);
    });

    test('Ko-fi card shows on a personal best, with one Ko-fi ask', async ({ page }) => {
        await mount(page, 5000, [{ name: 'AAA', score: 100 }], true, true);
        await expect(page.getByTestId('kofi-record-card')).toBeVisible();
        const link = page.locator('a[href="https://ko-fi.com/jensmadsen"]');
        await expect(link).toHaveCount(1);
        await expect(link).toHaveAttribute('target', '_blank');
        await expect(link).toHaveAttribute('rel', /noopener/);
        await expect(page.getByRole('button', { name: /play again/i })).toBeVisible();
    });

    test('normal game over keeps only the small Ko-fi link', async ({ page }) => {
        await mount(page, 5000, [{ name: 'TOP', score: 999999 }], true, false);
        await expect(page.getByTestId('kofi-record-card')).toHaveCount(0);
        await expect(page.locator('a[href="https://ko-fi.com/jensmadsen"]')).toHaveCount(1);
        await expect(page.getByText(/Tip Jens a coffee/)).toBeVisible();
    });

    test('world #1 without a personal best shows no card', async ({ page }) => {
        await mount(page, 5000, [{ name: 'AAA', score: 100 }], true, false);
        await expect(page.getByTestId('kofi-record-card')).toHaveCount(0);
        await expect(page.locator('a[href="https://ko-fi.com/jensmadsen"]')).toHaveCount(1);
    });

    test('personal best far below the world #1 shows the card', async ({ page }) => {
        await mount(page, 300, [{ name: 'TOP', score: 999999 }], false, true);
        await expect(page.getByTestId('kofi-record-card')).toBeVisible();
        await expect(page.locator('a[href="https://ko-fi.com/jensmadsen"]')).toHaveCount(1);
    });

    test('score 0 never shows the card', async ({ page }) => {
        await mount(page, 0, [], false, true);
        await expect(page.getByTestId('kofi-record-card')).toHaveCount(0);
    });
});
