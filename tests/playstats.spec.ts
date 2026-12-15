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
        expect(out).toEqual([B + 'e=start&k=new&a=0', B + 'e=start&k=again&a=0', B + 'e=start&k=back&a=0']);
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
        expect(out).toEqual([B + 'e=start&k=back&b=8-30&a=0', B + 'e=start&k=again&a=0']);
        expect(await page.evaluate(() => localStorage.getItem('jfruits.lastPlayed'))).toBe('2026-06-10');
    });

    test('end sends kind, whole seconds and score', async ({ page }) => {
        const out = await run(page, `
            localStorage.clear(); m.playStart(); m.playEnd(4321, 95999, 6);
        `);
        expect(out[1]).toBe(B + 'e=end&k=new&d=95&f=6&s=4321&a=0');
    });

    test('a merge after the last spawn raises maxTier (f), specials never count', async ({ page }) => {
        await page.goto('/play/');
        const r = await page.evaluate(async () => {
            // @ts-ignore served by the Vite dev server
            const { GameLogic } = await import(/* @vite-ignore */ '/services/GameLogic.ts');
            // @ts-ignore
            const { Particle } = await import(/* @vite-ignore */ '/types/GameObjects.ts');
            // @ts-ignore
            const { FRUIT_DEFS } = await import(/* @vite-ignore */ '/constants.ts');
            const noop = () => { };
            const engine: any = {
                stats: { bestCombo: 0, maxTier: 2 }, fruits: [], nextId: 1, settings: { hapticsEnabled: false },
                scoreController: { handleMerge: () => 10, getChainCount: () => 1 },
                onPointEvent: noop, onMaxFruit: () => { throw new Error('HUD must not be touched'); },
                removeParticle: noop, renderSystem: { createSprite: noop },
                effectSystem: { createMergeEffect: noop }, audio: { playMergeSound: noop },
            };
            const logic = new GameLogic(engine);
            (logic as any).applyShockwave = noop;
            const mk = (t: number) => new Particle(0, 0, FRUIT_DEFS[t], engine.nextId++);
            logic.merge(mk(5), mk(5));
            const afterMerge = engine.stats.maxTier;
            logic.merge(mk(3), mk(3));
            const afterSmaller = engine.stats.maxTier;
            logic.merge(mk(97), mk(2)); // rainbow + tier 2 -> tier 3, still below 6
            return { afterMerge, afterSmaller, final: engine.stats.maxTier };
        });
        expect(r).toEqual({ afterMerge: 6, afterSmaller: 6, final: 6 });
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

    test('b buckets: 1, 5, 20, 40 days ago', async ({ page }) => {
        const out = await run(page, `
            const p = (n) => String(n).padStart(2, '0');
            const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
            for (const n of [1, 5, 20, 40]) {
                localStorage.setItem('jfruits.firstPlayed', ago(n)); localStorage.setItem('jfruits.lastPlayed', ago(n));
                m.playStart();
            }
        `);
        expect(out).toEqual([
            B + 'e=start&k=back&b=1&a=0', B + 'e=start&k=back&b=2-7&a=0',
            B + 'e=start&k=back&b=8-30&a=0', B + 'e=start&k=back&b=31+&a=0',
        ]);
    });

    test('a is 1 in standalone display mode, and via navigator.standalone', async ({ page }) => {
        await page.addInitScript(() => {
            const real = window.matchMedia.bind(window);
            window.matchMedia = ((q: string) => q.includes('standalone') ? ({ matches: true, media: q } as any) : real(q)) as any;
        });
        const out = await run(page, `localStorage.clear(); m.playStart(); m.playEnd(1, 1000, 0);`);
        expect(out).toEqual([B + 'e=start&k=new&a=1', B + 'e=end&k=new&d=1&f=0&s=1&a=1']);
        const ios = await run(page, `
            window.matchMedia = () => ({ matches: false });
            Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
            m.playStart();
        `);
        expect(ios[0]).toMatch(/&a=1$/);
    });

    test('f is clamped to 9 and omitted when unknown', async ({ page }) => {
        const out = await run(page, `m.playEnd(1, 1000, 10); m.playEnd(1, 1000);`);
        expect(out[0]).toContain('&f=9&');
        expect(out[1]).not.toContain('f=');
    });

    test('kofi and share beacons carry the kind', async ({ page }) => {
        const out = await run(page, `
            localStorage.clear(); m.playStart();
            m.trackKofi('record'); m.trackKofi('link'); m.trackShare('shared'); m.trackShare('copied');
        `);
        expect(out.slice(1)).toEqual([
            B + 'e=kofi&k=new&x=record&a=0', B + 'e=kofi&k=new&x=link&a=0',
            B + 'e=share&k=new&x=shared&a=0', B + 'e=share&k=new&x=copied&a=0',
        ]);
    });

    // Component level: the real GameOverScreen through the share-test harness.
    async function mountScreen(page: Page, pb: boolean, shareImpl: string) {
        await page.route('https://ko-fi.com/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
        await page.addInitScript((impl) => {
            (window as any).__beacons = [];
            Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (u: string) => { (window as any).__beacons.push(u); return true; } });
            Object.defineProperty(navigator, 'share', { configurable: true, value: impl === 'none' ? undefined : (impl === 'ok' ? () => Promise.resolve() : () => Promise.reject(new DOMException('x', 'AbortError'))) });
        }, shareImpl);
        await page.goto('/play/');
        await page.evaluate(async (pbest) => {
            // @ts-ignore
            const m = await import(/* @vite-ignore */ '/tests/harness/mountGameOver.tsx');
            m.mountGameOver(500, [], false, pbest);
        }, pb);
        await expect(page.getByText('GAME OVER')).toBeVisible();
    }
    const beacons = (page: Page) => page.evaluate(() => (window as any).__beacons as string[]);

    test('share: shared, copied, and cancelled sends nothing', async ({ page, context }) => {
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await mountScreen(page, false, 'ok');
        await page.getByRole('button', { name: /share my score/i }).click();
        await expect.poll(() => beacons(page)).toEqual([B + 'e=share&k=new&x=shared&a=0']);

        const p2 = await context.newPage();
        await p2.route('https://ko-fi.com/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
        await mountScreen(p2, false, 'cancel');
        await p2.getByRole('button', { name: /share my score/i }).click();
        await p2.waitForTimeout(400);
        expect(await beacons(p2)).toEqual([]);

        const p3 = await context.newPage();
        await mountScreen(p3, false, 'none');
        await p3.getByRole('button', { name: /share my score/i }).click();
        await expect.poll(() => beacons(p3)).toEqual([B + 'e=share&k=new&x=copied&a=0']);
    });

    test('kofi: small link on a normal game over, card button on a record', async ({ page, context }) => {
        await mountScreen(page, false, 'none');
        await page.getByRole('link', { name: /tip jens a coffee/i }).click();
        await expect.poll(() => beacons(page)).toEqual([B + 'e=kofi&k=new&x=link&a=0']);

        const p2 = await context.newPage();
        await mountScreen(p2, true, 'none');
        await p2.getByRole('link', { name: /tip on ko-fi/i }).click();
        await expect.poll(() => beacons(p2)).toEqual([B + 'e=kofi&k=new&x=record&a=0']);
    });
});
