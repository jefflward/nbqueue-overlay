import { access } from 'node:fs/promises';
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

const baseTag = '<link rel="stylesheet" href="/overlay/overlay.css">';

// Themes are files in public/themes/<name>.css that only set the color variables.
// Pick one with ?theme=<name> on the OBS URL, or set THEME in the config file.
const defaultTheme = 'metal';
const themeNamePattern = /^[a-z0-9-]+$/;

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

// Returns the requested theme if it exists, else the configured default, else metal.
async function resolveTheme(requested: unknown): Promise<string> {
    const candidates = [requested, process.env.THEME, defaultTheme];

    for (const candidate of candidates) {
        if (typeof candidate !== 'string' || !themeNamePattern.test(candidate)) {
            continue;
        }

        try {
            await access(path.join(publicDir, 'themes', `${candidate}.css`));
            return candidate;
        } catch {
            // No such theme; try the next candidate.
        }
    }

    return defaultTheme;
}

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

const queueItemPattern = /(<li\b[^>]*class=["'][^"']*list-group-item[^"']*["'][^>]*>)([\s\S]*?)(<\/li>)/gi;
const messagePattern = /<blockquote\b[^>]*class=["'][^"']*user-message[^"']*["'][^>]*>([\s\S]*?)<\/blockquote>/i;

function stripText(markup: string): string {
    return markup
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .trim();
}

// Longest names shown, so the list keeps a steady width. Longer ones end in an ellipsis.
const maxChatNameLength = 14;
const maxChessNameLength = 18;

// Shorten already-escaped text to a visible length, treating each HTML entity as one character.
function truncate(text: string, limit: number): string {
    const characters = text.match(/&#?\w+;|[\s\S]/gu) ?? [];

    if (characters.length <= limit) {
        return text;
    }

    return `${characters.slice(0, limit - 1).join('').trimEnd()}…`;
}

const emptyQueuePattern = /^queue is empty/i;

// Show who submitted each entry alongside the optional chess username they provided.
function fillEmptyMessages(html: string): string {
    return html.replace(queueItemPattern, (whole, open: string, inner: string, close: string) => {
        const message = messagePattern.exec(inner);
        const nameMarkup = (message === null ? inner : inner.replace(messagePattern, ''))
            .replace(/^\s*\d+\.\s*/, '')
            .trim();

        if (nameMarkup === '' || stripText(nameMarkup) === '') {
            return whole;
        }

        const name = stripText(nameMarkup);

        // The upstream's placeholder row isn't a viewer, so show it as plain, full-width text.
        if (emptyQueuePattern.test(name)) {
            return `<li class="list-group-item queue-empty-item"><span class="queue-empty">${name}</span></li>`;
        }

        // YouTube names already arrive with a leading @, so only add one when it's missing.
        const prefix = name.startsWith('@') ? '' : '@';
        const chatName = `<span class="queue-chat-name">${truncate(`${prefix}${name}`, maxChatNameLength)}</span>`;
        const chessName = message === null ? '' : stripText(message[1]);

        if (chessName === '') {
            return `${open}<div class="queue-names">${chatName}</div>${close}`;
        }

        return `${open}<div class="queue-names">${chatName}<blockquote class="user-message">${truncate(chessName, maxChessNameLength)}</blockquote></div>${close}`;
    });
}

const headingPattern = /(<div\b[^>]*class=["'][^"']*panel-heading[^"']*["'][^>]*>)([\s\S]*?)(<\/div>)/i;
const statusPattern = /Status:\s*<b>\s*([^<]*?)\s*<\/b>/i;

const defaultMaxEntries = 6;
const maxEntriesLimit = 50;

// Read ?max=N: how many entries to show. Anything missing or invalid falls back to the default.
function parseMaxEntries(value: unknown): number {
    const parsed = typeof value === 'string' ? Number.parseInt(value, 10) : Number.NaN;

    if (!Number.isFinite(parsed) || parsed < 1) {
        return defaultMaxEntries;
    }

    return Math.min(parsed, maxEntriesLimit);
}

// Drop entries past the limit. They stay queued upstream and move up as others leave.
function limitEntries(html: string, maxEntries: number): string {
    let seen = 0;

    return html.replace(queueItemPattern, (whole) => {
        seen += 1;

        return seen > maxEntries ? '' : whole;
    });
}

// Small person silhouette shown next to the queue size.
const peopleIcon =
    '<svg class="queue-count-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4.5" fill="currentColor"/><path d="M3.5 21c0-5 3.8-8 8.5-8s8.5 3 8.5 8z" fill="currentColor"/></svg>';

// How many viewers are queued, counted before ?max trims the list. The "Queue is empty"
// placeholder row isn't a viewer.
function countEntries(html: string): number {
    let count = 0;

    for (const match of html.matchAll(queueItemPattern)) {
        const text = stripText(match[2]);

        if (text !== '' && !emptyQueuePattern.test(text)) {
            count += 1;
        }
    }

    return count;
}

// Replace the "Queue: default | Status: Open" header with a big OPEN / CLOSED sign
// and, beside it, how many viewers are waiting.
function replaceHeading(html: string, entryCount: number): string {
    return html.replace(headingPattern, (_whole, open: string, inner: string, close: string) => {
        const closed = statusPattern.exec(inner)?.[1].toLowerCase() === 'closed';
        const modifier = closed ? 'queue-sign-closed' : 'queue-sign-open';
        const sign = `<div class="queue-sign ${modifier}">${closed ? 'Closed' : 'Open'}</div>`;
        const count = `<div class="queue-count">${peopleIcon}<b>${entryCount}</b></div>`;

        return `${open}${sign}${count}${close}`;
    });
}

// Fake entries for ?demo=N: a display name plus a chess.com username, as on the real page.
const demoPlayers = [
    { display: 'ViewerOne', chess: 'pawnstorm99' },
    { display: 'ViewerTwo', chess: '' },
    { display: 'ViewerThree', chess: 'a_really_long_chess_username' },
    { display: 'ViewerFour', chess: 'rookie_of_the_year' },
    { display: 'ViewerFive', chess: 'bishopbasher' },
    { display: 'ViewerSix', chess: 'queens_gambit_fan' },
    { display: 'ViewerSeven', chess: 'endgame_enjoyer' },
    { display: 'ViewerEight', chess: 'zugzwang_zed' },
    { display: 'ViewerNine', chess: 'fianchetto_fred' },
    { display: 'ViewerTen', chess: 'castle_early' },
];

// A stand-in page with the same markup as the real one, so layout and themes can be set up
// without a live queue. Never touches the network.
function buildDemoPage(requestedCount: number, closed: boolean): string {
    const count = Math.min(Math.max(Math.trunc(requestedCount) || 3, 0), demoPlayers.length);
    const status = closed ? 'Closed' : 'Open';
    const items = demoPlayers
        .slice(0, count)
        .map(
            (player) =>
                `<li class="list-group-item">${player.display}<blockquote class="user-message">${player.chess}</blockquote></li>`,
        )
        .join('');
    const rows = count === 0 ? '<li class="list-group-item">Queue is empty</li>' : items;

    return `<!DOCTYPE html><html lang="en"><head><title>Demo</title></head><body>
<div class="container"><div class="row"><div class="panel-group"><div class="panel panel-default">
<div class="panel-heading"><h4 class="panel-title"><a>Queue: <b>default</b> | Status: <b> ${status} </b> </a></h4></div>
<div class="panel-collapse collapse in"><ul class="list-group">${rows}</ul></div>
</div></div></div></div></body></html>`;
}

// Reskin proxy: serve the configured queue page with our stylesheet injected last.
// ?demo=N shows N fake players (0 to 10) instead; add &closed to preview the closed sign.
// ?max=N limits how many entries show (default 6).
app.get('/', async (req, res) => {
    const html =
        req.query.demo === undefined
            ? await loadQueuePage()
            : buildDemoPage(Number(req.query.demo), req.query.closed !== undefined);

    if (html === undefined) {
        // Nothing to show yet. Keep reloading so OBS recovers once the upstream is back.
        res.status(502).type('html').send(`<!DOCTYPE html><html><head>${errorRefreshTag}</head><body></body></html>`);
        return;
    }

    const theme = await resolveTheme(req.query.theme);
    const filled = fillEmptyMessages(limitEntries(replaceHeading(html, countEntries(html)), parseMaxEntries(req.query.max)));
    const themeTag = `<link rel="stylesheet" href="/overlay/themes/${theme}.css">`;
    const skinned = insertBefore(filled, '</body>', baseTag + themeTag + refreshScriptTag);

    res.type('html').set('Cache-Control', 'no-store').send(skinned);
});

const port = Number(process.env.PORT ?? 3000);

// Bind to loopback only so the proxy isn't exposed to the local network.
app.listen(port, '127.0.0.1', () => {
    console.log(`Server listening on http://localhost:${port}`);
});
