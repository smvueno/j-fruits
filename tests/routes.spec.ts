import { test, expect } from '@playwright/test';

test.describe('routes', () => {
    test('game runs at /play/', async ({ page }) => {
        await page.goto('/play/');
        await expect(page.getByRole('button', { name: /play|start/i }).first()).toBeVisible({ timeout: 10_000 });
    });

    test('landing links to the game', async ({ page }) => {
        await page.goto('/');
        const link = page.getByRole('link', { name: /play now/i }).first();
        await expect(link).toHaveAttribute('href', 'play/');
    });

    test('manifest opens the game', async ({ request }) => {
        const res = await request.get('/manifest.json');
        const manifest = await res.json();
        expect(manifest.start_url).toBe('./play/');
        expect(manifest.scope).toBe('./');
    });

    test('service worker caches the game', async ({ request }) => {
        const res = await request.get('/sw.js');
        expect(await res.text()).toContain("'./play/'");
    });
});
