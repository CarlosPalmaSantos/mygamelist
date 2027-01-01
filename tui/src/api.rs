//! Client for the mygamelist server. Every call blocks, so run them off the UI thread.

use std::collections::{HashMap, HashSet};
use std::{fs, io, path::PathBuf, time::Duration};

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use crate::lang::{Lang, tr, trf};
use ureq::{Agent, http::Request};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Pending,
    Playing,
    Paused,
    Played,
    Platinum,
    Dropped,
}

impl Status {
    pub const ALL: [Status; 6] =
        [Self::Pending, Self::Playing, Self::Paused, Self::Played, Self::Platinum, Self::Dropped];

    pub fn label(self) -> &'static str {
        match self {
            Self::Pending => tr("Pendiente", "Pending"),
            Self::Playing => tr("Jugando", "Playing"),
            Self::Paused => tr("Pausa", "Paused"),
            Self::Played => tr("Jugado", "Played"),
            Self::Platinum => tr("Platinado", "Platinum"),
            Self::Dropped => tr("Abandonado", "Dropped"),
        }
    }

    pub fn icon(self) -> &'static str {
        match self {
            Self::Pending => "○",
            Self::Playing => "▶",
            Self::Paused => "‖",
            Self::Played => "✓",
            Self::Platinum => "★",
            Self::Dropped => "✗",
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub id: i64,
    pub name: String,
    pub summary: Option<String>,
    pub cover: Option<String>,
    pub release_date: Option<String>,
    pub genres: Vec<String>,
    pub platforms: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: i64,
    pub name: String,
    /// `None` for general tags, otherwise the game the challenge belongs to.
    pub game_id: Option<i64>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playthrough {
    pub id: i64,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub notes: String,
    pub tags: Vec<Tag>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameDetail {
    pub game: Game,
    /// True when the user added this game.
    pub editable: bool,
    pub status: Option<Status>,
    pub playthroughs: Vec<Playthrough>,
    pub available_tags: Vec<Tag>,
    /// The user's folders holding the game; servers older than folders do not say.
    #[serde(default)]
    pub folder_ids: Vec<i64>,
    /// The collections holding the game.
    #[serde(default)]
    pub collections: Vec<Named>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Named {
    pub name: String,
}

/// The user's own private folder.
#[derive(Clone, Debug, Deserialize)]
pub struct Folder {
    pub id: i64,
    pub name: String,
}

/// Related games, such as a saga, that everyone on the server sees.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub owner: String,
    pub mine: bool,
    /// For its author and administrators; everyone else proposes changes.
    pub can_edit: bool,
    pub following: bool,
    pub games: usize,
    pub done: usize,
    /// Secondary games, and those of them finished; `games` and `done` count the main ones.
    pub extras: usize,
    pub extras_done: usize,
    /// True while the viewer is playing through it.
    pub playing: bool,
    pub next: Option<Next>,
    /// Proposals waiting for the viewer's decision.
    pub pending: usize,
}

/// What to do to a collection, applied at once or proposed.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Changes {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub add: Vec<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub remove: Vec<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub secondary: Vec<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub main: Vec<i64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub orders: Vec<OrderChange>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub versions: Vec<VersionChange>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct Next {
    pub name: String,
}

/// How the user is playing through a collection.
#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Run {
    /// `None` follows the release dates.
    pub order: Option<i64>,
    /// Whether secondary games are among the next ones.
    pub secondary: bool,
}

/// The other versions of a game of the collection, replacing those it had.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct VersionChange {
    pub game: i64,
    pub alternatives: Vec<i64>,
}

/// The other ways to play a game of a collection, and which one the user sees.
#[derive(Clone, Debug, Default)]
pub struct Versions {
    pub others: Vec<Row>,
    pub shown: i64,
    pub chosen: bool,
}

/// Without an id it is a new order.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct OrderChange {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub games: Vec<i64>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub delete: bool,
}

/// A way to play through a collection, with the games it picks.
#[derive(Clone, Debug, Deserialize)]
pub struct Order {
    pub id: i64,
    pub name: String,
    pub games: Vec<i64>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Proposal {
    pub id: i64,
    pub author: String,
    pub mine: bool,
    pub changes: Changes,
    /// The games the changes speak of.
    pub games: Vec<Game>,
    pub note: String,
    /// "pending", "accepted" or "rejected".
    pub status: String,
}

#[derive(Clone, Debug, Default)]
pub struct CollectionDetail {
    pub collection: Collection,
    /// In the collection's order.
    pub rows: Vec<Row>,
    pub secondary: HashSet<i64>,
    pub orders: Vec<Order>,
    /// By the id of the game in `rows`, for those that have other versions.
    pub versions: HashMap<i64, Versions>,
    pub run: Option<Run>,
    /// While playing: the games to play, the current one first, by their id in `rows`.
    pub upcoming: Vec<i64>,
    pub skipped: HashSet<i64>,
    pub proposals: Vec<Proposal>,
}

impl CollectionDetail {
    /// The games of an order, or all of them without one, each as the version the user sees.
    pub fn ordered(&self, order: Option<i64>) -> Vec<Row> {
        match self.orders.iter().find(|o| Some(o.id) == order) {
            Some(o) => o.games.iter().filter_map(|id| self.rows.iter().find(|r| r.game.id == *id)).map(|r| self.shown(r)).collect(),
            None => self.rows.iter().map(|r| self.shown(r)).collect(),
        }
    }

    fn shown(&self, row: &Row) -> Row {
        let version = self.versions.get(&row.game.id).and_then(|v| v.others.iter().find(|o| o.game.id == v.shown));
        version.unwrap_or(row).clone()
    }

    /// The id the collection lists, for any version of a game.
    pub fn place_of(&self, id: i64) -> i64 {
        self.versions.iter().find(|(_, v)| v.others.iter().any(|o| o.game.id == id)).map_or(id, |(place, _)| *place)
    }

    /// Every version of a game, the listed one first.
    pub fn all_versions(&self, place: i64) -> Vec<&Row> {
        let own = self.rows.iter().find(|r| r.game.id == place);
        own.into_iter().chain(self.versions.get(&place).into_iter().flat_map(|v| &v.others)).collect()
    }

    pub fn finished(&self, place: i64) -> bool {
        self.all_versions(place).iter().any(|r| matches!(r.status, Some(Status::Played | Status::Platinum)))
    }
}

/// A line of the list: a game of the user's library, or a search result.
#[derive(Clone, Debug)]
pub struct Row {
    pub game: Game,
    pub status: Option<Status>,
    pub playthroughs: usize,
    pub tags: Vec<String>,
}

/// A game as the server lists it outside the library, with the viewer's status.
#[derive(Deserialize)]
struct Hit {
    #[serde(flatten)]
    game: Game,
    status: Option<Status>,
}

impl From<Hit> for Row {
    fn from(hit: Hit) -> Self {
        Self { game: hit.game, status: hit.status, playthroughs: 0, tags: vec![] }
    }
}

#[derive(Debug)]
pub enum Error {
    /// The session is no longer valid.
    SignedOut,
    Other(String),
}

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Session {
    pub server: String,
    pub username: String,
    pub token: String,
    /// `None` until the user picks one, to follow the terminal's locale.
    #[serde(default)]
    pub lang: Option<Lang>,
}

impl Session {
    fn path() -> Option<PathBuf> {
        let dir = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".config")))?;
        Some(dir.join("mygamelist/session.json"))
    }

    pub fn load() -> Self {
        Self::path()
            .and_then(|p| fs::read(p).ok())
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    /// The file holds a token, so only its owner may read it.
    pub fn save(&self) -> io::Result<()> {
        use std::{io::Write, os::unix::fs::OpenOptionsExt};
        let path = Self::path().ok_or(io::ErrorKind::NotFound)?;
        fs::create_dir_all(path.parent().unwrap())?;
        let mut file = fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
        file.write_all(&serde_json::to_vec(self)?)
    }
}

#[derive(Clone)]
pub struct Api {
    agent: Agent,
    pub session: Session,
}

impl Api {
    pub fn new(session: Session) -> Self {
        let config = Agent::config_builder()
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs(20)))
            .build();
        Self { agent: config.into(), session }
    }

    fn request<T: DeserializeOwned>(&self, method: &str, path: &str, body: Option<Value>) -> Result<T> {
        let mut req = Request::builder().method(method).uri(format!("{}/api{path}", self.session.server))
            .header("Accept-Language", Lang::current().code());
        if !self.session.token.is_empty() {
            req = req.header("Authorization", format!("Bearer {}", self.session.token));
        }
        let sent = match body {
            Some(json) => req
                .header("Content-Type", "application/json")
                .body(json.to_string())
                .map_err(|_| Error::Other(tr("Dirección de servidor no válida", "Invalid server address").into()))
                .map(|r| self.agent.run(r)),
            None => req
                .body(())
                .map_err(|_| Error::Other(tr("Dirección de servidor no válida", "Invalid server address").into()))
                .map(|r| self.agent.run(r)),
        }?;
        let mut res = sent.map_err(|e| Error::Other(trf!("No se puede conectar con el servidor ({e})", "Cannot reach the server ({e})")))?;
        let status = res.status().as_u16();
        let text = res.body_mut().read_to_string().map_err(|e| Error::Other(e.to_string()))?;
        if status >= 400 {
            if status == 401 && !self.session.token.is_empty() {
                return Err(Error::SignedOut);
            }
            let message = serde_json::from_str::<Value>(&text).ok().and_then(|v| Some(v["error"].as_str()?.to_owned()));
            return Err(Error::Other(message.unwrap_or(trf!("El servidor respondió {status}", "The server answered {status}"))));
        }
        let text = if text.is_empty() { "null" } else { &text };
        serde_json::from_str(text).map_err(|_| Error::Other(tr("Respuesta inesperada del servidor", "Unexpected answer from the server").into()))
    }

    pub fn sign_in(server: &str, username: &str, password: &str, register: bool) -> Result<Session> {
        #[derive(Deserialize)]
        struct User {
            username: String,
        }
        #[derive(Deserialize)]
        struct Auth {
            token: String,
            user: User,
        }
        let server = normalize_server(server);
        let api = Self::new(Session { server: server.clone(), ..Default::default() });
        let path = if register { "/auth/register" } else { "/auth/login" };
        let auth: Auth = api.request("POST", path, Some(json!({ "username": username, "password": password })))?;
        Ok(Session { server, username: auth.user.username, token: auth.token, lang: None })
    }

    pub fn sign_out(&self) -> Result<()> {
        self.request("POST", "/auth/logout", None)
    }

    pub fn library(&self) -> Result<Vec<Row>> {
        #[derive(Deserialize)]
        struct Entry {
            game: Game,
            status: Status,
            playthroughs: usize,
            tags: Vec<Tag>,
        }
        let entries: Vec<Entry> = self.request("GET", "/library", None)?;
        Ok(entries
            .into_iter()
            .map(|e| Row {
                game: e.game,
                status: Some(e.status),
                playthroughs: e.playthroughs,
                tags: e.tags.into_iter().map(|t| t.name).collect(),
            })
            .collect())
    }

    /// Returns the games and whether they came from IGDB rather than only the server's own copy.
    pub fn search(&self, query: &str) -> Result<(Vec<Row>, bool)> {
        #[derive(Deserialize)]
        struct Found {
            source: String,
            games: Vec<Hit>,
        }
        let found: Found = self.request("GET", &format!("/games/search?q={}", encode(query)), None)?;
        Ok((found.games.into_iter().map(Row::from).collect(), found.source == "igdb"))
    }

    pub fn game(&self, id: i64) -> Result<GameDetail> {
        self.request("GET", &format!("/games/{id}"), None)
    }

    /// Adds a game, or changes one the user added.
    pub fn save_game(&self, id: Option<i64>, input: Value) -> Result<Game> {
        match id {
            None => self.request("POST", "/games", Some(input)),
            Some(id) => self.request("PATCH", &format!("/games/{id}"), Some(input)),
        }
    }

    pub fn set_status(&self, id: i64, status: Status) -> Result<()> {
        self.request("PUT", &format!("/library/{id}"), Some(json!({ "status": status })))
    }

    pub fn remove(&self, id: i64) -> Result<()> {
        self.request("DELETE", &format!("/library/{id}"), None)
    }

    pub fn save_playthrough(&self, game: i64, id: Option<i64>, input: Value) -> Result<()> {
        let _: Value = match id {
            None => self.request("POST", &format!("/games/{game}/playthroughs"), Some(input))?,
            Some(id) => self.request("PATCH", &format!("/playthroughs/{id}"), Some(input))?,
        };
        Ok(())
    }

    pub fn delete_playthrough(&self, id: i64) -> Result<()> {
        self.request("DELETE", &format!("/playthroughs/{id}"), None)
    }

    pub fn add_tag(&self, name: &str, game: Option<i64>) -> Result<Tag> {
        self.request("POST", "/tags", Some(json!({ "name": name, "gameId": game })))
    }

    pub fn folders(&self) -> Result<Vec<Folder>> {
        self.request("GET", "/folders", None)
    }

    pub fn collections(&self) -> Result<Vec<Collection>> {
        self.request("GET", "/collections", None)
    }

    pub fn collection(&self, id: i64) -> Result<CollectionDetail> {
        #[derive(Deserialize)]
        struct Detail {
            #[serde(flatten)]
            collection: Collection,
            items: Vec<Item>,
            orders: Vec<Order>,
            proposals: Vec<Proposal>,
            run: Option<Run>,
            upcoming: Vec<i64>,
        }
        #[derive(Deserialize)]
        struct Item {
            #[serde(flatten)]
            hit: Hit,
            secondary: bool,
            versions: Vec<Hit>,
            shown: i64,
            chosen: bool,
            skipped: bool,
        }
        let detail: Detail = self.request("GET", &format!("/collections/{id}"), None)?;
        let secondary = detail.items.iter().filter(|i| i.secondary).map(|i| i.hit.game.id).collect();
        let skipped = detail.items.iter().filter(|i| i.skipped).map(|i| i.hit.game.id).collect();
        let mut versions = HashMap::new();
        let mut rows = vec![];
        for item in detail.items {
            if !item.versions.is_empty() {
                let others = item.versions.into_iter().map(Row::from).collect();
                versions.insert(item.hit.game.id, Versions { others, shown: item.shown, chosen: item.chosen });
            }
            rows.push(Row::from(item.hit));
        }
        Ok(CollectionDetail { collection: detail.collection, rows, secondary, orders: detail.orders, versions, run: detail.run, upcoming: detail.upcoming, skipped, proposals: detail.proposals })
    }

    pub fn versions(&self, game: i64) -> Result<Vec<Game>> {
        self.request("GET", &format!("/games/{game}/versions"), None)
    }

    /// `None` goes back to choosing by the user's list.
    pub fn pick_version(&self, collection: i64, place: i64, version: Option<i64>) -> Result<()> {
        self.request("PUT", &format!("/collections/{collection}/versions/{place}"), Some(json!({ "version": version })))
    }

    pub fn play(&self, id: i64, order: Option<i64>, secondary: bool) -> Result<()> {
        self.request("PUT", &format!("/collections/{id}/run"), Some(json!({ "order": order, "secondary": secondary })))
    }

    pub fn stop_playing(&self, id: i64) -> Result<()> {
        self.request("DELETE", &format!("/collections/{id}/run"), None)
    }

    pub fn skip(&self, id: i64, game: i64, on: bool) -> Result<()> {
        let method = if on { "PUT" } else { "DELETE" };
        self.request(method, &format!("/collections/{id}/skips/{game}"), None)
    }

    pub fn create_collection(&self, changes: &Changes) -> Result<()> {
        let _: Value = self.request("POST", "/collections", Some(json!(changes)))?;
        Ok(())
    }

    pub fn change_collection(&self, id: i64, changes: &Changes) -> Result<()> {
        let _: Value = self.request("PATCH", &format!("/collections/{id}"), Some(json!(changes)))?;
        Ok(())
    }

    pub fn propose(&self, id: i64, changes: &Changes, note: &str) -> Result<()> {
        let mut body = json!(changes);
        body["note"] = note.into();
        self.request("POST", &format!("/collections/{id}/proposals"), Some(body))
    }

    pub fn delete_collection(&self, id: i64) -> Result<()> {
        self.request("DELETE", &format!("/collections/{id}"), None)
    }

    pub fn follow(&self, id: i64, follow: bool) -> Result<()> {
        let method = if follow { "PUT" } else { "DELETE" };
        self.request(method, &format!("/collections/{id}/follow"), None)
    }

    pub fn decide(&self, id: i64, proposal: i64, accept: bool) -> Result<()> {
        let verb = if accept { "accept" } else { "reject" };
        self.request("POST", &format!("/collections/{id}/proposals/{proposal}/{verb}"), None)
    }

    pub fn withdraw(&self, id: i64, proposal: i64) -> Result<()> {
        self.request("DELETE", &format!("/collections/{id}/proposals/{proposal}"), None)
    }

    pub fn folder(&self, id: i64) -> Result<(Folder, Vec<Row>)> {
        #[derive(Deserialize)]
        struct Detail {
            #[serde(flatten)]
            folder: Folder,
            items: Vec<Hit>,
        }
        let detail: Detail = self.request("GET", &format!("/folders/{id}"), None)?;
        Ok((detail.folder, detail.items.into_iter().map(Row::from).collect()))
    }

    pub fn create_folder(&self, name: &str) -> Result<Folder> {
        self.request("POST", "/folders", Some(json!({ "name": name })))
    }

    pub fn update_folder(&self, id: i64, input: Value) -> Result<()> {
        let _: Value = self.request("PATCH", &format!("/folders/{id}"), Some(input))?;
        Ok(())
    }

    pub fn delete_folder(&self, id: i64) -> Result<()> {
        self.request("DELETE", &format!("/folders/{id}"), None)
    }

    pub fn set_in_folder(&self, folder: i64, game: i64, inside: bool) -> Result<()> {
        let method = if inside { "PUT" } else { "DELETE" };
        self.request(method, &format!("/folders/{folder}/games/{game}"), None)
    }

    /// Added games keep their cover on the server; the rest come from IGDB.
    pub fn cover(&self, cover: &str) -> Option<image::DynamicImage> {
        let url = if cover.starts_with('/') {
            format!("{}{cover}", self.session.server)
        } else {
            format!("https://images.igdb.com/igdb/image/upload/t_cover_big/{}.jpg", encode(cover))
        };
        let mut res = self.agent.get(&url).call().ok()?;
        image::load_from_memory(&res.body_mut().read_to_vec().ok()?).ok()
    }
}

fn normalize_server(input: &str) -> String {
    let text = input.trim().trim_end_matches('/');
    if text.starts_with("http://") || text.starts_with("https://") { text.into() } else { format!("http://{text}") }
}

fn encode(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_addresses_and_queries() {
        assert_eq!(normalize_server(" 192.168.1.5:3000/ "), "http://192.168.1.5:3000");
        assert_eq!(normalize_server("https://juegos.example"), "https://juegos.example");
        assert_eq!(encode("Pokémon & más"), "Pok%C3%A9mon%20%26%20m%C3%A1s");
    }
}
