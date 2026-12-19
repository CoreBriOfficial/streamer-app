# Streamer App — Beta 0.1.0-beta.1

A free desktop app for Twitch streamers: chat, a commands bot, alerts, a chat overlay, channel points, a card pack opener, Discord posts and a schedule maker. Everything runs on the streamer's own PC.

> "Streamer App" is a placeholder name. Change it in `app.config.json` (`appName`) and `package.json` (`productName`) when you pick the real name.

---

## What works in this beta

| Page | What it does |
|---|---|
| **Login** | Log in with Twitch using a short code. No passwords are typed into the app. |
| **Dashboard** | Chat, channel point summary, OBS links, Discord status, week view, recent events, update banner. |
| **Live** | Edit title, category and tags; viewers, uptime, new followers, subs and bits; create clips and markers; slow/emote/followers/subs-only modes; chat; events feed with Replay; redemption queue with Done/Refund. |
| **Commands** | Custom commands with `{user}`, `{target}`, `{uptime}`, `{game}`, `{title}`, `{count}`, `{args}`; who can use them; cooldowns per viewer and per channel; timers; built-in `!uptime`, `!commands`, `!cards`. Replies are sent from the streamer's own account. |
| **Chat overlay** | Styles (Bubbles, Clean, Minimal, Neon), font, size, colors, roundness, badges, name colors, fade-out, animation, hide commands, bots and users. Live preview. |
| **Channel points** | Create, edit, pause and delete rewards; link each reward to the Pack Opener, an alert, a sound or a chat highlight; auto-complete or send to the queue. |
| **Widgets** | OBS links for Alerts, Chat and Card Pack Opener; alert messages, length, sounds, volume and colors; card list with rarity and pictures; top collectors. |
| **Discord** | Webhook link, automatic going-live post with ping, delay, message, color and preview image; can edit the post to "ended" when you go offline. |
| **Schedule** | Weekly planner, schedule image, download PNG, post the image to Discord. |
| **Settings** | Log out, Client ID, overlay port, master volume, themes and custom colors, update check, export and import of settings. |

**Kick (beta, next update):** Kick chat and Kick sub, gift and host alerts, connected by Kick username in Settings. It uses the same live connection kick.com's website uses, which isn't an official Kick API, so it may need fixes when Kick changes things. Replying on Kick isn't supported yet.

**Not in this beta yet:** YouTube and TikTok; replying in Kick chat; a separate bot account; custom HTML/CSS/JS widgets and the Community tab; 7TV/BTTV/FFZ emotes; Twitch schedule sync; OBS scene control; Pro license keys (all Pro features are unlocked for testers).

---

## Step 1 — Register the app with Twitch (once, by you)

1. Go to <https://dev.twitch.tv/console/apps/create> and log in.
2. **Name:** anything, e.g. `Streamer App Beta`.
3. **OAuth Redirect URLs:** `http://localhost`
4. **Category:** Application Integration.
5. **Client Type:** **Public**.
6. Click **Create**, then **Manage**, and copy the **Client ID**.
7. Open `app.config.json` and paste it into `"twitchClientId"`.

With the Client ID in `app.config.json`, your testers just install and log in. (If it's left empty, the app asks for one on first launch.)

The Client ID is not a secret. It's fine to have it in the code.

---

## Step 2 — Build the installer

### Option A: let GitHub build it (no tools on your PC)

1. Create a free account at <https://github.com> and make a new **public** repository (for example `streamer-app`).
2. Upload everything in this folder to it (Add file › Upload files, drag the whole folder in, commit). Make sure the hidden `.github` folder is included; if your upload skips it, create `.github/workflows/build.yml` in the repo with **Add file › Create new file** and paste the contents.
3. In `app.config.json`, set `"updateRepo"` to `yourname/streamer-app` so the app can find updates.
4. To publish a version: go to **Releases › Draft a new release**, type the tag `v0.1.0-beta.1` (it must match `version` in `package.json`), and publish. GitHub builds the Windows installer in about 5–10 minutes and attaches `Streamer-App-Setup-0.1.0-beta.1.exe` to the release.
5. Send your friends the release page link. They download the `.exe` and run it.

You can also run the build without a release: **Actions › Build Windows installer › Run workflow**. The installer appears under that run's **Artifacts**.

### Option B: build on your own Windows PC

1. Install **Node.js LTS** from <https://nodejs.org>.
2. Open a terminal in this folder and run:
   ```
   npm install
   npm start        # runs the app without installing it
   npm run dist     # makes the installer in the dist folder
   ```

---

## Installing (for you and your testers)

1. Run `Streamer-App-Setup-….exe`.
2. Windows may say **"Windows protected your PC"** because the beta isn't code-signed yet. Click **More info › Run anyway**. (A code-signing certificate removes this for the public release.)
3. Open the app, click **Log in with Twitch**, check the code matches, and click **Authorize** on Twitch.

## Adding the overlays to OBS

1. In the app, go to **Widgets** and click **Copy OBS link** next to Alerts, Chat overlay or Card Pack Opener.
2. In OBS: **Sources › + › Browser**, paste the link as the URL, set Width **1920** and Height **1080** (chat: about 500 × 700).
3. To hear alert sounds on stream, tick **Control audio via OBS** in the Browser Source and make sure that source isn't muted.
4. Keep the app open while streaming. Alerts, commands and overlays run through it.

## Shipping an update to testers

1. Change `version` in `package.json`, e.g. `0.1.0-beta.2`.
2. Upload the changed files to GitHub.
3. Publish a new release with the tag `v0.1.0-beta.2`.
4. Everyone's app shows **Update available** with a **Download update** button the next time it starts (or when they click **Check for updates** in Settings). Their settings are kept.

---

## Good to know

- **Channel points** need Twitch Affiliate or Partner. Twitch only lets an app change rewards it created, so make rewards from the app if you want Done/Refund and editing to work. Rewards made on Twitch can still trigger widgets.
- **Where settings live:** `%APPDATA%\Streamer App\settings.json`. Twitch login tokens are encrypted with Windows' own protection. Uploaded sounds and pictures are in the `media` folder next to it.
- **Overlay port** is 17800 by default. If another program uses it, change it in Settings and update your OBS links.
- **Report bugs** with: what you clicked, what you expected, what happened, and a screenshot. In the app, `Ctrl+Shift+I` opens the developer console, where red errors are useful to include.

## For developers

- `src/main` — Electron main process: window, settings store, overlay server (`127.0.0.1` only, live events over Server-Sent Events), allow-listed web requests, update check.
- `src/renderer` — the app window: `twitch.js` (login, Helix API, IRC chat, EventSub), `bot.js` (commands, timers, card packs), `irc.js` (chat parser), `app.js` and `pages.js` (screens).
- `src/overlays` — OBS overlays: `chat.html`, `alerts.html`, `packs.html`.
- `npm test` runs the Node tests. `node test/ui.js` drives the whole UI in a test browser with a fake Twitch (needs Playwright).
- Only runtime dependency is Electron itself.
