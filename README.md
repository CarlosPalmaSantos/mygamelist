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

## Download

Everything comes ready to use in the [latest release](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest):

| File | For |
| --- | --- |
| [`mygamelist-server.tar.gz`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-server.tar.gz) | Server with the web client, for Termux or any computer with Node 24 or newer |
| [`mygamelist.apk`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist.apk) | Android app |
| [`mygamelist-tui-linux-x64.tar.gz`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-tui-linux-x64.tar.gz) | Terminal client for Linux on Intel or AMD |
| [`mygamelist-tui-linux-arm64.tar.gz`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-tui-linux-arm64.tar.gz) | Terminal client for Linux on ARM, such as a Raspberry Pi |
| [`mygamelist-tui-termux-arm64.tar.gz`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-tui-termux-arm64.tar.gz) | Terminal client for Termux |

## IGDB keys

Game data comes from IGDB, which uses Twitch accounts:

1. Register an application at <https://dev.twitch.tv/console/apps> (OAuth redirect `http://localhost`, type *Confidential*).
2. Put its keys in the server's `.env` file, as `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET`. `.env.example` is the template.

Games in someone's list are refreshed from IGDB once a week.

Any user can also add games that IGDB does not have, from the search page or with `a` in the terminal.
Everyone on the server finds them, and only the user who added a game can edit or delete it.

## Run the server in Termux

```bash
pkg install nodejs-lts
curl -LO https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-server.tar.gz
tar xzf mygamelist-server.tar.gz
cd mygamelist-server
cp .env.example .env   # and add your IGDB keys
./start.sh
```

Open `http://localhost:3000` on the phone, or the phone's address from another device.
Run `termux-wake-lock` first to keep it alive with the screen off.

To update, download and unpack the new release over the old folder. Your data is in `data/` and `.env`, which the release does not contain.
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

Install [`mygamelist.apk`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist.apk) on the phone.
Type the server's address when signing in: `localhost:3000` if it runs in Termux on the same phone.
Android 17 asks for access to nearby devices; without it, the app cannot reach a server on your network.

## Terminal client

Unpack the download for your system and run it:

```bash
curl -L https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-tui-linux-x64.tar.gz | tar xz
./mygamelist
```

Press `?` for the keys. Covers need a terminal with Kitty graphics, such as Kitty or Ghostty; others get coloured blocks.

## Development

```bash
pnpm dev        # server on 3000 and web client with hot reload on 5173
pnpm demo       # server with a few sample games, no IGDB keys needed (data in data/demo)
pnpm test       # server and TUI tests
pnpm typecheck
```

To build the downloads yourself, into `release/`:

```bash
pnpm install
pnpm release              # server and web client
pnpm android              # Android app; needs the Android SDK and JDK 21
cargo install --path tui  # terminal client
```

### Publish a version

GitHub Actions tests and builds everything on each push to `main`. A version tag also publishes a release:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The first time, run `pnpm android:key`. It creates the key that signs the app and saves it in the repository's secrets.
Back up `~/.config/mygamelist-android-key`: Android only accepts updates signed with that same key.
