# nbqueue-overlay

A small local server that re-skins the public queue page from [nbqueue](https://github.com/xgerhard/nbqueue) (the Nightbot queue system) so it looks good as an OBS browser source.

It fetches your queue page, strips the original styling and scripts, and serves it with a compact, transparent, numbered list. The list updates on its own without reloading, so there's no flicker on stream.

> Unofficial. Not affiliated with or endorsed by the nbqueue author. This only reads the same public queue page you'd open in a browser.

## What it does

- Shows a large neon **OPEN** or **CLOSED** sign at the top, with a person icon and the number of viewers waiting beside it. The count is the whole queue, even when `?max=N` shows fewer rows.
- Shows each numbered entry on two lines: the YouTube chat name, with the optional Chess.com username from the join message smaller underneath. The Chess.com username is user-provided and is not verified.
- Shows "Queue is empty" as a plain row when nobody is waiting.
- Transparent background, so your scene shows through.
- Polls for changes every 15 seconds and swaps in only the list, with no page reload.
- Keeps showing the last good list if the upstream is slow or temporarily down.
- Listens on `127.0.0.1` only, so nothing is exposed to your network.

## Quick start

1. Install [Node.js](https://nodejs.org) (the LTS version, 22 or newer).
2. Start the overlay:
   - **Windows:** double-click `start.bat`.
   - **Mac:** double-click `start.command`.
3. The first time, it installs what it needs and asks for your queue URL. Type `!q list` in your chat and paste the URL it gives you.
4. In OBS, add a Browser source with the URL `http://localhost:3000/` (see [OBS setup](#obs-setup) for the size).

Leave the window open while you stream. To change the queue URL later, delete the file `.env.local` and start it again.

Notes:

- **Mac:** if macOS says it can't open `start.command`, right-click it, choose **Open**, then **Open** again. If it says it isn't executable (this can happen when you download a zip), run `chmod +x start.command` once in Terminal.
- **Windows:** if SmartScreen warns about `start.bat`, choose **More info**, then **Run anyway**. The script is plain text you can read.

The sections below are the manual setup and reference.

## Requirements

- Node.js 22 or newer
- A Nightbot channel already set up with nbqueue

## Setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Get your queue URL by running `!q list` in your chat. It looks like `https://nbq.gerhard.dev/<your-id>`. The id is unique to you.

3. Copy `.env.example` to `.env.local` in the project root (or in `src/`) and fill in the URL, so it contains:

   ```
   QUEUE_URL=https://nbq.gerhard.dev/<your-id>
   ```

   Use the full URL rather than just the id. The server fetches exactly what you give it, so it keeps working if the site's URL format changes. `.env.local` is git-ignored. You can also pass it inline: `QUEUE_URL=... npm run dev`.

4. Start the server:

   ```bash
   npm run dev
   ```

   The server exits at startup with a clear message if `QUEUE_URL` is missing, invalid, or not `https://`.

## Optional: a custom `!join` command

Instead of the stock `!q join <message>`, you can make your own Nightbot `!join` command that calls nbqueue directly and prints a friendly usage message when the viewer leaves out their username.

The overlay doesn't show the join command itself, so remind viewers in chat. A Nightbot timer works well: in **Timers**, add one every 10 minutes or so with a message like `To play → !join ChessComUsername`. Timers don't follow the queue status, so turn it off yourself when you close the queue.

In Nightbot, create a command named `!join` (user level **Everyone**) with this response:

```
$(eval '$(querystring)'.replace(/%20/g, '').length > 0 ? '$(urlfetch https://nbq.gerhard.dev?q=join%20$(querystring)&token=YOUR_TOKEN)' : 'Please specify a Chess.com username. → !join ChessComUsername')
```

Replace `YOUR_TOKEN` with your own nbqueue token. The auto setup at <https://nbq.gerhard.dev/install/auto> doesn't display it. It writes the token into the root `!q` command in Nightbot, whose response looks like `$(urlfetch https://nbq.gerhard.dev?q=$(querystring)&token=...)`. Open that command in your Nightbot dashboard and copy the value after `token=`. The other commands (`!random`, `!remove`, `!who`, and so on) are optional aliases that just chain to `!q`, so they don't contain the token. Never paste the real token into screenshots, issues or chat.

How it works:

- Nightbot resolves variables from the inside out, and it does not re-evaluate the result of `$(eval)`. That's why `urlfetch` sits inside the `eval`: its reply becomes plain text before `eval` chooses between the reply and the usage message. The reverse, with `eval` returning the text `$(urlfetch ...)`, doesn't work: Nightbot prints it as literal text, which also leaks your token into chat.
- `$(querystring)` is already URL-encoded, so the join URL uses `%20`, not a literal space.
- The `.replace(/%20/g, '')` check treats a whitespace-only message as empty.

Limits:

- The fetch runs even when no username is given, and its reply is discarded.
- If the nbqueue reply contains an apostrophe, the `eval` breaks. If some usernames give a blank or error response, use the simpler form, which has no fallback message: `$(urlfetch https://nbq.gerhard.dev?q=join%20$(querystring)&token=YOUR_TOKEN)`.

## OBS setup

Add a **Browser** source with:

| Setting | Value |
| --- | --- |
| URL | `http://localhost:3000/` |
| Width | `350` |
| Height | `500` (the sign and 6 players) |

![OBS browser source properties](docs/obs-properties.png)

The screenshot uses demo mode (`?max=6&demo=10`) and the default `metal` theme to preview the layout. For a live stream, use the plain URL, or add only `?theme=<name>`.

- **Changing the height:** the overlay shows 6 entries by default (change it with `?max=N`, for example `http://localhost:3000/?max=4`), and the source height decides how many of those fit. The OPEN/CLOSED sign at the top takes about `60` and each entry about `75` (about `50` if the viewer gave no Chess.com name), so use `60 + 75 × players` (for example `510` for the default of 6, `210` for 2). You can also drag the source taller or shorter during the stream. The sign and queue count scale with the source width. `350` fits both at full size, and a narrower source gets a smaller sign.
- Don't add an OBS "Browser Auto-refresh" filter or a periodic refresh. The page already updates itself, and a full reload causes flicker.
- If you change the CSS and nothing happens, open the source properties and click **Refresh cache of current page**.
- The server must be running whenever the source is visible.

## Previewing without a live queue

To set up your layout and theme without going live, add `?demo=N` to the URL for a fake queue with `N` players (0 to 10), for example `http://localhost:3000/?demo=3`. Add `&closed` to preview the closed sign, and combine it with a theme: `http://localhost:3000/?demo=3&theme=ocean`. Demo mode never contacts the real queue. Remove `?demo=` from the OBS URL before you go live.

## Themes

Colors live in themes, so you can match your stream background without touching the layout. Pick one by adding `?theme=<name>` to the OBS URL, for example `http://localhost:3000/?theme=ocean`. Switching only needs a refresh of the source.

| Theme | Look | Preview |
| --- | --- | --- |
| `metal` (default) | Neutral dark bars with green numbers | ![metal theme](docs/themes/metal.png) |
| `ocean` | Navy bars with gold numbers, for bright blue backgrounds | ![ocean theme](docs/themes/ocean.png) |

The previews are the demo list (`?max=6&demo=10`) in each theme.

To make your own, copy [`public/themes/metal.css`](public/themes/metal.css) to `public/themes/<name>.css`, change the color variables (`--row-bg` tints every row and `--stripe` is added on top of odd rows), and use `?theme=<name>`. Theme names can use lowercase letters, numbers and `-`. To set a default without the query string, add `THEME=<name>` to `.env.local`. An unknown theme falls back to the default.

## Customizing the layout

Layout and font sizes are in [`public/overlay.css`](public/overlay.css). It's served with `no-store`, so a browser source refresh picks up edits without restarting the server.

Other settings, in [`src/index.ts`](src/index.ts):

| Setting | Default | Meaning |
| --- | --- | --- |
| `PORT` environment variable | `3000` | Local port to listen on |
| `THEME` environment variable | `metal` | Theme used when the URL has no `?theme=` |
| `refreshSeconds` | `15` | How often the page checks for queue changes |
| `upstreamTimeoutMs` | `20000` | How long to wait for the upstream before using the last good copy |

Please keep the refresh interval reasonable (5 seconds or more). The upstream is someone else's server.

## How it works

1. `GET /` fetches `QUEUE_URL` and removes the page's stylesheets, inline styles, and scripts.
2. It injects `overlay.css`, the selected theme and a small script, `public/refresh.js`.
3. The script re-requests the page in the background and replaces just the list when it has changed, so nothing repaints between changes.

The overlay depends on the upstream page's markup (`.panel-group`, `.panel-heading`, `.list-group-item`, and `.user-message`), on the header text `Status: Open` or `Status: Closed`, and on the empty-queue row starting with "Queue is empty". If the maintainer changes any of these, the selectors in `overlay.css` and `refresh.js` and the patterns in `src/index.ts` will need updating.

## Troubleshooting

- **Blank source:** check the terminal for an error, and confirm `QUEUE_URL` is set correctly.
- **Old styling or numbers after an edit:** click **Refresh cache of current page** in OBS.
- **A browser tab looks white:** the page is transparent and the text is light, so it's meant for OBS rather than a normal browser window.
- **Timeouts in the terminal:** the upstream can be slow. The overlay keeps showing the last good list until it recovers.

## License

[MIT](LICENSE)
