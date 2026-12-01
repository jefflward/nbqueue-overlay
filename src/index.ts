import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const srcDir = path.dirname(fileURLToPath(import.meta.url));

// Optional config file, looked up in the project root and in src/. Variables already
// set in the real environment take precedence over the file.
for (const envFile of [path.join(srcDir, '..', '.env.local'), path.join(srcDir, '.env.local')]) {
    try {
        process.loadEnvFile(envFile);
    } catch {
        // File not present here; try the next location.
    }
}

// The full queue URL that the Nightbot command `!q list` gives you,
// e.g. https://nbq.gerhard.dev/<your-id>. Using the whole URL (not just the id)
// keeps this working if the maintainer changes the format.
function readQueueUrl(): URL {
    const raw = process.env.QUEUE_URL;

    if (!raw) {
        console.error('QUEUE_URL is not set. Run `!q list` in chat and set QUEUE_URL to the URL it gives you.');
        process.exit(1);
    }

    let url: URL;

    try {
        url = new URL(raw);
    } catch {
        console.error('QUEUE_URL is not a valid URL.');
        process.exit(1);
    }

    if (url.protocol !== 'https:') {
        console.error('QUEUE_URL must start with https://');
        process.exit(1);
    }

    return url;
}

const queueUrl = readQueueUrl();

const app = express();

const overlayTag = '<link rel="stylesheet" href="/overlay/overlay.css">';

// OBS keeps the page loaded, so /overlay/refresh.js polls for queue changes
// and swaps the list in place (no reload, no flicker).
const refreshSeconds = 15;
const refreshScriptTag = `<script src="/overlay/refresh.js" data-seconds="${refreshSeconds}" defer></script>`;

// Only used on the error page, which has no list to patch: a full reload is fine there.
const errorRefreshTag = `<meta http-equiv="refresh" content="${refreshSeconds}">`;

// The upstream can take ~7s to respond, so allow plenty of headroom.
const upstreamTimeoutMs = 20_000;

// Last successfully fetched (and stripped) page.
let lastGood: string | undefined;

// Insert `content` before the last occurrence of `marker`, or append if it's missing.
function insertBefore(html: string, marker: string, content: string): string {
    const index = html.lastIndexOf(marker);

    if (index === -1) {
        return html + content;
    }

    return html.slice(0, index) + content + html.slice(index);
}

const publicDir = path.join(srcDir, '..', 'public');

// no-store so OBS's embedded browser never serves a stale stylesheet.
app.use(
    '/overlay',
    express.static(publicDir, {
        setHeaders: (res) => {
            res.setHeader('Cache-Control', 'no-store');
        },
    }),
);

// Fetch and strip the real queue page. Falls back to the last good copy so a slow or
// failing upstream never blanks the overlay; undefined only if there has never been one.
async function loadQueuePage(): Promise<string | undefined> {
    try {
        const response = await fetch(queueUrl, {
            signal: AbortSignal.timeout(upstreamTimeoutMs),
        });

        if (!response.ok) {
            console.error(`Upstream returned ${response.status}; serving last good copy if any.`);
            return lastGood;
        }

        // Drop the page's own styling and scripts (Bootstrap, inline CSS, jQuery,
        // analytics); overlay.css is the only styling we want.
        lastGood = (await response.text())
            .replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '')
            .replace(/<style\b[\s\S]*?<\/style>/gi, '')
            .replace(/<script\b[\s\S]*?<\/script>/gi, '');

        return lastGood;
    } catch (error) {
        console.error('Upstream fetch failed; serving last good copy if any:', error);
        return lastGood;
    }
}

// Reskin proxy: serve the configured queue page with our stylesheet injected last.
app.get('/', async (_, res) => {
    const html = await loadQueuePage();

    if (html === undefined) {
        // Nothing to show yet. Keep reloading so OBS recovers once the upstream is back.
        res.status(502).type('html').send(`<!DOCTYPE html><html><head>${errorRefreshTag}</head><body></body></html>`);
        return;
    }

    const skinned = insertBefore(html, '</body>', overlayTag + refreshScriptTag);

    res.type('html').set('Cache-Control', 'no-store').send(skinned);
});

const port = Number(process.env.PORT ?? 3000);

// Bind to loopback only so the proxy isn't exposed to the local network.
app.listen(port, '127.0.0.1', () => {
    console.log(`Server listening on http://localhost:${port}`);
});
