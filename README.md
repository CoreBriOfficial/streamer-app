# Hearth Live (Beta)

A free Windows app for Twitch streamers. Chat, a commands bot, alerts, a chat overlay, channel points, a card pack opener, Discord go-live posts and a schedule maker, all in one place. Everything runs on your own PC.

Kick chat and alerts are also supported (beta).

---

## Install

1. Go to the [Releases page](https://github.com/CoreBriOfficial/streamer-app/releases) and download the newest `Hearth-Live-Setup-….exe`.
2. Run it.
3. Windows may show **"Windows protected your PC"** because the beta isn't code-signed yet. Click **More info › Run anyway**.

The app checks for updates on its own. When a new version is out, you'll see **Update available** with a **Download update** button. Your settings are kept when you update.

## Log in

1. Open the app and click **Log in with Twitch**.
2. A code appears in the app and Twitch opens in your browser.
3. Check that the code matches, then click **Authorize**.

You never type your Twitch password into the app.

### Connect Kick (optional)

1. Go to **Settings › Kick**.
2. Type your Kick username and click **Connect**. No Kick login is needed.

Kick chat shows in the same chat as Twitch, with the Twitch or Kick logo on each message so you can tell them apart. Kick subs, gifted subs and hosts play your normal alerts.

---

## Add overlays to OBS

1. In the app, go to **Widgets** (or **Pro › Widgets** for the Card Pack Opener).
2. Click **Copy OBS link** next to the overlay you want.
3. In OBS, click **Sources › + › Browser**.
4. Paste the link into **URL** and set **Width 1920** and **Height 1080**.
5. To hear alert sounds, videos and Text to Speech on stream, tick **Control audio via OBS** and make sure the source isn't muted.

Want Twitch and Kick in separate OBS sources? Next to Alerts or Chat overlay, pick **Twitch** or **Kick** before you copy the link. That link only shows that platform.

Keep the app open while you stream. Alerts, commands and overlays all run through it.

---

## What's in the app

| Page | What it does |
|---|---|
| **Dashboard** | Chat, recent events, channel points summary, OBS links, Discord status and your week at a glance. |
| **Live** | Edit your title, category and tags. See viewers, uptime, followers, subs and bits. Make clips and markers, switch chat modes, replay alerts and handle the redemption queue. |
| **Commands** | Custom chat commands, who can use them, cooldowns and timers. Built-in `!uptime`, `!commands` and `!cards`. The bot replies from your own account. |
| **Chat overlay** | Style your on-stream chat: Bubbles, Clean or Minimal, plus font, size, colors, badges, fade-out and animation. Hide commands, bots and chosen users. Shows 7TV, BetterTTV and FrankerFaceZ emotes. |
| **Channel points** | Create, edit, pause and delete rewards. Link a reward to an alert, a sound, a chat highlight, the Card Pack Opener, or Text to Speech (Pro). |
| **Giveaways** | Pick a word for chat to type. Everyone who types it on Twitch or Kick is entered, one entry each. Click **Pick winner** for a random winner, and see what they say in chat after. |
| **Widgets** | OBS links and a live preview for Alerts and Chat overlay. Set each alert's message, length, volume and colors, with a picture + sound or a video with its own sound. Kick can use your Twitch alerts or its own. |
| **Widgets › Recent events** | On-screen lists of recent followers, subs, gifted subs, bits and raids. Show only the latest, a list, a rotating one or a scrolling ticker, with your own text, colors, fonts and animations. Each one is its own OBS source. |
| **Widgets › Labels** | One line of text each, like your latest follower, top gifter this week or subs this month. Each label is its own OBS source you can drag anywhere. |
| **Discord** | Post automatically to Discord when you go live, with a ping, message, color and preview image. |
| **Schedule** | Plan your week, make a schedule image, download it as a PNG or post it to Discord. |
| **Settings** | Account, Kick connection, overlay port, volume, update check, and backup or restore your settings. |

### Pro

Pro is free for all testers during the beta.

| Page | What it does |
|---|---|
| **Pro › Hearth Points** | A loyalty currency for Twitch and Kick. Twitch viewers earn for being in chat (lurkers too), Kick viewers earn by chatting, and everyone gets bonuses for follows, subs, gifts, bits and raids. Viewers spend points on rewards with chat commands like `!pack`, and check their balance with `!points`. |
| **Pro › Text to Speech (TTS)** | Viewers' messages read out loud on stream with natural HD voices. Viewers use a channel point reward or type `!tts` and their message in Twitch or Kick chat (you can set a cooldown and a Hearth Points cost). Alerts can read resub and cheer messages out loud too. Every message goes through a filter for blocked words, links and spam, and mods can type `!skiptts` to skip one. Click **Download HD voices** once to start: they run on your PC, with no cost per message. Spoken messages play through your Alerts OBS source. |
| **Pro › Widgets** | Card Pack Opener: viewers redeem channel points to open a pack of cards you design, with rarities, pictures and a top collectors list. |
| **Pro › Chat overlay** | Extra chat styles (Neon, Glass, Retro) and your own custom CSS. |
| **Pro › Appearance** | App themes (Hearth, Midnight, Daylight, Grape) and custom colors. |

---

## Good to know

- **Channel points** need Twitch Affiliate or Partner. Rewards created in the app can be edited and refunded from the app. Rewards made on Twitch can still trigger alerts and widgets.
- **Text to Speech** needs the internet once, to download the HD voices (about 90 MB). If you change the overlay port, the voices download again.
- **Overlay port** is 17800 by default. If another program uses it, change it in Settings and copy your OBS links again.
- **Your settings** are saved in `%APPDATA%\Hearth Live`. Your Twitch login is encrypted on your PC.

## Report a bug

Go to **Settings › Logs & troubleshooting** and click **Save this session's log**. Send that file with your report. It shows exactly when chat or alerts connected, dropped or reconnected. Logs stay on your PC until you send them, and they never include your Twitch login.

Tell us what you clicked, what you expected and what happened, and include a screenshot if you can.
