# Changelog

## 0.1.0-beta.11

### Fixed
- Getting logged out of Twitch: when several parts of the app renewed the Twitch login at the same moment, one renewal cancelled the other. The login now renews once and everything shares it.
- Getting logged out when the internet or Twitch was slow at startup. The app now keeps your login, shows "Can't reach Twitch right now" and tries again by itself.
- Settings, widget changes and the Twitch login could fail to save on Windows when antivirus or backup tools briefly locked the settings file. Saving now retries and never loses changes.
- If the settings file is ever damaged (for example by a power cut), the app restores it from an automatic backup instead of starting fresh.
- OBS widget links no longer stop working right after an update or restart. The app waits for the port to free up instead of giving up.
- The Twitch login is saved to disk right away when it renews.
- Chat could stop showing in the app and on stream while messages were still arriving. Each step after a message arrives (showing it in the app, the chat overlay, giveaways, points, Text to Speech, the chat bot) now runs on its own, so a problem in one can't stop the others.
- OBS widgets could stop updating while the app kept working. Widgets now check in with the app every 15 seconds and reconnect by themselves if the link goes quiet.

### Added
- Hearth Points (Pro): one loyalty currency for Twitch and Kick, in Pro › Hearth Points.
- Twitch viewers earn points for being in chat, lurkers included, plus a bonus for chatting. Kick viewers earn by chatting.
- Bonus points for follows, subs, gifted subs, bits and raids, and a multiplier for subscribers.
- Points rewards viewers buy from chat on Twitch or Kick: open a card pack or show an alert, each with a cost and cooldown.
- Chat commands: !points, !top, and !addpoints / !removepoints for mods.
- Viewers list with search, Twitch and Kick filters, watch time, and buttons to give or take points.
- Hearth Points leaderboard labels for OBS (Widgets › Labels).
- Points redeems show up in Recent events widgets.
- Text to Speech (Pro): viewers' messages read out loud on stream with natural HD voices, in Pro › Text to Speech (TTS).
- 28 HD voices (American and British, female and male), with speed, volume and a test box to hear them in the app or on stream.
- The voices are a one-time download and run on your PC, below normal priority so the game and OBS come first.
- TTS chat command for Twitch and Kick (`!tts your message`), with who can use it, a cooldown per viewer, and an optional Hearth Points cost.
- Channel point rewards can read the viewer's message out loud. Create a TTS reward in one click, or link any reward in Channel points.
- Alerts can be read out loud: resub messages, cheer messages and redeem text, or the alert text too. Turn it on per alert type, with a minimum for bits.
- Safety filter for every message: blocked words, no links, no emote names, a length limit and no long repeated letters.
- TTS queue with pause, skip and clear, plus a `!skiptts` command for mods (it doesn't clash with song request `!skip`).
- Spoken messages play through the Alerts OBS source, in order with alerts, and can show the message on screen while it's read.
- The session log now records login checks and renewals, settings saves, the OBS overlay server starting, and points payouts.
- The session log records when each OBS widget connects and disconnects, and the health line shows which OBS widgets are open.
- The session log records any error while handling chat or events, and the health line shows when chat last appeared in the app and whether the chat box was scrolled up.

## 0.1.0-beta.10

### Added
- Session logs in Settings › Logs & troubleshooting: every session records when Twitch chat, Twitch events and Kick chat connect, drop, time out and reconnect, and why.
- Logs also record chat messages, alerts and events, the stream going live or offline, internet drops, the PC sleeping and waking, and app errors.
- A health line every minute in the log with the connection state and how many chat messages arrived.
- Save this session's log, save an earlier session, or open the logs folder.
- Option to leave chat messages out of the log.

## 0.1.0-beta.9

### Added
- Recent events widgets in Widgets › Recent events: show recent followers, subs, gifted subs, bits, raids and redeems on stream, each widget as its own OBS source.
- Four layouts: Latest only, List, Rotating and Scrolling ticker.
- Animations: fade, slide left, slide right, slide up, slide down and pop; tickers scroll right to left or left to right at any speed.
- Choose which events each widget shows, from Twitch, Kick or both, and how many.
- Custom text for each event type, a title in front, the text between names, and the text shown before anything happens.
- Look settings: font, size, text, name, title and background colors, background strength, roundness, padding, spacing, alignment, bold names, all caps, text shadow and Twitch / Kick logos.
- Starter widgets: Latest follower and a Recent events ticker, plus one-click Latest sub, Latest gifter, List and Rotating widgets.
- Test buttons and a live preview with sample names.
- Recent events are kept when you close the app.
- Labels in Widgets › Labels: one line of plain text per OBS source, so you can drag each one anywhere on screen.
- Latest labels: latest follower, subscriber, gifter, cheer, raider, channel point redeem, or any event.
- Top labels: top gifter, top cheerer, top subscriber (most months), biggest raid and top redeemer.
- Count labels: followers, subs, gifted subs, bits, raids and redeems.
- Top and count labels work for this stream, today, this week, this month or all time, from Twitch, Kick or both.
- Label text, font, size, color, outline, background, letter spacing, alignment, bold, italic, all caps and shadow, plus an animation when the label changes.
- Starter labels: Latest follower, Latest subscriber and Top gifter this month.
- "New messages" button in chat when you scroll up; click it to jump back to the newest message.
- A notice in chat when Twitch chat was disconnected, with how long and when.

### Fixed
- Twitch chat could silently stop updating (for example after a Wi-Fi drop or router hiccup) while still showing as connected. The app now checks the connection every minute and reconnects within about 15 seconds.
- Kick chat and Twitch follow/redeem events get the same automatic reconnect.
- Chat, alerts and timers no longer slow down when the app is minimized or behind a game.
- Chat reconnects right away when the PC wakes from sleep or the internet comes back.
- Twitch login is renewed before reconnecting chat, so long streams don't get stuck reconnecting.
- Chat no longer stops following new messages when wide emotes load.
- One broken chat message can no longer stop the rest of chat from showing.

## 0.1.0-beta.8

### Added
- "Created by CoreBri" under the Hearth Live name.
- Giveaways tab: pick a word, everyone who types it in Twitch or Kick chat is entered, then pick a random winner.
- Giveaway options: subscribers only, announce in Twitch chat, and stop winners from winning twice.
- Giveaway winner card shows what the winner says in chat after they win.
- Past winners list.
- Twitch and Kick logos on every chat message and event when Kick is connected, in the app and the chat overlay.
- 7TV, BetterTTV and FrankerFaceZ emotes in the app chat and the chat overlay, with your channel's and the global emotes.
- Turn each emote service on or off, and reload emotes, on the Chat overlay page.
- Video alerts: each alert can be a picture + sound, or a video (MP4 or WEBM) that plays with its own sound.
- Pictures for alerts (PNG, JPG, WEBP or animated GIF).
- Separate Kick alerts: give Kick follows, subs, gifts and hosts their own messages, media, sounds and colors.
- Twitch-only and Kick-only OBS links for Alerts and Chat overlay, so each platform can have its own OBS source.

### Changed
- The KICK text tag is replaced by the Kick logo.
- Alerts editor split into Twitch alerts and Kick alerts tabs.
- Alerts with a video last as long as the video (up to 1 minute).

## 0.1.0-beta.7

### Added
- Hearth Live logo in the app, taskbar and installer.
- Hearth theme, now the default look.

### Changed
- App renamed from Streamer App to Hearth Live.
- Settings, login and media carry over from Streamer App.
- Midnight users move to the Hearth theme once; Midnight is still available.
- Ember theme removed (replaced by Hearth).

## 0.1.0-beta.6

### Added
- Pro section in the side menu: Widgets, Chat overlay and Appearance.
- Pro chat overlay styles: Neon, Glass and Retro.
- Custom CSS for the chat overlay.
- Pro is free for all testers during the beta.

### Changed
- Card Pack Opener moved to Pro › Widgets, with its own OBS link and preview.
- App themes and custom colors moved from Settings to Pro › Appearance.
- Widgets page now shows Alerts and Chat overlay.

### Fixed
- Chat overlay styles no longer override custom CSS.

## 0.1.0-beta.5

### Fixed
- The app now fully closes when you close the window while Kick is connected.
- Fixed an "Object has been destroyed" error when closing or reopening the app.

## 0.1.0-beta.4

### Fixed
- Kick chat connection errors (error 400).

### Changed
- Settings › Kick shows Kick's error message when a connection fails.

## 0.1.0-beta.3

### Fixed
- Kick chat stuck on "reconnecting" ("App key not in this cluster" error).

### Changed
- Settings › Kick shows the reason when Kick can't connect.

## 0.1.0-beta.2

### Added
- Kick support (beta): connect your Kick channel by username in Settings, no Kick login needed.
- Kick chat with a KICK tag and Kick emotes, in the app and the chat overlay.
- Kick sub, resub, gifted sub and host alerts.
- Combined Twitch and Kick chat in one window.
- Twitch and Kick alerts share one queue and play in order.
- Live 1920 × 1080 widget preview with test buttons for follows, subs, raids, bits, redeems, packs and chat.
- Advanced option to enter a Kick chatroom ID by hand.

### Changed
- Chat on Dashboard and Live fills the window and resizes with it.
- Widget previews are muted by default.

### Fixed
- In-app previews no longer count as open OBS sources.

## 0.1.0-beta.1

### Added
- First beta: Twitch chat, commands bot, alerts, chat overlay, channel points, Card Pack Opener, Discord go-live posts and schedule maker.
