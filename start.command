#!/bin/bash
# Double-click to start the overlay on macOS. Installs what it needs on first run.
cd "$(dirname "$0")" || exit 1

pause_and_exit() {
    echo
    read -r -p "Press Enter to close this window..."
    exit 1
}

if ! command -v node >/dev/null 2>&1; then
    echo "Node.js is not installed."
    echo "Download the LTS version from https://nodejs.org, install it, then double-click this file again."
    pause_and_exit
fi

if ! node -e 'process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)'; then
    echo "Your Node.js is too old (found $(node -v), need 22 or newer)."
    echo "Download the LTS version from https://nodejs.org, install it, then double-click this file again."
    pause_and_exit
fi

if [ ! -d node_modules ]; then
    echo "First run: installing dependencies (this can take a minute)..."
    npm install || pause_and_exit
fi

if [ ! -f .env.local ]; then
    echo
    echo "Paste your queue URL. Type !q list in your chat to get it."
    echo "It looks like https://nbq.gerhard.dev/<your-id>"
    while true; do
        read -r -p "Queue URL: " queue_url
        queue_url="${queue_url//[[:space:]]/}"
        if [[ "$queue_url" == https://* ]]; then
            break
        fi
        echo "That needs to start with https:// - try again."
    done
    printf 'QUEUE_URL=%s\n' "$queue_url" > .env.local
    echo "Saved. Delete the file .env.local if you ever need to change it."
fi

echo
echo "Starting. Leave this window open while you stream. Close it to stop."
echo "OBS Browser source URL: http://localhost:3000/"
echo
npx tsx src/index.ts
pause_and_exit
