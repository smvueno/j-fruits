import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './tests',
    timeout: 30_000,
    retries: 0,
    use: {
        baseURL: 'http://localhost:5100',
        headless: true,
    },
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                launchOptions: {
                    args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
                },
            },
        },
    ],
    webServer: {
        command: 'npx vite --port 5100',
        url: 'http://localhost:5100',
        reuseExistingServer: true,
        timeout: 60_000,
        // Fake Supabase project: play stats build their calls, tests catch them (nothing leaves the machine).
        env: { VITE_SUPABASE_URL: 'https://stats-test.supabase.co', VITE_SUPABASE_ANON_KEY: 'test-anon-key' },
    },
});
