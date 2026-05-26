# Klux Chat Y2K (Python edition)

LAN-based chat with a Y2K / MSN Messenger / Windows XP look. Each
person runs the app on their own device. To talk to others, you join
a server hosted by someone on your LAN — or host your own.

Pure **Python 3 standard library** — no `pip install`, no Node, no
compilation.

## Features

- Sign up / sign in (stored per device in `accounts.json`, passwords PBKDF2-hashed)
- Profile picture + bio (editable)
- Server list, auto-discovered on the LAN via UDP broadcast
- Self-host: spin up a chat server on your own PC; it lives only while your app runs
- Real-time chat with images (HTTP long-polling, no WebSockets/Socket.IO needed)
- 2000s look: Frutiger Aero gradients, beveled buttons, marquee, MSN buddy icon

## Requirements

- Python 3.10+ (3.14 confirmed working)
- A LAN (Wi-Fi or wired) where UDP broadcast is allowed

## Run

```
python app.py
```

Then open <http://localhost:3000> in your browser.

Repeat on each device that wants to chat. (The first time, Windows
Firewall will ask to allow Python — say yes for **Private networks**.)

## Hosting

1. Sign in.
2. On the server list screen, click **Host New Server**.
3. Pick a name; other devices will see it within a few seconds.

Click **Stop Hosting** to take your server offline.

## Joining

1. Sign in.
2. Wait for the server list to populate (auto-refreshes every 3s).
3. Click **Enter** next to the server you want.

You only see the chat room once you've joined a server or started hosting.

## Files / layout

```
Chat UI/
├── app.py             ← main Python program (UI server, discovery, hosting)
├── accounts.json      ← user accounts (auto-created)
├── uploads/           ← profile pictures (auto-created)
├── public/
│   ├── index.html     ← launcher (login/signup, server list, host dialog)
│   ├── chat.html      ← chat room
│   ├── style.css
│   ├── app.js         ← launcher client
│   └── chat.js        ← chat client (HTTP polling)
└── README.md
```

## Ports

| Port  | Proto | Purpose                              |
|-------|-------|--------------------------------------|
| 3000  | TCP   | Launcher UI (local browser)          |
| 4000  | TCP   | Chat server (only when hosting)      |
| 41848 | UDP   | LAN discovery broadcast              |

## Notes

- Your identity lives on your own device — when you join someone else's
  server, they receive only your screen name, bio, and avatar (sent
  as a data URL so remote users can see it without reaching back to you).
- Chat history is kept in memory on the host. When the host stops, the
  room is gone.
- This is meant for a friendly LAN. There is no end-to-end encryption.
- If discovery doesn't work, check that your Wi-Fi / router doesn't
  block UDP broadcast (most home networks allow it; some "guest" or
  "client isolation" Wi-Fi modes block it).
