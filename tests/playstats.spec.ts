import { test, expect, Page } from '@playwright/test';

// Tests services/playStats.ts through the Vite dev server: a mocked date, localStorage and sendBeacon.

test.use({ serviceWorkers: 'block' });

async function run(page: Page, script: string) {
    await page.goto('/play/');
    return page.evaluate(async (code) => {
        (window as any).__beacons = [];
        Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (u: string) => { (window as any).__beacons.push(u); return true; } });
        // @ts-ignore served by the Vite dev server
        const m = await import(/* @vite-ignore */ '/services/playStats.ts');
        const fn = new Function('m', 'localStorage', `return (async () => { ${code} })();`);
        await fn(m, localStorage);
        return (window as any).__beacons as string[];
    }, script);
}

const B = 'https://j-play.smvueno.workers.dev/p?';

test.describe('play stats', () => {
    test('kind: new, then again the same day, then back on another day', async ({ page }) => {
        const out = await run(page, `
            localStorage.removeItem('jfruits.firstPlayed'); localStorage.removeItem('jfruits.lastPlayed');
            m.playStart(); m.playStart();
            localStorage.setItem('jfruits.lastPlayed', '2000-01-01');
            m.playStart();
        `);
        expect(out).toEqual([B + 'e=start&k=new', B + 'e=start&k=again', B + 'e=start&k=back']);
        const stored = await page.evaluate(() => [localStorage.getItem('jfruits.firstPlayed'), localStorage.getItem('jfruits.lastPlayed')]);
        expect(stored[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(stored[1]).toBe(stored[0]);
    });

    test('mocked date: yesterday counts as back', async ({ page }) => {
        await page.addInitScript(() => {
            const RealDate = Date;
            const fixed = new RealDate(2026, 5, 10, 12, 0, 0).getTime();
            // @ts-ignore
            window.Date = class extends RealDate { constructor(...a: any[]) { if (a.length) super(...(a as [any])); else super(fixed); } static now() { return fixed; } };
        });
        const out = await run(page, `
            localStorage.setItem('jfruits.firstPlayed', '2026-06-01'); localStorage.setItem('jfruits.lastPlayed', '2026-06-09');
            m.playStart();
            localStorage.setItem('jfruits.lastPlayed', '2026-06-10');
            m.playStart();
        `);
        expect(out).toEqual([B + 'e=start&k=back', B + 'e=start&k=again']);
        expect(await page.evaluate(() => localStorage.getItem('jfruits.lastPlayed'))).toBe('2026-06-10');
    });

    test('end sends kind, whole seconds and score', async ({ page }) => {
        const out = await run(page, `
            localStorage.clear(); m.playStart(); m.playEnd(4321, 95999);
        `);
        expect(out[1]).toBe(B + 'e=end&k=new&d=95&s=4321');
    });

    test('offline or missing sendBeacon never throws', async ({ page }) => {
        await page.goto('/play/');
        const r = await page.evaluate(async () => {
            Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: undefined });
            // @ts-ignore
            const m = await import(/* @vite-ignore */ '/services/playStats.ts');
            m.playStart(); m.playEnd(1, 1000);
            return 'ok';
        });
        expect(r).toBe('ok');
    });

    test('personal best: first game counts only if score > 0, then only a higher score', async ({ page }) => {
        const out = await run(page, `
            localStorage.removeItem('jfruits.best');
            const r = [m.checkPersonalBest(0), m.checkPersonalBest(100), m.checkPersonalBest(100), m.checkPersonalBest(50), m.checkPersonalBest(101)];
            m.playStart(); m.playEnd(0, 0);
            window.__r = r;
        `);
        expect(await page.evaluate(() => (window as any).__r)).toEqual([false, true, false, false, true]);
        expect(await page.evaluate(() => localStorage.getItem('jfruits.best'))).toBe('101');
        expect(out.length).toBe(2);
    });
});
