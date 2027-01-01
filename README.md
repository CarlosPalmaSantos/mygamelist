# MyGameList

Track the games you have played, their status, and every replay with its own tags and challenges.
One server, several users, three clients: web, Android and terminal.

## Folders and collections

**Folders** are private: they are your own way to organise the games in your list, and live in *My games*. A game shows in a folder while it has a status.

**Collections** are related games, such as a saga, that everyone on the server sees, listed by release date. Each game is main or secondary; secondary ones are marked apart, can be hidden, and your progress counts them separately. A game of a collection can hold other versions (remakes, remasters…): open them from the game itself, where IGDB's suggestions and a search for its name are ready, and a game already in the collection can be moved in as a version of another. Each user sees the one in their list or the one they pick, and finishing any of them counts. A collection can also have other play orders (chronological, story…), each with the games it picks, which you sort by dragging. **Play** a collection to see the order you are following, the game that comes next and the one after it; you can skip games, and choose whether secondary ones come up. You can follow collections. Anyone can create one. Only its author and the administrators change it; everyone else proposes changes (games, orders, name or description), which they accept or reject.

Forms with unsaved changes ask before being closed. The web and Android clients use [Catppuccin](https://catppuccin.com): Latte when light, Mocha when dark.

The first account of the server is its administrator, and can name others in *Account* on the web.

| Folder | What it is | Built with |
| --- | --- | --- |
| `server/` | API, SQLite database and IGDB sync. Also serves the web client | Node, Hono, `node:sqlite` |
| `web/` | Web client, and the Android app in `web/android` | React, MUI, Capacitor |
| `tui/` | Terminal client with covers (Kitty graphics) | Rust, ratatui |
| `shared/` | Types shared by the server and the web client | TypeScript |

Statuses: Pending, Playing, Paused, Played, Platinum, Dropped.

The three clients are in English and Spanish. They follow the language of the system, until you pick one in Account, or with `F2` in the terminal.

## Download

Everything comes ready to use in the [latest release](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest):

| File | For |
| --- | --- |
| [`mygamelist-server.tar.gz`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-server.tar.gz) | Server with the web client, for Termux or any Linux computer with Node 24 or newer |
| [`mygamelist.apk`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist.apk) | Android app |
| [`mygamelist-tui-linux-x64.tar.gz`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-tui-linux-x64.tar.gz) | Terminal client for Linux on Intel or AMD |
| [`mygamelist-tui-linux-arm64.tar.gz`](https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-tui-linux-arm64.tar.gz) | Terminal client for Linux on ARM, such as a Raspberry Pi |

## IGDB keys

Game data comes from IGDB, which uses Twitch accounts:

1. Register an application at <https://dev.twitch.tv/console/apps> (OAuth redirect `http://localhost`, type *Confidential*).
2. Put its keys in the server's `.env` file, as `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET`. `.env.example` is the template.

Games in someone's list are refreshed from IGDB once a week.

Any user can also add games that IGDB does not have, from the search page or with `a` in the terminal.
Everyone on the server finds them, and only the user who added a game can edit or delete it.

## Run the server in Termux

```bash
pkg install nodejs-lts curl
curl -LO https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/update.sh
sh update.sh
```

This installs it in `mygamelist-server`. Add your IGDB keys to its `.env` file, then start it:

```bash
cd mygamelist-server
./start.sh
```

Open `http://localhost:3000` on the phone, or the phone's address from another device.
Run `termux-wake-lock` first to keep it alive with the screen off.

### Update

Run this in the server's folder, for example from a second Termux session:

```bash
./update.sh
```

It downloads the latest release and restarts the server, keeping `data/` and `.env`.
Version 1.0.0 does not include it, so download it into that folder once with the `curl` command above.
The Account page of the web client shows the version the server is running.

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

On Arch Linux, install it from [magin-repos](https://github.com/CarlosPalmaSantos/magin-repos) and run `mygamelist`:

```bash
sudo pacman -Sy mygamelist-tui
```

Elsewhere, unpack the download for your system and run it:

```bash
curl -L https://github.com/CarlosPalmaSantos/mygamelist/releases/latest/download/mygamelist-tui-linux-x64.tar.gz | tar xz
./mygamelist
```

Press `?` for the keys. `/` filters the list on screen, and `b` searches all games. `c` opens the collections. Inside one, `p` plays it in the order on screen (again to stop), `i` takes secondary games in or out of what comes next, `S` skips the selected game, `o` changes the order, `O` edits the orders, `v` picks the version of a game and `V` edits its versions, `m` follows it, `E` edits it or proposes changes and `P` shows the proposals. In the editor `s` marks a game secondary and `v` edits its versions; in the orders screen `n` adds an order, `c` copies one into it and `x` deletes it. `F` opens your folders and `f` puts the selected game in them. Covers need a terminal with Kitty graphics, such as Kitty or Ghostty; others get coloured blocks. It uses Catppuccin Latte or Mocha after your terminal's background; set `MYGAMELIST_THEME=latte` or `mocha` to choose.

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
