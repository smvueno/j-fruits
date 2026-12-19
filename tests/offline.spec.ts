import { test, expect, Page, BrowserContext } from '@playwright/test';
import { spawn, ChildProcess } from 'child_process';
import { createServer } from 'net';

// The real build (service worker on), served by `vite preview`. Proves the game works with no network at all,
// and that a failing or hanging leaderboard / play-stats server never stops it. Each test starts and stops its
// own server (one port per worker) on the dist folder that playwright.config.ts builds before the run.
// Serial: these run the real game with a service worker and fail when several share a busy machine.

test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.use({ serviceWorkers: 'allow' });

const PORT = 5110 + Number(process.env.TEST_WORKER_INDEX ?? 0);
const PLAY = `http://localhost:${PORT}/play/`;
let server: ChildProcess | null = null;

const serve = async () => {
    server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
    for (let i = 0; i < 100; i++) {
        try { if ((await fetch(PLAY)).ok) return; } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('preview server did not start');
};
const stop = () => { if (server?.pid) { try { process.kill(-server.pid); } catch { /* gone */ } } server = null; };

test.afterEach(stop);

// First visit: wait until the service worker controls the page and has finished caching.
async function firstVisit(page: Page) {
    await page.goto(PLAY);
    await page.waitForFunction(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return !!reg?.active && !reg.installing && !!navigator.serviceWorker.controller;
    }, null, { timeout: 30_000 });
    await page.waitForTimeout(1500); // let a reload or late caching settle
    return page.evaluate(async () => {
        const out: string[] = [];
        for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname);
        return out.sort();
    });
}

async function playABit(page: Page) {
    await page.getByRole('button', { name: /play|start/i }).first().click();
    const canvas = page.locator('canvas').first();
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(800);
    const box = (await canvas.boundingBox())!;
    for (let i = 0; i < 6; i++) {
        await page.mouse.click(box.x + box.width * (0.3 + 0.08 * i), box.y + box.height * 0.3);
        await page.waitForTimeout(250);
    }
    await expect(canvas).toBeVisible();
    await expect(page.getByText('SCORE')).toBeVisible();
}

test('offline: after one online visit the game opens and plays with the network gone', async ({ context, page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let loads = 0;
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads++; });
    await serve();
    const cached = await firstVisit(page);
    expect(loads).toBe(1); // the first visit is never reloaded under the player
    expect(cached).toEqual(expect.arrayContaining(['/play/', '/manifest.json', '/pwa-192x192.png', '/img/jens.png']));
    expect(cached.filter((f) => f.endsWith('.js')).length).toBeGreaterThanOrEqual(8); // game + every Pixi chunk
    console.log(`cached after first visit (${cached.length}):\n  ${cached.join('\n  ')}`);
    stop(); // the server is really gone ...
    await context.setOffline(true); // ... and so is the network
    await page.reload();
    await playABit(page);
    expect(errors).toEqual([]);
});

test('a page server that never answers: after one online visit the game still opens from the cache within 4 s', async ({ page }) => {
    await serve();
    await firstVisit(page);
    stop();
    const sockets: any[] = [];
    const hang = createServer((s) => sockets.push(s)).listen(PORT); // accepts, never answers
    try {
        const t0 = Date.now();
        await page.reload({ waitUntil: 'commit', timeout: 10_000 });
        await expect(page.getByRole('button', { name: /play|start/i }).first()).toBeVisible({ timeout: 10_000 });
        const secs = (Date.now() - t0) / 1000;
        console.log(`opened from cache in ${secs.toFixed(1)} s`);
        expect(secs).toBeLessThan(4.5); // 3 s wait for the network, then the cache; before: hung forever
        await playABit(page);
    } finally {
        sockets.forEach((s) => s.destroy());
        hang.close();
    }
});

for (const mode of ['fail', 'hang'] as const) {
    test(`servers ${mode}: the game plays, pauses, restarts and ends normally`, async ({ context, page }) => {
        const rpc: any[] = [];
        const block = (route: any) => (mode === 'fail' ? route.abort() : undefined); // hang: never answer
        await context.route('https://stats-test.supabase.co/**', (route) => {
            if (route.request().url().includes('/rpc/jfruits_count')) rpc.push(route.request().postDataJSON());
            return block(route);
        });
        await context.route('https://j-play.smvueno.workers.dev/**', block);
        await serve();
        await firstVisit(page);
        await page.evaluate(() => localStorage.clear());
        await page.reload();
        await playABit(page);

        await page.getByRole('button', { name: /pause game/i }).click();
        await page.getByRole('button', { name: /restart/i }).click();
        await page.waitForTimeout(500);
        await page.getByRole('button', { name: /pause game/i }).click();
        await page.getByRole('button', { name: /end game/i }).click();
        const t0 = Date.now();
        await expect(page.getByText('GAME OVER')).toBeVisible();
        expect(Date.now() - t0).toBeLessThan(1000); // no waiting on servers (it takes ~30 ms)

        await expect.poll(() => rpc.map((r) => [r.e, r.x, r.g])).toEqual([
            ['start', undefined, 1], ['end', 'restart', 1], ['start', undefined, 2], ['end', 'gave_up', 2],
        ]);
    });
}

test('a leaderboard server that never answers: each request gives up after 8 s instead of hanging forever', async ({ page, context }) => {
    await context.route('https://stats-test.supabase.co/**', () => { }); // hang
    await page.goto('http://localhost:5100/play/'); // the dev server: this test imports a source file
    const r = await page.evaluate(async () => {
        // @ts-ignore served by the Vite dev server
        const { submitScore } = await import(/* @vite-ignore */ '/services/leaderboardService.ts');
        const t0 = performance.now();
        const ok = await submitScore({ name: 'T', score: 1, timePlayed: 1000, maxTier: 0, date: new Date().toISOString() });
        return { ok, secs: Math.round((performance.now() - t0) / 1000) };
    });
    expect(r.ok).toBe(false);
    expect(r.secs).toBeLessThanOrEqual(17); // two requests (exists check + insert); before: never returned
});

test('leaderboard server hangs: a score is saved on the device and shown at once, the upload queues in the background', async ({ context, page }) => {
    await context.route('https://stats-test.supabase.co/**', () => { }); // hang
    await serve();
    await firstVisit(page);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await playABit(page);
    await page.getByRole('button', { name: /pause game/i }).click();
    await page.getByRole('button', { name: /end game/i }).click();
    await expect(page.getByText('GAME OVER')).toBeVisible();
    await page.getByPlaceholder('Player 1').fill('Slow');
    await page.getByRole('button', { name: 'SAVE' }).click();
    const t0 = Date.now();
    await expect(page.getByText('Slow')).toBeVisible();
    expect(Date.now() - t0).toBeLessThan(1000); // before: waited up to 16 s for the server
    const saved = await page.evaluate(() => Object.values(localStorage).filter((v) => v.startsWith('{')).map((v) => JSON.parse(v)).find((d) => d.leaderboard));
    expect(saved.leaderboard.map((e: any) => e.name)).toEqual(['Slow']);
    expect(saved.pendingScores.map((e: any) => e.name)).toEqual(['Slow']); // queued until the server answers
});

test('the service worker caches no Supabase answers (leaderboard reads, duplicate checks, uploads)', async ({ context, page }) => {
    const seen: string[] = [];
    await context.route('https://stats-test.supabase.co/**', (route) => {
        seen.push(route.request().method());
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[]' });
    });
    await serve();
    await firstVisit(page);
    await page.evaluate(async () => {
        const base = 'https://stats-test.supabase.co/rest/v1/leaderboard';
        await fetch(`${base}?select=*&order=score.desc&limit=100`);
        await fetch(`${base}?select=id&created_at=eq.2026-01-01`);
        await fetch(base, { method: 'POST', body: '{}' });
    });
    expect(seen).toEqual(expect.arrayContaining(['GET', 'POST']));
    await page.waitForTimeout(500); // a cache write would land by now
    const cached = await page.evaluate(async () => {
        const out: string[] = [];
        for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(r.url);
        return out.filter((u) => u.includes('supabase.co'));
    });
    expect(cached).toEqual([]);
});
