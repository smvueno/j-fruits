import { defineConfig, devices } from '@playwright/test';

// Fake Supabase project: play stats build their calls, tests catch them (nothing leaves the machine).
const env = { VITE_SUPABASE_URL: 'https://stats-test.supabase.co', VITE_SUPABASE_ANON_KEY: 'test-anon-key' };
const DEV = 'http://localhost:5100';     // Vite dev server: only for tests that import source files
const BUILT = 'http://localhost:5102';   // the built game (vite preview): what players get, faster and steadier
const DEV_ONLY = /(playstats|share)\.spec\.ts/;
// Benchmarks: not in the default run (slow, FPS depends on machine load). Run with --project=bench.
// They use the dev server: their FPS limits were set there. The built game is just as slow on main
// (headless software WebGL, ~2-5 vs ~50 FPS), so that is the renderer, not our code.
const BENCH = /benchmark\.spec\.ts/;
const VISUAL = /visual-regression\.spec\.ts/;
// Set here so the worker processes (which get other arguments) see the same project list.
if (process.argv.some((a) => a.includes('visual'))) process.env.PW_VISUAL = '1';
if (process.argv.some((a) => a.includes('bench'))) process.env.PW_BENCH = '1';

// Service workers off (fewer downloads per test); offline.spec.ts turns them on for itself.
const chrome = {
    ...devices['Desktop Chrome'],
    serviceWorkers: 'block' as const,
    launchOptions: { args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] },
};

export default defineConfig({
    testDir: './tests',
    timeout: 30_000,
    retries: 0,
    fullyParallel: true,
    workers: 2, // 4 timed out WebGL tests on this shared 4-core box; try --workers=4 when it is idle
    use: { headless: true },
    projects: [
        { name: 'chromium', testIgnore: [DEV_ONLY, VISUAL, BENCH], use: { ...chrome, baseURL: BUILT } },
        { name: 'dev', testMatch: DEV_ONLY, use: { ...chrome, baseURL: DEV } },
        // Screenshot baselines: not in the default run. Run with --project=visual.
        ...(process.env.PW_VISUAL
            ? [{ name: 'visual', testMatch: VISUAL, use: { ...chrome, baseURL: DEV } }] : []),
        ...(process.env.PW_BENCH
            ? [{ name: 'bench', testMatch: BENCH, use: { ...chrome, baseURL: DEV } }] : []),
    ],
    webServer: [
        { command: 'npx vite --port 5100', url: DEV, reuseExistingServer: true, timeout: 60_000, env },
        {
            // Built fresh every run; offline.spec.ts serves this same dist folder on its own port.
            command: 'npx vite build && npx vite preview --port 5102 --strictPort',
            url: `${BUILT}/play/`, reuseExistingServer: false, timeout: 120_000, env: { ...env, VITE_BASE_PATH: '/' },
        },
    ],
});
