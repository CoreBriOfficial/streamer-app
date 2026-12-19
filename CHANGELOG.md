# Changelog

## 0.1.0-beta.6

- **New Pro section** at the bottom of the side menu: Pro Widgets, Pro Chat overlay and Pro Appearance. **Pro is free for all testers** during the beta; at full release it becomes a subscription.
- **Card Pack Opener moved to Pro › Widgets**, with its own OBS link and live preview. The free Widgets page keeps Alerts and Chat overlay.
- **Pro chat styles:** Neon, Glass and Retro, plus a Custom CSS box for full control of the chat overlay.
- **App colors moved to Pro › Appearance** (themes and custom colors), out of Settings.
- Fixed built-in chat styles overriding custom CSS.

## 0.1.0-beta.5

- **Fixed an error when closing the app.** With Kick connected, the hidden kick.com window kept the app running after you closed it, and opening it again showed "Object has been destroyed". Closing the window now fully quits the app.

## 0.1.0-beta.4

- **Kick fix, part 2.** Kick accepted the guest pass but rejected the connection request (error 400) because the request was shaped wrong. It now matches what kick.com sends. If Kick still refuses, Settings › Kick shows Kick's own error message.

## 0.1.0-beta.3

- **Kick fix.** Kick replaced its old chat system in October 2026, so beta.2 kept reconnecting with "App key … not in this cluster". The app now asks Kick which chat system to use, like kick.com does, gets a guest pass (no Kick login), and connects through a hidden kick.com window.
- If Kick still can't connect, Settings › Kick shows the exact reason instead of just "reconnecting".

## 0.1.0-beta.2

- **One chat for Twitch and Kick.** Both chats share one window in the order messages arrive. Kick alerts join the same queue as Twitch alerts and play one after another.

- **Chat fills the window.** The chat panels on Dashboard and Live now stretch to the bottom of the window and resize when you make the window bigger or smaller.
- **Widget preview.** The Widgets page has a live 1920 × 1080 preview with tabs for Alerts, Chat overlay and Card Pack Opener, plus test buttons (Follow, Sub, Raid, Bits, Redeem, Open a pack, Chat message). Preview sounds are off by default so they don't play twice on stream.
- Previews inside the app no longer count as "open in OBS" on the Widgets page.
- **Kick (beta).** Connect your Kick channel in Settings by typing your Kick username (no Kick login needed). Kick chat shows next to Twitch in the app and in the chat overlay, marked with a green KICK tag, including Kick emotes. Kick subs, resubs, gifted subs and hosts fire your normal alerts. Follow alerts fire only if Kick sends the follower's name. The commands bot doesn't reply on Kick yet. There's an Advanced option to enter the chatroom ID by hand if the username lookup fails.

## 0.1.0-beta.1

First beta for testers.
