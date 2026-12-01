# nbqueue-overlay

A small local server that re-skins the public queue page from [nbqueue](https://github.com/xgerhard/nbqueue) (the Nightbot queue system) so it looks good as an OBS browser source.

It fetches your queue page, strips the original styling and scripts, and serves it with a compact, transparent, numbered list. The list updates on its own without reloading, so there's no flicker on stream.

> Unofficial. Not affiliated with or endorsed by the nbqueue author. This only reads the same public queue page you'd open in a browser.

## What it does

- Shows only the numbered usernames. Viewers join with `!q join <message>`, and the message (for example a chess.com username) is what the overlay displays.
- Transparent background, so your scene shows through.
- Polls for changes every 15 seconds and swaps in only the list, with no page reload.
- Keeps showing the last good list if the upstream is slow or temporarily down.
- Listens on `127.0.0.1` only, so nothing is exposed to your network.

## Requirements

- Node.js 22 or newer
- A Nightbot channel already set up with nbqueue

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Get your queue URL by running `!q list` in your chat. It looks like `https://nbq.gerhard.dev/<your-id>`. The id is unique to you.

3. Create a file named `.env.local` in the project root (or in `src/`) containing:

   ```
   QUEUE_URL=https://nbq.gerhard.dev/<your-id>
   ```

   Use the full URL rather than just the id. The server fetches exactly what you give it, so it keeps working if the site's URL format changes. `.env.local` is git-ignored. You can also pass it inline: `QUEUE_URL=... npm run dev`.

4. Start the server:

   ```bash
   npm run dev
   ```

   The server exits at startup with a clear message if `QUEUE_URL` is missing, invalid, or not `https://`.

## OBS setup

Add a **Browser** source with:

| Setting | Value |
| --- | --- |
| URL | `http://localhost:3000/` |
| Width | about `400` |
| Height | about `50` for the header plus about `47` per entry |

- How many entries you see is decided by the source height. Resize it during the stream to show more or fewer.
- Don't add an OBS "Browser Auto-refresh" filter or a periodic refresh. The page already updates itself, and a full reload causes flicker.
- If you change the CSS and nothing happens, open the source properties and click **Refresh cache of current page**.
- The server must be running whenever the source is visible.

## Customizing the look

All styling is in [`public/overlay.css`](public/overlay.css). Colors, stripe and header opacity, and font sizes are variables and values at the top of the file. It's served with `no-store`, so a browser source refresh picks up edits without restarting the server.

Other settings, in [`src/index.ts`](src/index.ts):

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` environment variable | `3000` | Local port to listen on |
| `refreshSeconds` | `15` | How often the page checks for queue changes |
| `upstreamTimeoutMs` | `20000` | How long to wait for the upstream before using the last good copy |

Please keep the refresh interval reasonable (5 seconds or more). The upstream is someone else's server.

## How it works

1. `GET /` fetches `QUEUE_URL` and removes the page's stylesheets, inline styles, and scripts.
2. It injects `overlay.css` and a small script, `public/refresh.js`.
3. The script re-requests the page in the background and replaces just the list when it has changed, so nothing repaints between changes.

The overlay depends on the upstream page's markup (`.panel-group`, `.list-group-item`, and `.user-message`). If the maintainer changes that markup, the selectors in `overlay.css` and `refresh.js` will need updating.

## Troubleshooting

- **Blank source:** check the terminal for an error, and confirm `QUEUE_URL` is set correctly.
- **Old styling or numbers after an edit:** click **Refresh cache of current page** in OBS.
- **A browser tab looks white:** the page is transparent and the text is light, so it's meant for OBS rather than a normal browser window.
- **Timeouts in the terminal:** the upstream can be slow. The overlay keeps showing the last good list until it recovers.

## License

[MIT](LICENSE)
