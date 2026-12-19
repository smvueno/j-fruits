import { test, expect, Page } from '@playwright/test';

// Tests services/playStats.ts through the Vite dev server: a mocked date, localStorage, sendBeacon and fetch.
// The dev server gets a fake Supabase URL (playwright.config.ts), so the Supabase calls are built but caught here.

// Records j-play beacons in __beacons and Supabase calls (their JSON bodies) in __rpc.
function mockNet() {
    (window as any).__beacons = [];
    (window as any).__rpc = [];
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (u: string) => { (window as any).__beacons.push(u); return true; } });
    const real = window.fetch.bind(window);
    window.fetch = ((u: any, o: any) => {
        if (!String(u).includes('/rest/v1/rpc/jfruits_count')) return real(u, o);
        (window as any).__rpc.push({ ...JSON.parse(o.body), keepalive: o.keepalive, apikey: !!o.headers.apikey });
        return Promise.resolve(new Response(null, { status: 204 }));
    }) as any;
}

async function run(page: Page, script: string) {
    await page.goto('/tests/harness/blank.html');
    return page.evaluate(async ([code, mock]) => {
        new Function(`(${mock})()`)();
        // @ts-ignore served by the Vite dev server
        const m = await import(/* @vite-ignore */ '/services/playStats.ts');
        const fn = new Function('m', 'localStorage', `return (async () => { ${code} })();`);
        await fn(m, localStorage);
        return (window as any).__beacons as string[];
    }, [script, mockNet.toString()] as const);
}
const rpc = (page: Page) => page.evaluate(() => (window as any).__rpc as any[]);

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
            localStorage.clear(); m.playStart(); m.playEnd({ score: 4321, timePlayed: 95999, maxTier: 6 });
        `);
        expect(out[1]).toBe(B + 'e=end&k=new&d=95&f=6&s=4321&a=0');
    });

    test('a merge after the last spawn raises maxTier (f), specials never count', async ({ page }) => {
        await page.goto('/tests/harness/blank.html');
        const r = await page.evaluate(async () => {
            // @ts-ignore served by the Vite dev server
            const { GameLogic } = await import(/* @vite-ignore */ '/services/GameLogic.ts');
            // @ts-ignore
            const { Particle } = await import(/* @vite-ignore */ '/types/GameObjects.ts');
            // @ts-ignore
            const { FRUIT_DEFS } = await import(/* @vite-ignore */ '/constants.ts');
            const noop = () => { };
            const engine: any = {
                stats: { bestCombo: 0, maxTier: 2, timePlayed: 0, reached: [] as number[] }, fruits: [], nextId: 1, settings: { hapticsEnabled: false },
                scoreController: { handleMerge: () => 10, getChainCount: () => 1 },
                onPointEvent: noop, onMaxFruit: () => { throw new Error('HUD must not be touched'); },
                removeParticle: noop, renderSystem: { createSprite: noop },
                effectSystem: { createMergeEffect: noop }, audio: { playMergeSound: noop },
            };
            const logic = new GameLogic(engine);
            (logic as any).applyShockwave = noop;
            const mk = (t: number) => new Particle(0, 0, FRUIT_DEFS[t], engine.nextId++);
            engine.stats.timePlayed = 61500;
            logic.merge(mk(5), mk(5));
            const afterMerge = engine.stats.maxTier;
            logic.merge(mk(3), mk(3));
            const afterSmaller = engine.stats.maxTier;
            logic.merge(mk(97), mk(2)); // rainbow + tier 2 -> tier 3, still below 6
            engine.stats.timePlayed = 90000;
            logic.merge(mk(6), mk(6));
            return { afterMerge, afterSmaller, final: engine.stats.maxTier, reached: { ...engine.stats.reached } };
        });
        // reached: seconds played when each tier first appeared; a smaller merge never moves it
        expect(r).toEqual({ afterMerge: 6, afterSmaller: 6, final: 7, reached: { 6: 61, 7: 90 } });
    });

    test('offline or missing sendBeacon never throws', async ({ page }) => {
        await page.goto('/tests/harness/blank.html');
        const r = await page.evaluate(async () => {
            Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: undefined });
            // @ts-ignore
            const m = await import(/* @vite-ignore */ '/services/playStats.ts');
            m.playStart(); m.playEnd({ score: 1, timePlayed: 1000 });
            return 'ok';
        });
        expect(r).toBe('ok');
    });

    test('personal best: first game counts only if score > 0, then only a higher score', async ({ page }) => {
        const out = await run(page, `
            localStorage.removeItem('jfruits.best');
            const r = [m.checkPersonalBest(0), m.checkPersonalBest(100), m.checkPersonalBest(100), m.checkPersonalBest(50), m.checkPersonalBest(101)];
            m.playStart(); m.playEnd({ score: 0, timePlayed: 0 });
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
        const out = await run(page, `localStorage.clear(); m.playStart(); m.playEnd({ score: 1, timePlayed: 1000, maxTier: 0 });`);
        expect(out).toEqual([B + 'e=start&k=new&a=1', B + 'e=end&k=new&d=1&f=0&s=1&a=1']);
        const ios = await run(page, `
            window.matchMedia = () => ({ matches: false });
            Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
            m.playStart();
        `);
        expect(ios[0]).toMatch(/&a=1$/);
    });

    test('f is clamped to 9 and omitted when unknown', async ({ page }) => {
        const out = await run(page, `m.playEnd({ score: 1, timePlayed: 1000, maxTier: 10 }); m.playEnd({ score: 1, timePlayed: 1000 });`);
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

    test('Supabase gets every signal with kind, game of the visit, app flag and time zone', async ({ page }) => {
        const out = await run(page, `
            localStorage.clear(); m.playStart();
            m.playEnd({ score: 4321, timePlayed: 95999, maxTier: 4, reached: [, 3, 20, , 70] });
            m.trackKofi('link'); m.trackShare('copied');
        `);
        expect(out.length).toBe(4); // j-play keeps getting the same four beacons
        const tz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
        expect(await rpc(page)).toEqual([
            { e: 'start', k: 'new', g: 1, a: 0, tz, keepalive: true, apikey: true },
            { e: 'end', x: 'over', d: 95, s: 4321, f: 4, t: [3, 20, -1, 70], k: 'new', g: 1, a: 0, tz, keepalive: true, apikey: true },
            { e: 'kofi', x: 'link', k: 'new', g: 1, a: 0, tz, keepalive: true, apikey: true },
            { e: 'share', x: 'copied', k: 'new', g: 1, a: 0, tz, keepalive: true, apikey: true },
        ]);
    });

    test('restart and give up: outcome on Supabase, j-play unchanged, game number caps at 3', async ({ page }) => {
        const out = await run(page, `
            localStorage.clear(); m.playStart();
            m.playEnd({ score: 10, timePlayed: 5000, maxTier: 1, reached: [, 2] }, true); m.playStart();
            m.playGiveUp(); m.playEnd({ score: 20, timePlayed: 9000, maxTier: 0 });
            m.playStart(); m.playEnd({ score: 30, timePlayed: 1000, maxTier: 0 });
            m.playStart();
        `);
        expect(out).toEqual([
            B + 'e=start&k=new&a=0', B + 'e=start&k=again&a=0', B + 'e=end&k=again&d=9&f=0&s=20&a=0',
            B + 'e=start&k=again&a=0', B + 'e=end&k=again&d=1&f=0&s=30&a=0', B + 'e=start&k=again&a=0',
        ]);
        const ends = (await rpc(page)).filter((r) => r.e === 'end').map((r) => [r.x, r.g, r.t]);
        expect(ends).toEqual([['restart', 1, [2]], ['gave_up', 2, []], ['over', 3, []]]);
        expect((await rpc(page)).at(-1)).toMatchObject({ e: 'start', g: 3 });
    });

    test('left and returned: once per hidden spell, only while a game runs, pagehide counts', async ({ page }) => {
        await run(page, `
            const vis = (v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: v }); document.dispatchEvent(new Event('visibilitychange')); };
            vis('hidden'); vis('visible');          // no game yet: nothing
            localStorage.clear(); m.playStart();
            vis('hidden'); vis('hidden'); vis('visible'); vis('visible');
            window.dispatchEvent(new Event('pagehide'));
            m.playEnd({ score: 1, timePlayed: 1000, maxTier: 0 });
            vis('hidden');                          // game over: nothing
        `);
        expect((await rpc(page)).map((r) => r.e)).toEqual(['start', 'left', 'returned', 'left', 'end']);
    });

    test('offline sends nothing; a failing or hanging server never throws or waits', async ({ page }) => {
        await page.goto('/tests/harness/blank.html');
        const r = await page.evaluate(async () => {
            // @ts-ignore
            const m = await import(/* @vite-ignore */ '/services/playStats.ts');
            let calls = 0;
            const rpcOnly = (u: any) => String(u).includes('jfruits_count'); // the app's own leaderboard calls don't count
            window.fetch = ((u: any) => { calls += +rpcOnly(u); return new Promise(() => { }); }) as any; // hangs forever
            const t0 = performance.now();
            m.playStart(); m.playEnd({ score: 1, timePlayed: 1000, maxTier: 2 });
            const hang = performance.now() - t0;
            window.fetch = ((u: any) => { calls += +rpcOnly(u); return Promise.reject(new TypeError('Failed to fetch')); }) as any;
            m.playStart();
            window.fetch = ((u: any) => { calls += +rpcOnly(u); throw new Error('boom'); }) as any;
            m.playStart();
            Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
            const before = calls;
            m.playStart(); m.trackKofi('link');
            await new Promise((res) => setTimeout(res, 50));
            return { hang: hang < 500, sentOnline: before, sentOffline: calls - before };
        });
        expect(r).toEqual({ hang: true, sentOnline: 4, sentOffline: 0 });
    });

    // Component level: the real GameOverScreen through the share-test harness.
    async function mountScreen(page: Page, pb: boolean, shareImpl: string) {
        await page.route('https://ko-fi.com/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
        await page.addInitScript((impl) => {
            (window as any).__beacons = [];
            Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: (u: string) => { (window as any).__beacons.push(u); return true; } });
            Object.defineProperty(navigator, 'share', { configurable: true, value: impl === 'none' ? undefined : (impl === 'ok' ? () => Promise.resolve() : () => Promise.reject(new DOMException('x', 'AbortError'))) });
        }, shareImpl);
        await page.goto('/tests/harness/blank.html');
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
