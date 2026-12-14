import { test, expect } from '@playwright/test';

test.describe('J-FRUITS brand', () => {
    test('start screen shows J-FRUITS', async ({ page }) => {
        await page.goto('/');
        const h1 = page.getByRole('heading', { level: 1 });
        await expect(h1).toContainText('J');
        await expect(h1).toContainText('FRUITS');
        await expect(page.getByText('The squishy fruit merge game')).toBeVisible();
    });

    test('page text has no old name', async ({ page }) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(await page.content()).not.toMatch(/fruity fuse/i);
    });
});
