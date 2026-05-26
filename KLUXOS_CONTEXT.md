# KluxOS — Project Context

> A handoff document. Read top-to-bottom to understand what KluxOS is, what's
> built, where the code lives, and what's blocked. Written for another Claude
> Code session that's about to help with hosting / deployment / new features.

---

## 1. What KluxOS is (and isn't)

**It is**: a website that looks like a desktop operating system. Think
"Discord meets Windows XP". Users open it in a browser, sign up, get a
fake desktop with icons, a taskbar, a wallpaper, and a bunch of in-browser
"apps" they can open inside windows.

**It is NOT**: a real operating system. Nothing runs outside the browser.
It's HTML / CSS / JavaScript on the front-end, with a Python HTTP server on
the back. "OS-like" is purely the look and feel.

The owner pitches it as: *"like YouTube but you own a Windows"* — a social
media product themed as a desktop. Frutiger Aero aesthetic (glossy glass,
sky/water wallpaper, bokeh, pixel-art icon accents).

## 2. Tech stack

- **Backend**: single-file Python (`app.py`) running `http.server.ThreadingHTTPServer`
  on port 3000. ~4 600 LOC.
- **Frontend**: plain HTML + CSS + JS, no build step. One HTML file per "app".
- **Storage**: JSON files on disk (`accounts.json`, `data/*.json`) +
  `localStorage` per browser for desktop preferences.
- **LAN coordination**: UDP multicast on port 41848 — used today for
  account sync, chat-server discovery, broadcast fanout, etc. Works only
  on a single Wi-Fi.

No frameworks. No npm. No build tools. The repo is shipped as-is, runnable
with `python app.py`.

## 3. Where the code lives

```
E:\ttx\Chat UI\
├── app.py                        # ALL server logic, ~4 600 LOC, one file
├── accounts.json                 # every user account
├── data\
│   ├── guilds.json
│   ├── broadcasts.json
│   ├── broadcast_quota.json
│   ├── global_bans.json
│   ├── global_kicks.json
│   ├── global_mutes.json
│   ├── global_roles.json
│   ├── giphy_config.json
│   ├── debug_mail.json           # bug reports from FoxShell
│   ├── api_keys.json             # dev-set keys (Open-Meteo, GitHub, …)
│   └── visitor_count.json
├── uploads\                      # avatars, attached images, voice, video
├── server-uploads\               # chat-server-hosted media
├── public\                       # the entire frontend
│   ├── index.html                # the KluxOS desktop shell
│   ├── desktop.js                # window manager, icons, taskbar, settings
│   ├── kos-boot.js               # loaded by every page; OS-wide preflight
│   ├── style.css                 # ~5 000 lines, all visual styling
│   ├── emoji-data.js             # KLUX_EMOJI + flag helpers
│   ├── klux-osinfo.js            # SHARED user-info renderer
│   ├── klux-emoji.js             # SHARED emoji picker
│   ├── klux-notify.js            # SHARED notification system
│   ├── messenger.html / app.js   # Klux Messenger (lobby + DM compose)
│   ├── chat.html / chat.js       # in-chat-room UI
│   ├── pessenger.html / pessenger.js  # guilds app
│   ├── foxemail.html             # mail / friend reqs / guild invites
│   ├── findsomeone.html          # user directory
│   ├── tuning.html / tuning.js   # LAN broadcast feed
│   ├── juhaneliusshell.html / .js  # dev+mod terminal
│   ├── foxshell.html / .js       # user terminal
│   ├── lobsterjuhanelius.html / .js  # dev debug-mail inbox
│   ├── weather.html / .js        # Open-Meteo client
│   ├── autistic.html / .js       # dancing-image gallery
│   ├── settings.html / .js       # wallpaper/taskbar/icon settings
│   ├── notepad.html              # plain notepad
│   ├── foxcalligraphy.html / .js # font picker
│   └── aero\                     # generated SVG sprites (pixel art)
│       ├── wallpaper-aero.svg
│       ├── tuning-bubble.svg
│       ├── tuning-shield.svg
│       ├── tuning-engineering.svg
│       ├── tuning-pan.svg
│       ├── golden-key.svg
│       ├── dev-fox.svg
│       ├── bubble.svg, fish.svg, lens-flare.svg, glass-orb.svg
│       └── … (small set of in-house SVG sprites)
└── icons\                        # original flat SVG app icons
```

## 4. Apps built (every desktop icon)

| App                          | What it does                                                                                                                          |
|------------------------------|----------------------------------------------------------------------------------------------------------------------------------------|
| **Klux Messenger**           | MSN-style lobby + DM inbox + Compose with full rich text (B/I/U, fonts, colors, jiggle/dance/drunk text, image, Giphy, voice/video). Hosts/joins LAN chat rooms. |
| **Chat (inside Messenger)**  | The chat room itself once you've joined / hosted. Rich-text composer (per-character font/color/jiggle/dance/drunk). Voice messages. Giphy.    |
| **Pessenger**                | Guilds. Create / join / invite / leave. Per-guild **token cap** (configurable, unlimited). Role hierarchy with token thresholds. Golden-key rankings modal → transfer ownership. |
| **FoxEmail**                 | Inbox (DMs from Messenger) + Friend Requests + Guild Invites + Guild Join Requests. Full Compose with same rich text as Messenger. Auto-notifications via KluxNotify. |
| **FindSomeone**              | Directory of every account on the network. Filter All/Online/Offline/Friends/Same-guild. Profile preview card. Sends friend requests. |
| **Tuning**                   | LAN-wide broadcast feed (like a tiny Twitter). 5 categories with toggleable filters (user / dev / shield / engineering-server / cooked-moderation / golden-key-transfer). Upvote/downvote. Delete (role-gated). |
| **JuhaneliusShell**          | Dev/mod terminal. Commands: `help`, `clear`, `whoami`, `ver`, `motd`, `debug_mode`, `ban`, `unban`, `timeout`, `untimeout`, `modlist`, `setapi`, `checkapi`. |
| **FoxShell**                 | Light-themed terminal for regular users. Commands: `help`, `whoami`, `ip`, `neofetch`, `contacts`, `wallpaper`, `taskbar-color`, `sizeit`, `rainbow`, `debugemail`. |
| **LobsterJuhanelius_review** | Dev-only inbox for `debugemail` reports filed via FoxShell.                                                                            |
| **Weather**                  | Open-Meteo client, auto-locate + manual location. Pixelated SVG weather glyphs (sun, rain, snow, fog, storm). 7-day forecast.          |
| **Autistic**                 | Upload images, see them dance with random funny keyframes (spin, wobble, jump, flip, bounce, weird, …). Spawn copies onto the desktop as draggable dancing pets. Override the app's own icon. |
| **Settings**                 | Frutiger Aero settings app. Wallpaper (URL/file/fit-mode/nausea/ambient-bubbles toggle). Taskbar (position/color/motion). Icons (5 themes: bubble/cute-worm/gothic/love/christmas). |
| **Notepad**                  | Plain text notepad with localStorage save. Black text on glassy paper.                                                                |
| **FoxCalligraphy**           | Per-OS font picker. The chosen font becomes `--kos-font`.                                                                              |

## 5. Roles + OS-level moderation

There are three roles: **dev**, **mod**, **user**.

- **dev** (Avrillen) — full god mode. Can ban/timeout anyone, delete any
  broadcast, set API keys, see the debug-mail inbox.
- **mod** — can ban/timeout users (not dev/other-mods), delete user posts
  in Tuning, run JuhaneliusShell.
- **user** — everyone else.

Dev/mod names get colored badges everywhere (dev = orange, mod = purple).
In Tuning, dev's avatar is replaced by a pixel-art **fox** sprite, mod's by
a pixel-art **shield** sprite — both shipped in `public/aero/`.

OS-level **ban** = banned account is renamed `BANNED0001..9999`, avatar
cleared, bio = reason. **Timeout** = `[TIME OUT]` red badge next to name
across every app, no profile mutation. Both are enforced server-side at
login + heartbeat — a banned user is evicted from their active session
within seconds.

## 6. Cross-cutting shared modules (the "OS-level" things)

These three sit in `public/` and are loaded by every social app. **Do not
duplicate their logic — call into them.**

- **`klux-osinfo.js`** — `KluxOSInfo.renderInline(profile)`,
  `renderCard(profile)`, `renderName(profile)`, `roleTag(role)`,
  `avatarUrl(profile)`. Every user pill, every card, every avatar lookup
  goes through here. Knows how to swap in the fox / shield for dev / mod.

- **`klux-emoji.js`** — `KluxEmoji.open({ editor, anchor })`. Shared floating
  emoji picker with category tabs (Smileys, People, Animals, Food, Travel,
  Sports, Objects, Symbols, **Flags**). Per-user recent list. Wired into
  Messenger DM compose, Chat composer, FoxEmail compose, Tuning compose,
  bio editor.

- **`klux-notify.js`** — `KluxNotify.bump(appId, opts)`, `reset(appId)`,
  `toggleSound(appId)`. Per-user notification counters (badges on desktop
  icons) + right-edge slide-in toasts. Tuning default silent, FoxEmail
  default audible — all toggleable per app.

- **`emoji-data.js`** — `KLUX_EMOJI` (categorized emoji), `KLUX_COUNTRIES`
  (ISO-2 list), `kluxFlagHtml(code)` (renders Twemoji image with badge
  fallback). The flag system uses jsdelivr-hosted Twemoji SVGs because
  Windows fonts can't render flag emoji as color.

Other shared CSS classes: `klux-bio-rich` (renders sanitized bio HTML),
`klux-name-{dev,mod,user}`, `klux-role-tag`, `klux-card`, `klux-inline`.

## 7. Visual identity — Frutiger Aero

Theme is the early-2000s "Frutiger Aero" look: glossy glass with backdrop
blur, sky/sun/water photographic wallpapers, bokeh, pixel-art icon accents,
bubble + fish ambient layer (toggleable, off by default for new users).
Color palette in `style.css`:

- Dev orange `#E67A1F`, mod purple `#7C3FBF`
- Aero blue `#1F70CC`, aero light `#9DD2FA`
- Tuning categories: bubble #1F70CC, shield #7C3FBF, engineering #2A8E2E,
  pan #C32616, golden-key #B8860B

5 swappable icon themes via `html[data-icon-theme]`: bubble / cute-worm /
gothic / love / christmas. Set in Settings → Icons.

## 8. Persistence — what's stored where

**Server-side** (single source of truth for cross-device data):
- `accounts.json` — usernames, hashed passwords, bios (now rich HTML),
  avatars, flags, roles, friends, inboxes, guild invites + join requests,
  `os_ban` / `os_timeout` snapshots.
- `data/guilds.json` — guild objects with members, roles, `max_token`,
  creator string.
- `data/broadcasts.json` — last 200 Tuning broadcasts incl. votes.
- `data/global_bans.json` / `global_kicks.json` / `global_mutes.json` /
  `global_roles.json` — chat-room moderation history.
- `data/giphy_config.json` / `api_keys.json` — dev-configured external keys.
- `data/broadcast_quota.json` — per-user daily Tuning quota.
- `data/debug_mail.json` — FoxShell bug reports.

**Client-side localStorage** (per-device user preferences):
- `kluxUser`, `kluxToken`, `kluxSavedLogins` — session
- `kosWallpaperUrl`, `kosWallpaperFit`, `kosWallpaperNausea`, `kosAeroAmbient`
- `kosTaskbarPos`, `kosTaskbarPosUserSet`, `kosTaskbarAccent`,
  `kosTaskbarMotion`, `kosTaskbarHidden`
- `kosIconPositionsV2`, `kosIconSizes`, `kosIconSizeable`, `kosIconTheme`
- `kosRainbow`, `kosFont`, `kosClock`
- `kosWeatherPref`
- `kosAutisticIcon:<user>`, `kosAutisticSpawns:<user>` — per-account
- `kosNotifyCount:<user>:<appId>`, `kosNotifySound:<user>:<appId>` — per-account
- `kluxBubbleTheme`, `kluxEmojiRecent`, `kluxForceFlag`, `kluxNotepad`
- `kosDances:<user>` — Autistic gallery, per-account
- `debug_mode_value` — JuhaneliusShell flag

## 9. LAN coordination — UDP types

Today the LAN uses these UDP broadcast types (port 41848). Each one
duplicates a `klux-*` event so peers stay in sync:

| Type                      | What it carries                                            |
|---------------------------|------------------------------------------------------------|
| `klux-login`              | login / heartbeat / logout for presence                    |
| `klux-account`            | full account sync (last-modified wins)                     |
| `klux-account-request`    | "send me your accounts" on startup                         |
| `klux-guild`              | guild create/update/delete sync                            |
| `klux-broadcast`          | a new Tuning broadcast                                     |
| `klux-broadcast-delete`   | delete a broadcast by id                                   |
| `klux-broadcast-vote`     | vote snapshot for a broadcast                              |
| `klux-mod`                | global ban/kick/mute action                                |
| `klux-role`               | custom global role create/assign                           |
| `klux-giphy`              | dev shares the Giphy API key                               |
| `klux-giphy-request`      | new device asks for the Giphy key                          |
| `klux-chat-announce`      | a chat server announcing itself (host/port/users)          |

## 10. Major features built (run-through)

**Account + session**: signup, login (with single-login lock + force-take-over),
heartbeat, OS-level ban/timeout/unban/untimeout with cooked-broadcast UI.
Flag picker. Bio editor with rich text + Giphy + emoji + jiggle/dance/drunk
spans + per-character fonts/colors.

**Chat**: host / join / leave / kick / ban / mute / role-grant. Voice
messages, image/gif/video attach, Giphy, emoji. Rich text composer with
font picker (per character), color picker (per character), jiggle / dance /
drunk text. Mention autocomplete `@user`. Owner persistence across minimize
+ profile edit.

**Tuning**: 5-category broadcast feed with toggleable filter pills, Reddit-
style upvote/downvote, role-gated delete (dev > mod > user), sender card
with avatar + role + flag + primary guild + rank, golden-key transfer
broadcasts on ownership changes, auto-events on login/logout/ban/timeout.
LAN UDP sync. Daily quota: 1/user, unlimited dev/mod.

**Pessenger**: configurable per-guild `max_token` (no upper limit),
auto-save role edits on blur, golden-key Rankings modal sorted by token
desc, transfer ownership flow (creator → any member), any-member
invitations by username, request-to-join from non-members, guild
join-request inbox in FoxEmail.

**FindSomeone / FoxEmail / Pessenger profile**: every social surface
renders the OS-level user info via `KluxOSInfo` — same role tag, same
flag image, same special dev/mod avatar.

**Desktop**: drag-and-drop icons (positions persist), marquee multi-select
(rubber-band), resize-mode (`sizeit on` in FoxShell), rainbow mode
(`rainbow on`), 5 icon themes, fit-mode wallpaper + nausea mode, taskbar
position (top default for new accounts) + accent color + wiggle/dance
motion, ambient bubbles + fish (off by default).

**Autistic**: upload images, get a dance-tile grid with 7 random funky
keyframes. Spawn unlimited dancing copies onto the desktop (per-account,
draggable, removable). Override the app's icon with any uploaded image.

**Weather**: Open-Meteo client with auto-locate + place search + manual
lat/lon. Pixel-art SVG glyphs for every weathercode. 7-day forecast.

**FoxShell** (user) + **JuhaneliusShell** (dev/mod): terminals with
commands above (section 4). The dev shell can `setapi` for Open-Meteo /
Giphy / GitHub and `checkapi` to ping each.

**Notifications**: KluxNotify badge counter on every desktop app icon,
right-edge slide-in toasts, per-app sound toggle, per-user counters.

## 11. Hosting status — UNRESOLVED

**The owner is behind CGNAT.** Cannot host KluxOS from their home internet.
The next step is to put `app.py` on a publicly-reachable computer so users
can visit a real domain.

**Owner already has**: the domain name.

**Owner has NOT done yet**: any hosting setup. They've signed up for nothing.

**Plan from previous session** (lives at
`C:\Users\MBNRC\.claude\plans\graceful-baking-canyon.md`): host on Oracle
Cloud Always-Free Ampere A1 VM behind Caddy reverse-proxy, migrate JSON
state into SQLite, optionally add a WebSocket pub/sub layer to replace UDP
for off-LAN clients. Plan was approved but execution is blocked on the
owner being unfamiliar with the deployment vocabulary.

**Important constraint**: the owner explicitly does NOT want technical
language. They asked for the hosting tutorial to be reframed multiple
times. They view KluxOS as a *social media website* (similar to Discord /
YouTube), not as an "OS that needs an OS host". Frame deployment work that
way.

**Important nuance about the project's nature**: the owner does NOT want
KluxOS treated as a serious production product. It's described as a
"vibes-and-friends" thing — fun, small scale, low stakes. So the
production-grade migration plan in the plan file is OVERKILL. A minimum
viable hosted version is: copy the existing `app.py` + `public/` + data
files onto a free VM, run it behind HTTPS, done. SQLite migration,
WebSocket pub/sub, LAN bridge — all defer until/unless usage grows.

## 12. Where another Claude session should pick up

1. **Skim** this file.
2. **Read** the existing plan at
   `C:\Users\MBNRC\.claude\plans\graceful-baking-canyon.md` for the
   high-ambition version of the migration.
3. **Match scope to the owner's vibe**: vibes-and-friends, not production.
   Default to "the smallest thing that works".
4. **Communicate without jargon**. Words like "DNS", "SSH", "VM", "WebSocket",
   "schema migration" — define them in plain English the first time, then
   only if necessary. The owner has explicitly asked to stop "nerd talking"
   multiple times.
5. **Concrete actions over architecture**: when in doubt, give a numbered
   step-by-step the owner can copy-paste. The owner is on Windows.
6. **No GitHub assumption**. The owner doesn't use Git workflows. Files
   live at `E:\ttx\Chat UI\`. Treat deployment as "upload these files to
   the server" rather than "git push".

## 13. Open questions a future session may need to ask

- Final choice of host (Oracle Cloud free is in the plan, but Railway /
  Render / Fly.io / Replit free tiers are also viable and have simpler
  onboarding flows that might suit the owner better).
- Whether to do the SQLite migration at all, or to keep the JSON files
  and just add periodic backups.
- Whether the LAN-discovery UDP layer should be kept (offline LAN parties)
  or dropped entirely (everyone goes through the hub).
- How to test deployment without burning credit cards — Oracle requires a
  card for ID even on the free tier. Some owners are not comfortable with
  that. Consider Replit or Glitch as alternatives that don't ask.

---

*End of context document. Last updated during the session where the owner
asked to summarize all build progress into a single file for handoff.*
