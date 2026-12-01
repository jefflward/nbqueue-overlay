// Polls the proxy for the current queue and swaps in the list only when it changed,
// so the page never reloads (no flicker). On any failure the current list stays put.
const seconds = Number(document.currentScript?.dataset.seconds) || 10;
const selector = '.panel-group';

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function refresh() {
    try {
        const response = await fetch(location.href, { cache: 'no-store' });

        if (!response.ok) {
            return;
        }

        const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
        const next = doc.querySelector(selector);
        const current = document.querySelector(selector);

        if (!next || !current) {
            return;
        }

        if (next.innerHTML !== current.innerHTML) {
            current.innerHTML = next.innerHTML;
        }
    } catch (error) {
        console.warn('Queue refresh failed; keeping current list.', error);
    }
}

async function loop() {
    while (true) {
        await sleep(seconds * 1000);
        await refresh();
    }
}

loop();
