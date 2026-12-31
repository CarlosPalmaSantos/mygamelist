#!/usr/bin/env sh
# Installs the MyGameList server, or updates it to the latest release and restarts it.
# Run it from the server's folder, or download and run it anywhere to install in ./mygamelist-server.
# It never touches data/ or .env.

# The braces make the shell read everything first, because this file replaces itself.
{
set -eu

releases=${MYGAMELIST_RELEASES:-https://github.com/CarlosPalmaSantos/mygamelist/releases}

cd "$(dirname "$0")"
if [ ! -f server.mjs ]; then
  mkdir -p mygamelist-server
  cd mygamelist-server
fi
dir=$(pwd)

# "latest" redirects to the page of the newest version.
latest=$(curl -fsSL -o /dev/null -w '%{url_effective}' "$releases/latest")
latest=${latest##*/v}
current=$(cat VERSION 2>/dev/null || echo ninguna)
if [ "$current" = "$latest" ]; then
  echo "Ya tienes la última versión ($current)."
  exit 0
fi

echo "Descargando la versión $latest (instalada: $current)..."
tmp=.update
rm -rf "$tmp"
mkdir "$tmp"
trap 'rm -rf "$dir/$tmp"' EXIT
curl -fsSL -o "$tmp/server.tar.gz" "$releases/download/v$latest/mygamelist-server.tar.gz"
tar -xzf "$tmp/server.tar.gz" -C "$tmp"
new=$tmp/mygamelist-server
[ -f "$new/server.mjs" ] && [ -f "$new/web/index.html" ] || { echo "La descarga está incompleta, no se ha cambiado nada." >&2; exit 1; }

[ ! -d web ] || mv web "$tmp/old-web"
for item in web server.mjs start.sh update.sh .env.example VERSION; do
  [ ! -e "$new/$item" ] || mv -f "$new/$item" "$item"
done
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Pon tus claves de IGDB en $dir/.env"
fi

# The running server leaves its process id here, and restarts itself on USR2.
pid=$(cat data/server.pid 2>/dev/null || true)
if [ -n "$pid" ] && tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | grep -q 'server\.mjs'; then
  kill -USR2 "$pid"
  echo "Versión $latest instalada y servidor reiniciado."
else
  echo "Versión $latest instalada. Si el servidor está en marcha, páralo con Ctrl+C."
  echo "Para arrancarlo: cd $dir && ./start.sh"
fi
exit 0
}
