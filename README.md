# MyGameList

Track the games you have played, their status, and every replay with its own tags and challenges.
One server, several users, three clients: web, Android and terminal.

| Folder | What it is | Built with |
| --- | --- | --- |
| `server/` | API, SQLite database and IGDB sync. Also serves the web client | Node, Hono, `node:sqlite` |
| `web/` | Web client, and the Android app in `web/android` | React, MUI, Capacitor |
| `tui/` | Terminal client with covers (Kitty graphics) | Rust, ratatui |
| `shared/` | Types shared by the server and the web client | TypeScript |

Statuses: Pendiente, Jugando, Pausa, Jugado, Platinado, Abandonado.

## IGDB keys

Game data comes from IGDB, which uses Twitch accounts:

1. Register an application at <https://dev.twitch.tv/console/apps> (OAuth redirect `http://localhost`, type *Confidential*).
2. Copy `.env.example` to `.env` and fill in `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET`.

Games in someone's list are refreshed from IGDB once a week.

Any user can also add games that IGDB does not have, from the search page or with `a` in the terminal.
Everyone on the server finds them, and only the user who added a game can edit or delete it.

## Run the server in Termux

The release is one file plus the web client, and it only needs Node 24 or newer. Build it on your computer:

```bash
pnpm install
pnpm release
```

Copy `release/mygamelist-server.tar.gz` to the phone, then in Termux:

```bash
pkg install nodejs-lts
tar xzf mygamelist-server.tar.gz
cd mygamelist-server
cp .env.example .env   # and add your IGDB keys
./start.sh
```

Open `http://localhost:3000` on the phone, or the phone's address from another device.
Run `termux-wake-lock` first to keep it alive with the screen off.

To update, unpack a new release over the old folder. Your data is in `data/` and `.env`, which the release does not contain.
Stop the server before copying `data/` as a backup.

### Settings (`.env`)

| Name | Default | |
| --- | --- | --- |
| `PORT` | `3000` | |
| `HOST` | `0.0.0.0` | `127.0.0.1` accepts only this device |
| `DATA_DIR` | `data` | Where the database lives |
| `REGISTRATION` | `open` | `closed` stops new sign-ups once the first user exists |

The server speaks plain HTTP. Keep it on your home network or a VPN, or put an HTTPS proxy in front of it.

## Android app

```bash
pnpm android
```

This needs the Android SDK and JDK 21, and creates `release/mygamelist.apk`, signed with your debug key.
Type the server's address when signing in: `localhost:3000` if it runs in Termux on the same phone.
Android 17 asks for access to nearby devices; without it, the app cannot reach a server on your network.

## Terminal client

```bash
cargo install --path tui
mygamelist
```

Press `?` for the keys. Covers need a terminal with Kitty graphics, such as Kitty or Ghostty; others get coloured blocks.

## Development

```bash
pnpm dev        # server on 3000 and web client with hot reload on 5173
pnpm demo       # server with a few sample games, no IGDB keys needed (data in data/demo)
pnpm test       # server and TUI tests
pnpm typecheck
```
