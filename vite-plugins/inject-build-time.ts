import fs from 'fs';
import path from 'path';
import { Plugin } from 'vite';
import { fileURLToPath } from 'url';

// Define __dirname for ES modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Not precached: landing-page videos and share image, text files.
const SKIP = /(^sw\.js|\.(mp4|webm|txt|map)|og-image\.png)$/;

const listFiles = (dir: string, base = dir): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p).split(path.sep).join('/')];
    });

/**
 * Vite plugin to inject build timestamp into service worker
 * Replaces {{BUILD_TIME}} with actual timestamp, and [/* PRECACHE *\/] with every built file
 */
export function injectBuildTime(): Plugin {
    return {
        name: 'inject-build-time',
        apply: 'build',
        closeBundle() {
            const buildTime = Date.now().toString();
            const swPath = path.resolve(__dirname, '../dist/sw.js');

            if (fs.existsSync(swPath)) {
                let content = fs.readFileSync(swPath, 'utf-8');
                content = content.replace(/\{\{BUILD_TIME\}\}/g, buildTime);
                const files = listFiles(path.dirname(swPath)).filter((f) => !SKIP.test(f)).sort().map((f) => `./${f}`);
                content = content.replace('[/* PRECACHE */]', JSON.stringify(files));
                fs.writeFileSync(swPath, content, 'utf-8');
                console.log(`✅ Injected build time ${buildTime} into service worker`);
            } else {
                console.warn('⚠️  Service worker not found at:', swPath);
            }
        }
    };
}
