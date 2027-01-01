//! Application state and key handling. Network calls run on threads and report back as `Msg`.

mod collections;
mod folders;

pub use collections::{CollectionMenu, Editor, EditorFocus};
pub use folders::{FolderMenu, Listing};

use std::{
    cmp::Reverse,
    collections::{HashMap, HashSet},
    sync::mpsc::Sender,
    thread,
    time::{Duration, Instant},
};

use ratatui::{
    crossterm::event::{Event, KeyCode, KeyEvent, KeyEventKind, KeyModifiers},
    widgets::{ListState, TableState},
};
use ratatui_image::{picker::Picker, protocol::StatefulProtocol};
use serde_json::json;

use crate::{
    api::{Api, Collection, CollectionDetail, Error, Folder, Game, GameDetail, Playthrough, Result, Row, Session, Status, Tag},
    input::Input,
    lang::{Lang, tr, trf},
};

/// Moving quickly through the list should not load every game passed over.
const SETTLE: Duration = Duration::from_millis(150);
const MAX_COVERS: usize = 100;

pub enum Msg {
    SignedIn(Result<Session>),
    Library(Result<Vec<Row>>),
    Found(String, Result<(Vec<Row>, bool)>),
    Detail(i64, Result<GameDetail>),
    Cover(String, Option<image::DynamicImage>),
    TagAdded(Result<Tag>),
    /// A game was added (`true`) or edited.
    GameSaved(Result<Game>, bool),
    /// A change was saved, or failed; the text is shown on success, in Spanish or English.
    Saved(Result<()>, (&'static str, &'static str)),
    /// The folder menu's contents, for the game it was opened on.
    Folders(Option<i64>, Listing),
    /// The games of an open folder.
    Folder(i64, Result<(Folder, Vec<Row>)>),
    FoldersChanged(Result<()>, (&'static str, &'static str)),
    Collections(Result<Vec<Collection>>),
    Collection(i64, Result<CollectionDetail>),
    CollectionsChanged(Result<()>, (&'static str, &'static str)),
    /// The collection editor was saved or its proposal sent.
    EditorSaved(Result<()>, (&'static str, &'static str)),
    /// Games found from within the collection editor.
    EditorFound(String, Result<(Vec<Row>, bool)>),
}

/// What the results are the games of, when not a search.
pub enum Open {
    Folder(Folder),
    Collection(Box<CollectionDetail>),
}

pub struct Login {
    /// Server, username, password.
    pub fields: [Input; 3],
    pub focus: usize,
    pub register: bool,
    pub busy: bool,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Focus {
    List,
    Runs,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Sort {
    Recent,
    Name,
    Release,
    Replays,
}

impl Sort {
    pub fn label(self) -> &'static str {
        match self {
            Self::Recent => tr("últimos cambios", "recently changed"),
            Self::Name => tr("nombre", "name"),
            Self::Release => tr("lanzamiento", "release date"),
            Self::Replays => tr("más rejugados", "most replayed"),
        }
    }

    fn next(self) -> Self {
        match self {
            Self::Recent => Self::Name,
            Self::Name => Self::Release,
            Self::Release => Self::Replays,
            Self::Replays => Self::Recent,
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub enum Prompt {
    Filter,
    Search,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Field {
    Started,
    Finished,
    Tag(usize),
    NewChallenge,
    NewTag,
    Notes,
}

pub struct Form {
    pub game_id: i64,
    pub game_name: String,
    /// `None` when logging a new playthrough.
    pub id: Option<i64>,
    pub started: Input,
    pub finished: Input,
    pub notes: Input,
    pub new_challenge: Input,
    pub new_tag: Input,
    /// Challenges of this game first, then general tags.
    pub tags: Vec<Tag>,
    pub selected: HashSet<i64>,
    pub focus: Field,
    pub busy: bool,
    /// `snapshot` as the form opened, to know whether anything changed.
    opened: String,
}

impl Form {
    fn new(detail: &GameDetail, run: Option<&Playthrough>) -> Self {
        let date = |d: Option<&String>| Input::new(d.map_or("", |s| s));
        let mut tags = detail.available_tags.clone();
        tags.sort_by_key(|t| t.game_id.is_none());
        let mut form = Self {
            game_id: detail.game.id,
            game_name: detail.game.name.clone(),
            id: run.map(|r| r.id),
            started: run.map_or_else(|| Input::new(&today()), |r| date(r.started_at.as_ref())),
            finished: date(run.and_then(|r| r.finished_at.as_ref())),
            notes: Input::new(run.map_or("", |r| &r.notes)),
            new_challenge: Input::default(),
            new_tag: Input::default(),
            tags,
            selected: run.map(|r| r.tags.iter().map(|t| t.id).collect()).unwrap_or_default(),
            focus: Field::Started,
            busy: false,
            opened: String::new(),
        };
        form.opened = form.snapshot();
        form
    }

    fn snapshot(&self) -> String {
        let mut selected: Vec<i64> = self.selected.iter().copied().collect();
        selected.sort_unstable();
        let texts = [&self.started, &self.finished, &self.notes, &self.new_challenge, &self.new_tag].map(Input::text);
        format!("{texts:?}{selected:?}")
    }

    /// Fields in the order they appear on screen.
    pub fn order(&self) -> Vec<Field> {
        let challenges = self.tags.iter().filter(|t| t.game_id.is_some()).count();
        let mut order = vec![Field::Started, Field::Finished];
        order.extend((0..challenges).map(Field::Tag));
        order.push(Field::NewChallenge);
        order.extend((challenges..self.tags.len()).map(Field::Tag));
        order.extend([Field::NewTag, Field::Notes]);
        order
    }

    fn step(&mut self, by: isize) {
        let order = self.order();
        let at = order.iter().position(|f| *f == self.focus).unwrap_or(0) as isize;
        self.focus = order[(at + by).rem_euclid(order.len() as isize) as usize];
    }

    fn input(&mut self) -> Option<&mut Input> {
        match self.focus {
            Field::Started => Some(&mut self.started),
            Field::Finished => Some(&mut self.finished),
            Field::NewChallenge => Some(&mut self.new_challenge),
            Field::NewTag => Some(&mut self.new_tag),
            Field::Notes => Some(&mut self.notes),
            Field::Tag(_) => None,
        }
    }
}

/// Adds a game that IGDB does not have, or edits one the user added.
pub struct GameForm {
    pub id: Option<i64>,
    /// In the order of `GameForm::label`.
    pub fields: [Input; 5],
    pub focus: usize,
    pub busy: bool,
    opened: [String; 5],
}

impl GameForm {
    const SUMMARY: usize = 4;

    pub fn label(field: usize) -> &'static str {
        match field {
            0 => tr("Nombre", "Name"),
            1 => tr("Lanzamiento", "Release date"),
            2 => tr("Plataformas", "Platforms"),
            3 => tr("Géneros", "Genres"),
            _ => tr("Descripción", "Description"),
        }
    }

    fn new(name: &str, game: Option<&Game>) -> Self {
        let fields = match game {
            Some(g) => [
                Input::new(&g.name),
                Input::new(g.release_date.as_deref().unwrap_or("")),
                Input::new(&g.platforms.join(", ")),
                Input::new(&g.genres.join(", ")),
                Input::new(g.summary.as_deref().unwrap_or("")),
            ],
            None => [Input::new(name), Input::default(), Input::default(), Input::default(), Input::default()],
        };
        let opened = fields.each_ref().map(Input::text);
        Self { id: game.map(|g| g.id), fields, focus: 0, busy: false, opened }
    }

    fn snapshot(&self) -> [String; 5] {
        self.fields.each_ref().map(Input::text)
    }
}

#[derive(Clone, Copy)]
pub enum Confirm {
    RemoveGame(i64),
    DeleteRun(i64),
    DeleteFolder(i64),
    DeleteCollection(i64),
    /// Closing a form that has changes.
    Discard,
    RemoveFromFolder(i64, i64),
    SignOut,
}

pub struct App {
    pub api: Api,
    tx: Sender<Msg>,
    picker: Picker,
    pub login: Option<Login>,
    pub library: Vec<Row>,
    pub loaded: bool,
    /// The games of a search or an open folder; `None` while browsing the library.
    pub results: Option<Vec<Row>>,
    /// What the results are for.
    pub query: String,
    pub tab: Option<Status>,
    pub filter: Input,
    pub found_filter: Input,
    pub sort: Sort,
    /// A search is on its way to the server.
    pub searching: bool,
    pub search: Input,
    pub prompt: Option<Prompt>,
    pub focus: Focus,
    pub list: TableState,
    pub runs: ListState,
    pub detail: Option<GameDetail>,
    /// The game whose detail is wanted, and when it was selected.
    wanted: Option<(i64, Instant)>,
    pub covers: HashMap<String, Option<StatefulProtocol>>,
    pub form: Option<Form>,
    pub game_form: Option<GameForm>,
    pub menu: Option<FolderMenu>,
    pub collections: Option<CollectionMenu>,
    pub editor: Option<Editor>,
    /// The selected entry of the open collection's proposals, while they are on screen.
    pub proposals: Option<usize>,
    /// Choosing a version: the game's place in the open collection, and the entry under the cursor.
    pub picking: Option<(i64, usize)>,
    /// Set when the results are a folder's or a collection's games.
    pub open: Option<Open>,
    /// The order the open collection is shown in; `None` for its whole list.
    pub order: Option<i64>,
    pub confirm: Option<Confirm>,
    pub help: bool,
    /// Text for the bottom line, and whether it is an error.
    pub notice: Option<(String, bool)>,
    pub quit: bool,
}

impl App {
    pub fn new(session: Session, picker: Picker, tx: Sender<Msg>) -> Self {
        let mut app = Self {
            api: Api::new(session),
            tx,
            picker,
            login: None,
            library: vec![],
            loaded: false,
            results: None,
            query: String::new(),
            tab: None,
            filter: Input::default(),
            found_filter: Input::default(),
            sort: Sort::Recent,
            searching: false,
            search: Input::default(),
            prompt: None,
            focus: Focus::List,
            list: TableState::default(),
            runs: ListState::default(),
            detail: None,
            wanted: None,
            covers: HashMap::new(),
            form: None,
            game_form: None,
            menu: None,
            collections: None,
            editor: None,
            proposals: None,
            picking: None,
            open: None,
            order: None,
            confirm: None,
            help: false,
            notice: None,
            quit: false,
        };
        if app.api.session.token.is_empty() { app.show_login() } else { app.reload() }
        app
    }

    fn spawn(&self, task: impl FnOnce(&Api) -> Msg + Send + 'static) {
        let (api, tx) = (self.api.clone(), self.tx.clone());
        thread::spawn(move || {
            let _ = tx.send(task(&api));
        });
    }

    fn show_login(&mut self) {
        let s = &self.api.session;
        let server = if s.server.is_empty() { "http://localhost:3000" } else { &s.server };
        let focus = if s.username.is_empty() { 0 } else { 2 };
        self.login = Some(Login {
            fields: [Input::new(server), Input::new(&s.username), Input::default()],
            focus,
            register: false,
            busy: false,
        });
        // Nothing of the previous user may stay on screen.
        self.library.clear();
        self.loaded = false;
        self.results = None;
        self.detail = None;
        self.wanted = None;
        self.form = None;
        self.game_form = None;
        self.menu = None;
        self.collections = None;
        self.editor = None;
        self.proposals = None;
        self.picking = None;
        self.open = None;
        self.confirm = None;
        self.focus = Focus::List;
    }

    fn reload(&self) {
        self.spawn(|api| Msg::Library(api.library()));
    }

    fn error(&mut self, e: Error) {
        match e {
            Error::SignedOut => {
                self.api.session.token.clear();
                let _ = self.api.session.save();
                self.show_login();
                self.notice = Some((tr("La sesión ha caducado, vuelve a entrar", "Your session has expired, sign in again").into(), true));
            }
            Error::Other(text) => self.notice = Some((text, true)),
        }
    }

    // ---- What is on screen ----

    /// The rows listed now, after applying the status tab and the text filter.
    pub fn rows(&self) -> Vec<&Row> {
        if self.results.is_some() {
            return self.matching().collect();
        }
        let mut rows: Vec<&Row> = self.matching().filter(|r| self.tab.is_none() || r.status == self.tab).collect();
        match self.sort {
            Sort::Recent => {} // as the server sends them
            Sort::Name => rows.sort_by_cached_key(|r| fold(&r.game.name)),
            Sort::Release => rows.sort_by(|a, b| b.game.release_date.cmp(&a.game.release_date)),
            Sort::Replays => rows.sort_by_key(|r| Reverse(r.playthroughs)),
        }
        rows
    }

    /// Rows of the library, or of the search results, that match the text filter.
    pub fn matching(&self) -> impl Iterator<Item = &Row> {
        let needle = fold(self.filter().text().trim());
        self.results.as_ref().unwrap_or(&self.library).iter().filter(move |r| {
            let game = &r.game;
            let mut texts = std::iter::once(&game.name).chain(&r.tags).chain(&game.platforms).chain(&game.genres);
            texts.any(|t| fold(t).contains(&needle))
        })
    }

    /// The filter of the list on screen: search results have their own.
    pub fn filter(&self) -> &Input {
        if self.results.is_some() { &self.found_filter } else { &self.filter }
    }

    fn filter_mut(&mut self) -> &mut Input {
        if self.results.is_some() { &mut self.found_filter } else { &mut self.filter }
    }

    pub fn selected(&self) -> Option<&Row> {
        self.rows().get(self.list.selected()?).copied()
    }

    /// The loaded detail, if it belongs to the selected game.
    pub fn current(&self) -> Option<&GameDetail> {
        let id = self.selected()?.game.id;
        self.detail.as_ref().filter(|d| d.game.id == id)
    }

    /// Keeps the selection valid and asks for the detail of a newly selected game.
    fn sync_selection(&mut self) {
        let len = self.rows().len();
        let index = if len == 0 { None } else { Some(self.list.selected().unwrap_or(0).min(len - 1)) };
        self.list.select(index);
        let id = self.selected().map(|r| r.game.id);
        if id.is_none() {
            self.focus = Focus::List;
        }
        if id != self.wanted.map(|(id, _)| id).or(self.detail.as_ref().map(|d| d.game.id)) {
            self.wanted = id.map(|id| (id, Instant::now()));
            self.runs.select(None);
            self.focus = Focus::List;
        }
    }

    fn select(&mut self, index: usize) {
        self.list.select(Some(index));
        self.sync_selection();
    }

    /// Follows a game when the list around it changes.
    fn select_game(&mut self, id: Option<i64>) {
        if let Some(i) = self.rows().iter().position(|r| Some(r.game.id) == id) {
            self.list.select(Some(i));
        }
        self.sync_selection();
    }

    /// Loads the selected game's detail and cover once the selection settles.
    /// Returns how long to wait before calling again.
    pub fn tick(&mut self) -> Duration {
        let Some((id, since)) = self.wanted else { return Duration::from_secs(60) };
        let left = SETTLE.saturating_sub(since.elapsed());
        if !left.is_zero() {
            return left;
        }
        self.wanted = None;
        self.load_detail(id);
        if let Some(cover) = self.selected().and_then(|r| r.game.cover.clone())
            && !self.covers.contains_key(&cover)
        {
            if self.covers.len() >= MAX_COVERS {
                self.covers.clear();
            }
            self.covers.insert(cover.clone(), None);
            self.spawn(move |api| {
                let image = api.cover(&cover);
                Msg::Cover(cover, image)
            });
        }
        Duration::from_secs(60)
    }

    fn load_detail(&self, id: i64) {
        self.spawn(move |api| Msg::Detail(id, api.game(id)));
    }

    // ---- Messages from the network threads ----

    pub fn message(&mut self, msg: Msg) {
        // Late answers to a session that has ended.
        if self.login.is_some() && !matches!(msg, Msg::SignedIn(_)) {
            return;
        }
        match msg {
            Msg::SignedIn(Ok(mut session)) => {
                session.lang = self.api.session.lang;
                self.api = Api::new(session);
                self.login = None;
                self.notice = self.api.session.save().err().map(|e| (trf!("No se pudo guardar la sesión: {e}", "Could not save the session: {e}"), true));
                self.reload();
            }
            Msg::SignedIn(Err(e)) => {
                if let Some(login) = &mut self.login {
                    login.busy = false;
                }
                self.error(e);
            }
            Msg::Library(Ok(rows)) => {
                let id = self.selected().map(|r| r.game.id);
                for hit in self.results.iter_mut().flatten() {
                    hit.status = rows.iter().find(|r| r.game.id == hit.game.id).and_then(|r| r.status);
                }
                self.library = rows;
                self.loaded = true;
                self.select_game(id);
            }
            Msg::Found(query, found) => {
                if query != self.query || self.results.is_none() || self.open.is_some() {
                    return;
                }
                self.searching = false;
                match found {
                    Ok((rows, from_igdb)) => {
                        self.notice = if !from_igdb {
                            Some((tr("IGDB no está disponible: solo aparecen juegos que el servidor ya conoce", "IGDB is not available: only games the server already knows are shown").into(), true))
                        } else {
                            None
                        };
                        self.results = Some(rows);
                        self.select(0);
                    }
                    Err(e) => self.error(e),
                }
            }
            Msg::Detail(id, Ok(detail)) => {
                if self.selected().is_some_and(|r| r.game.id == id) {
                    let runs = detail.playthroughs.len();
                    if self.runs.selected().is_some_and(|i| i >= runs) {
                        self.runs.select(runs.checked_sub(1));
                    }
                    if runs == 0 {
                        self.focus = Focus::List;
                    }
                    self.detail = Some(detail);
                }
            }
            Msg::Cover(id, Some(image)) => {
                self.covers.insert(id, Some(self.picker.new_resize_protocol(image)));
            }
            Msg::Cover(id, None) => {
                self.covers.remove(&id); // try again next time it is selected
            }
            Msg::TagAdded(Ok(tag)) => {
                if let Some(form) = &mut self.form {
                    form.busy = false;
                    form.selected.insert(tag.id);
                    if tag.game_id.is_some() {
                        form.new_challenge = Input::default();
                        form.tags.insert(0, tag);
                    } else {
                        form.new_tag = Input::default();
                        form.tags.push(tag);
                    }
                }
            }
            Msg::GameSaved(Ok(game), added) => {
                self.game_form = None;
                let id = game.id;
                if added {
                    // Shown on its own, ready to be given a status.
                    self.query = game.name.clone();
                    self.found_filter = Input::default();
                    self.searching = false;
                    self.open = None;
                    self.results = Some(vec![Row { game, status: None, playthroughs: 0, tags: vec![] }]);
                    self.select(0);
                    self.notice = Some((tr("Juego añadido: pulsa 1-6 para marcarlo", "Game added: press 1-6 to mark it").into(), false));
                } else {
                    if let Some(hit) = self.results.iter_mut().flatten().find(|r| r.game.id == id) {
                        hit.game = game;
                    }
                    self.notice = Some((tr("Juego guardado", "Game saved").into(), false));
                    self.reload();
                    self.load_detail(id);
                }
            }
            Msg::GameSaved(Err(e), _) => {
                if let Some(form) = &mut self.game_form {
                    form.busy = false;
                }
                self.error(e);
            }
            Msg::Saved(Ok(()), (es, en)) => {
                self.form = None;
                self.notice = Some((tr(es, en).into(), false));
                self.reload();
                if let Some(id) = self.selected().map(|r| r.game.id) {
                    self.load_detail(id);
                }
                self.reload_open();
            }
            Msg::Collections(listed) => self.collections_listed(listed),
            Msg::Collection(id, opened) => self.collection_opened(id, opened),
            Msg::CollectionsChanged(saved, done) => self.collections_changed(saved, done),
            Msg::EditorSaved(saved, done) => self.editor_saved(saved, done),
            Msg::EditorFound(query, found) => self.editor_found(query, found),
            Msg::Folders(game, listing) => self.folders_listed(game, listing),
            Msg::Folder(id, opened) => self.folder_opened(id, opened),
            Msg::FoldersChanged(saved, done) => self.folders_changed(saved, done),
            Msg::Library(Err(e)) | Msg::Detail(_, Err(e)) | Msg::TagAdded(Err(e)) | Msg::Saved(Err(e), _) => {
                if let Some(form) = &mut self.form {
                    form.busy = false;
                }
                self.error(e);
            }
        }
    }

    // ---- Keys ----

    pub fn event(&mut self, event: Event) {
        match event {
            Event::Key(key) if key.kind != KeyEventKind::Release => self.key(key),
            Event::Paste(text) => self.paste(&text),
            _ => {}
        }
    }

    fn paste(&mut self, text: &str) {
        if let Some(login) = &mut self.login {
            login.fields[login.focus].paste(text, false);
        } else if let Some(form) = &mut self.form {
            let multiline = form.focus == Field::Notes;
            if let Some(input) = form.input() {
                input.paste(text, multiline);
            }
        } else if let Some(editor) = &mut self.editor {
            if let Some(input) = editor.input() {
                input.paste(text, false);
            }
        } else if let Some((_, name)) = self.menu.as_mut().and_then(|m| m.naming.as_mut()) {
            name.paste(text, false);
        } else if let Some(form) = &mut self.game_form {
            form.fields[form.focus].paste(text, form.focus == GameForm::SUMMARY);
        } else if let Some(prompt) = self.prompt {
            let input = if prompt == Prompt::Search { &mut self.search } else { self.filter_mut() };
            input.paste(text, false);
            self.sync_selection();
        }
    }

    fn key(&mut self, key: KeyEvent) {
        if key.modifiers.contains(KeyModifiers::CONTROL) && key.code == KeyCode::Char('c') {
            self.quit = true;
            return;
        }
        if key.code == KeyCode::F(2) {
            let lang = Lang::current().other();
            lang.set();
            self.api.session.lang = Some(lang);
            self.notice = self.api.session.save().err().map(|e| (e.to_string(), true));
            return;
        }
        self.notice = None;
        if self.login.is_some() {
            self.login_key(key);
        } else if let Some(confirm) = self.confirm.take() {
            if matches!(key.code, KeyCode::Char('s' | 'S' | 'y' | 'Y') | KeyCode::Enter) {
                self.confirmed(confirm);
            }
        } else if self.help {
            self.help = false;
        } else if self.form.is_some() {
            self.form_key(key);
        } else if self.game_form.is_some() {
            self.game_form_key(key);
        } else if self.editor.is_some() {
            self.editor_key(key);
        } else if self.menu.is_some() {
            self.menu_key(key);
        } else if self.collections.is_some() {
            self.collections_key(key);
        } else if self.picking.is_some() {
            self.versions_key(key);
        } else if self.proposals.is_some() {
            self.proposals_key(key);
        } else if let Some(prompt) = self.prompt {
            self.prompt_key(prompt, key);
        } else {
            self.main_key(key);
        }
    }

    fn login_key(&mut self, key: KeyEvent) {
        let Some(login) = &mut self.login else { return };
        let last = login.fields.len() - 1;
        match key.code {
            KeyCode::Esc => self.quit = true,
            KeyCode::Tab | KeyCode::Down => login.focus = (login.focus + 1) % (last + 1),
            KeyCode::BackTab | KeyCode::Up => login.focus = (login.focus + last) % (last + 1),
            KeyCode::Char('r') if key.modifiers.contains(KeyModifiers::CONTROL) => login.register = !login.register,
            KeyCode::Enter if login.focus < last => login.focus += 1,
            KeyCode::Enter if !login.busy => {
                login.busy = true;
                let [server, username, password] = login.fields.each_ref().map(Input::text);
                let register = login.register;
                self.spawn(move |_| Msg::SignedIn(Api::sign_in(&server, username.trim(), &password, register)));
            }
            _ => login.fields[login.focus].key(key),
        }
    }

    fn prompt_key(&mut self, prompt: Prompt, key: KeyEvent) {
        match (prompt, key.code) {
            (Prompt::Filter, KeyCode::Esc) => {
                *self.filter_mut() = Input::default();
                self.prompt = None;
                self.sync_selection();
            }
            (Prompt::Search, KeyCode::Esc) => self.prompt = None,
            // Nothing here matches, so look for it everywhere.
            (Prompt::Filter, KeyCode::Enter) if self.rows().is_empty() => {
                let query = self.filter().text();
                *self.filter_mut() = Input::default();
                self.start_search(&query);
            }
            (Prompt::Filter, KeyCode::Enter) => self.prompt = None,
            (Prompt::Search, KeyCode::Enter) => {
                let query = self.search.text();
                self.start_search(&query);
            },
            (Prompt::Filter, KeyCode::Down) => self.scroll(1),
            (Prompt::Filter, KeyCode::Up) => self.scroll(-1),
            (Prompt::Filter, _) => {
                let before = self.filter().text();
                self.filter_mut().key(key);
                if self.filter().text() != before {
                    self.select(0);
                }
            }
            (Prompt::Search, _) => self.search.key(key),
        }
    }

    fn start_search(&mut self, query: &str) {
        let query = query.trim().to_owned();
        if query.is_empty() {
            return;
        }
        self.query = query.clone();
        self.found_filter = Input::default();
        self.prompt = None;
        self.searching = true;
        self.open = None;
        self.results = Some(vec![]);
        self.sync_selection();
        self.spawn(move |api| {
            let found = api.search(&query);
            Msg::Found(query, found)
        });
    }

    fn close_search(&mut self) {
        let id = self.selected().map(|r| r.game.id);
        self.results = None;
        self.open = None;
        self.select_game(id);
    }

    fn main_key(&mut self, key: KeyEvent) {
        match key.code {
            KeyCode::Char('q') => self.quit = true,
            KeyCode::Char('?') => self.help = true,
            KeyCode::Char('L') => self.confirm = Some(Confirm::SignOut),
            KeyCode::Char('R') => {
                self.reload();
                self.notice = Some((tr("Actualizando…", "Refreshing…").into(), false));
            }
            KeyCode::Char('b' | 's') => {
                self.leave_runs();
                self.search = Input::default();
                self.prompt = Some(Prompt::Search);
            }
            KeyCode::Char('a') => {
                // After a search with no luck, start from what was searched.
                let name = if self.results.is_some() && self.open.is_none() { self.query.as_str() } else { "" };
                self.game_form = Some(GameForm::new(name, None));
            }
            KeyCode::Char('e') => match self.current() {
                Some(d) if d.editable => self.game_form = Some(GameForm::new("", Some(&d.game))),
                Some(_) => self.notice = Some((tr("Solo puedes editar los juegos que has añadido tú", "You can only edit games you added yourself").into(), true)),
                None => {}
            },
            KeyCode::Char('c') => {
                self.leave_runs();
                self.open_collections();
            }
            KeyCode::Char('F') => {
                self.leave_runs();
                self.open_folders(None);
            }
            KeyCode::Char('f') => match self.selected() {
                Some(r) if r.status.is_none() => {
                    self.notice = Some((tr("Ponle un estado (1-6) para guardarlo en una carpeta", "Give it a status (1-6) to put it in a folder").into(), true));
                }
                Some(r) => {
                    let game = (r.game.id, r.game.name.clone());
                    self.open_folders(Some(game));
                }
                None => {}
            },
            KeyCode::Char('m') => self.toggle_follow(),
            KeyCode::Char('v') => self.show_versions(),
            KeyCode::Char('V') => self.edit_versions(),
            KeyCode::Char('O') => self.edit_orders(),
            KeyCode::Char('p') => self.toggle_playing(),
            KeyCode::Char('i') => self.toggle_run_secondary(),
            KeyCode::Char('S') => self.toggle_skip(),
            KeyCode::Char('E') => self.edit_open_collection(),
            KeyCode::Char('P') => self.show_proposals(),
            KeyCode::Char('/') => {
                self.leave_runs();
                self.prompt = Some(Prompt::Filter);
            }
            KeyCode::Char('o') if matches!(self.open, Some(Open::Collection(_))) => self.next_order(),
            KeyCode::Char('o') if self.results.is_none() => {
                self.sort = self.sort.next();
                self.select(0);
            }
            KeyCode::Esc if self.focus == Focus::Runs => self.leave_runs(),
            KeyCode::Esc if !self.filter().text().is_empty() => {
                *self.filter_mut() = Input::default();
                self.sync_selection();
            }
            KeyCode::Esc if self.results.is_some() => self.close_search(),
            KeyCode::Tab | KeyCode::Right | KeyCode::Char('l') if self.focus == Focus::List => self.switch_tab(1),
            KeyCode::BackTab | KeyCode::Left | KeyCode::Char('h') if self.focus == Focus::List => self.switch_tab(-1),
            KeyCode::Left | KeyCode::Char('h') => self.leave_runs(),
            KeyCode::Down | KeyCode::Char('j') => self.scroll(1),
            KeyCode::Up | KeyCode::Char('k') => self.scroll(-1),
            KeyCode::PageDown => self.scroll(10),
            KeyCode::PageUp => self.scroll(-10),
            KeyCode::Home | KeyCode::Char('g') => self.scroll(isize::MIN),
            KeyCode::End | KeyCode::Char('G') => self.scroll(isize::MAX),
            KeyCode::Char(c @ '1'..='6') => {
                if let Some(id) = self.selected().map(|r| r.game.id) {
                    let status = Status::ALL[c as usize - '1' as usize];
                    self.spawn(move |api| Msg::Saved(api.set_status(id, status), ("Estado guardado", "Status saved")));
                }
            }
            KeyCode::Char('n') => {
                if let Some(detail) = self.current() {
                    self.form = Some(Form::new(detail, None));
                }
            }
            KeyCode::Enter if self.focus == Focus::Runs => {
                if let Some((detail, run)) = self.current().zip(self.selected_run()) {
                    self.form = Some(Form::new(detail, Some(run)));
                }
            }
            KeyCode::Enter => {
                if self.current().is_some_and(|d| !d.playthroughs.is_empty()) {
                    self.focus = Focus::Runs;
                    self.runs.select(Some(0));
                }
            }
            KeyCode::Char('x') | KeyCode::Delete => {
                self.confirm = match self.focus {
                    Focus::Runs => self.selected_run().map(|r| Confirm::DeleteRun(r.id)),
                    // Inside a folder it takes the game out of the folder, not out of the list.
                    Focus::List => match &self.open {
                        Some(Open::Folder(f)) => self.selected().map(|r| Confirm::RemoveFromFolder(f.id, r.game.id)),
                        // A collection changes through its editor.
                        Some(Open::Collection(_)) => None,
                        None => self.selected().filter(|r| r.status.is_some()).map(|r| Confirm::RemoveGame(r.game.id)),
                    },
                }
            }
            _ => {}
        }
    }

    /// Playthroughs are listed newest first.
    pub fn selected_run(&self) -> Option<&Playthrough> {
        self.current()?.playthroughs.iter().rev().nth(self.runs.selected()?)
    }

    fn leave_runs(&mut self) {
        self.focus = Focus::List;
        self.runs.select(None);
    }

    fn scroll(&mut self, by: isize) {
        let (len, at) = match self.focus {
            Focus::List => (self.rows().len(), self.list.selected()),
            Focus::Runs => (self.current().map_or(0, |d| d.playthroughs.len()), self.runs.selected()),
        };
        if len == 0 {
            return;
        }
        let to = (at.unwrap_or(0) as isize).saturating_add(by).clamp(0, len as isize - 1) as usize;
        match self.focus {
            Focus::List => self.select(to),
            Focus::Runs => self.runs.select(Some(to)),
        }
    }

    fn switch_tab(&mut self, by: isize) {
        if self.results.is_some() {
            return;
        }
        let at = self.tab.map_or(0, |s| s as isize + 1);
        let to = (at + by).rem_euclid(Status::ALL.len() as isize + 1) as usize;
        self.tab = to.checked_sub(1).map(|i| Status::ALL[i]);
        self.select(0);
    }

    fn confirmed(&mut self, confirm: Confirm) {
        match confirm {
            // Only one form is ever open.
            Confirm::Discard => {
                self.form = None;
                self.game_form = None;
                self.editor = None;
                if let Some(menu) = &mut self.menu {
                    menu.naming = None;
                }
            }
            Confirm::RemoveGame(id) => self.spawn(move |api| Msg::Saved(api.remove(id), ("Juego quitado de tu lista", "Game removed from your list"))),
            Confirm::DeleteRun(id) => self.spawn(move |api| Msg::Saved(api.delete_playthrough(id), ("Partida borrada", "Playthrough deleted"))),
            Confirm::DeleteFolder(id) => self.spawn(move |api| Msg::FoldersChanged(api.delete_folder(id), ("Carpeta borrada", "Folder deleted"))),
            Confirm::DeleteCollection(id) => {
                self.spawn(move |api| Msg::CollectionsChanged(api.delete_collection(id), ("Colección borrada", "Collection deleted")))
            }
            Confirm::RemoveFromFolder(folder, game) => {
                self.spawn(move |api| Msg::FoldersChanged(api.set_in_folder(folder, game, false), ("Quitado de la carpeta", "Removed from the folder")))
            }
            Confirm::SignOut => {
                let old = self.api.clone();
                thread::spawn(move || old.sign_out());
                self.api.session.token.clear();
                let _ = self.api.session.save();
                self.show_login();
            }
        }
    }

    fn form_key(&mut self, key: KeyEvent) {
        let Some(form) = &mut self.form else { return };
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        match (key.code, form.focus) {
            (KeyCode::Esc, _) if form.snapshot() != form.opened => self.confirm = Some(Confirm::Discard),
            (KeyCode::Esc, _) => self.form = None,
            (KeyCode::Char('s'), _) if ctrl => self.save_form(),
            (KeyCode::Tab | KeyCode::Down, _) => form.step(1),
            (KeyCode::BackTab | KeyCode::Up, _) => form.step(-1),
            (KeyCode::Right, Field::Tag(_)) => form.step(1),
            (KeyCode::Left, Field::Tag(_)) => form.step(-1),
            (KeyCode::Char(' ') | KeyCode::Enter, Field::Tag(i)) => {
                let id = form.tags[i].id;
                if !form.selected.remove(&id) {
                    form.selected.insert(id);
                }
            }
            (KeyCode::Enter, Field::Notes) => form.notes.insert('\n'),
            (KeyCode::Enter, Field::NewChallenge | Field::NewTag) => {
                let challenge = form.focus == Field::NewChallenge;
                let name = if challenge { form.new_challenge.text() } else { form.new_tag.text() };
                if !name.trim().is_empty() && !form.busy {
                    form.busy = true;
                    let game = challenge.then_some(form.game_id);
                    self.spawn(move |api| Msg::TagAdded(api.add_tag(&name, game)));
                }
            }
            (KeyCode::Enter, _) => form.step(1),
            _ => {
                if let Some(input) = form.input() {
                    input.key(key);
                }
            }
        }
    }

    fn game_form_key(&mut self, key: KeyEvent) {
        let Some(form) = &mut self.game_form else { return };
        let count = form.fields.len();
        match key.code {
            KeyCode::Esc if form.snapshot() != form.opened => self.confirm = Some(Confirm::Discard),
            KeyCode::Esc => self.game_form = None,
            KeyCode::Char('s') if key.modifiers.contains(KeyModifiers::CONTROL) => {
                if form.busy {
                    return;
                }
                form.busy = true;
                let id = form.id;
                let [name, date, platforms, genres, summary] = form.fields.each_ref().map(Input::text);
                let list = |text: String| text.split(',').map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned).collect::<Vec<_>>();
                let input = json!({
                    "name": name,
                    "releaseDate": date.trim(),
                    "platforms": list(platforms),
                    "genres": list(genres),
                    "summary": summary,
                });
                self.spawn(move |api| Msg::GameSaved(api.save_game(id, input), id.is_none()));
            }
            KeyCode::Enter if form.focus == GameForm::SUMMARY => form.fields[form.focus].insert('\n'),
            KeyCode::Tab | KeyCode::Down | KeyCode::Enter => form.focus = (form.focus + 1) % count,
            KeyCode::BackTab | KeyCode::Up => form.focus = (form.focus + count - 1) % count,
            _ => form.fields[form.focus].key(key),
        }
    }

    fn save_form(&mut self) {
        let Some(form) = self.form.as_mut().filter(|f| !f.busy) else { return };
        form.busy = true;
        let (game, id) = (form.game_id, form.id);
        let input = json!({
            "startedAt": form.started.text().trim(),
            "finishedAt": form.finished.text().trim(),
            "notes": form.notes.text().trim(),
            "tagIds": form.selected,
        });
        self.spawn(move |api| Msg::Saved(api.save_playthrough(game, id, input), ("Partida guardada", "Playthrough saved")));
    }
}

/// Lowercase and without accents, so that "pokemon" finds "Pokémon".
fn fold(text: &str) -> String {
    text.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' | 'å' | 'ā' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'ē' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'ī' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' | 'ō' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'ū' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            _ => c,
        })
        .collect()
}

/// Today as YYYY-MM-DD in local time.
fn today() -> String {
    let out = std::process::Command::new("date").arg("+%F").output();
    out.ok().and_then(|o| String::from_utf8(o.stdout).ok()).map(|s| s.trim().to_owned()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;

    use super::*;
    use crate::api::{Changes, Game, Order, OrderChange, Proposal, Run, VersionChange, Versions};
    use ratatui::{Terminal, backend::TestBackend};

    fn row(id: i64, name: &str, status: Status, tags: &[&str]) -> Row {
        let game = Game {
            id,
            name: name.into(),
            summary: None,
            cover: None,
            release_date: None,
            genres: vec![],
            platforms: vec![],
        };
        Row { game, status: Some(status), playthroughs: 0, tags: tags.iter().map(|t| t.to_string()).collect() }
    }

    fn detail(id: i64) -> GameDetail {
        let game = row(id, "x", Status::Played, &[]).game;
        GameDetail { game, editable: false, status: None, playthroughs: vec![], available_tags: vec![], folder_ids: vec![], collections: vec![] }
    }

    fn app() -> App {
        let (tx, _) = mpsc::channel();
        let mut app = App::new(Session::default(), Picker::halfblocks(), tx);
        app.login = None;
        app.message(Msg::Library(Ok(vec![
            row(1, "Celeste", Status::Playing, &["Sin daño"]),
            row(2, "Hades", Status::Played, &[]),
            row(3, "Elden Ring", Status::Played, &["Randomizado"]),
        ])));
        app
    }

    fn names(app: &App) -> Vec<&str> {
        app.rows().iter().map(|r| r.game.name.as_str()).collect()
    }

    fn press(app: &mut App, code: KeyCode) {
        app.event(Event::Key(code.into()));
    }

    #[test]
    fn filters_by_status_and_by_name_or_tag() {
        let mut app = app();
        assert_eq!(names(&app).len(), 3);
        app.tab = Some(Status::Played);
        assert_eq!(names(&app), ["Hades", "Elden Ring"]);
        press(&mut app, KeyCode::Char('/'));
        "random".chars().for_each(|c| press(&mut app, KeyCode::Char(c)));
        assert_eq!(names(&app), ["Elden Ring"]);
    }

    #[test]
    fn selection_follows_the_game_when_the_list_is_reordered() {
        let mut app = app();
        press(&mut app, KeyCode::Down);
        app.message(Msg::Library(Ok(vec![row(2, "Hades", Status::Dropped, &[]), row(1, "Celeste", Status::Playing, &[])])));
        assert_eq!(app.selected().unwrap().game.name, "Hades");
        app.message(Msg::Library(Ok(vec![])));
        assert!(app.selected().is_none());
    }

    #[test]
    fn ignores_the_detail_of_a_game_no_longer_selected() {
        let mut app = app();
        app.message(Msg::Detail(2, Ok(detail(2))));
        assert!(app.current().is_none());
        app.message(Msg::Detail(1, Ok(detail(1))));
        assert!(app.current().is_some());
    }

    #[test]
    fn draws_every_screen_at_any_size() {
        let mut app = app();
        app.message(Msg::Detail(1, Ok(detail(1))));
        for (w, h) in [(1, 1), (20, 5), (45, 20), (80, 24), (200, 60)] {
            let mut terminal = Terminal::new(TestBackend::new(w, h)).unwrap();
            let mut draw = |app: &mut App| {
                terminal.draw(|f| crate::ui::draw(f, app)).unwrap();
            };
            draw(&mut app);
            press(&mut app, KeyCode::Char('?'));
            draw(&mut app);
            press(&mut app, KeyCode::Esc);
            press(&mut app, KeyCode::Char('n'));
            assert!(app.form.is_some());
            draw(&mut app);
            press(&mut app, KeyCode::Esc);
            press(&mut app, KeyCode::Char('a'));
            assert!(app.game_form.is_some());
            draw(&mut app);
            press(&mut app, KeyCode::Esc);
            press(&mut app, KeyCode::Char('x'));
            draw(&mut app);
            press(&mut app, KeyCode::Char('n'));
        }
    }

    #[test]
    fn slash_filters_the_search_results_too() {
        let mut app = app();
        app.query = "e".into();
        app.results = Some(vec![]);
        app.message(Msg::Found("e".into(), Ok((vec![row(4, "Pokémon Añil", Status::Played, &[]), row(5, "Metroid", Status::Played, &[])], true))));
        press(&mut app, KeyCode::Char('/'));
        "pokemon an".chars().for_each(|c| press(&mut app, KeyCode::Char(c)));
        assert_eq!(names(&app), ["Pokémon Añil"]);
        press(&mut app, KeyCode::Enter);
        press(&mut app, KeyCode::Esc);
        assert_eq!(names(&app).len(), 2, "Esc clears the filter first");
        press(&mut app, KeyCode::Esc);
        assert_eq!(names(&app).len(), 3, "then goes back to the library, unfiltered");
    }

    fn draws(app: &mut App) {
        let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
        for size in [(1, 1), (30, 8), (80, 24), (140, 45)] {
            terminal.backend_mut().resize(size.0, size.1);
            terminal.draw(|f| crate::ui::draw(f, app)).unwrap();
        }
    }

    fn typed(app: &mut App, text: &str) {
        text.chars().for_each(|c| press(app, KeyCode::Char(c)));
    }

    #[test]
    fn folders_open_as_a_list_and_games_can_be_put_in_them() {
        let folder = |id: i64, name: &str| Folder { id, name: name.into() };
        let mut app = app();
        press(&mut app, KeyCode::Char('F'));
        app.message(Msg::Folders(None, Ok((vec![folder(7, "Verano")], vec![]))));
        press(&mut app, KeyCode::Enter);
        assert!(app.menu.is_none() && app.searching);
        app.message(Msg::Folder(7, Ok((folder(7, "Verano"), vec![row(2, "Hades", Status::Played, &[])]))));
        assert_eq!(names(&app), ["Hades"]);
        press(&mut app, KeyCode::Char('x'));
        assert!(matches!(app.confirm, Some(Confirm::RemoveFromFolder(7, 2))));
        press(&mut app, KeyCode::Esc);

        press(&mut app, KeyCode::Char('f'));
        app.message(Msg::Folders(None, Ok((vec![], vec![]))));
        assert!(!app.menu.as_ref().unwrap().loaded, "a late listing for another menu is ignored");
        app.message(Msg::Folders(Some(2), Ok((vec![folder(7, "Verano")], vec![7]))));
        assert!(app.menu.as_ref().unwrap().inside.contains(&7));
        draws(&mut app);
        press(&mut app, KeyCode::Char('n'));
        press(&mut app, KeyCode::Char('q'));
        assert_eq!(app.menu.as_ref().unwrap().naming.as_ref().unwrap().1.text(), "q");
        draws(&mut app);
        press(&mut app, KeyCode::Esc);
        assert!(matches!(app.confirm, Some(Confirm::Discard)), "a typed name is not thrown away without asking");
        press(&mut app, KeyCode::Enter);
        assert!(app.menu.as_ref().unwrap().naming.is_none());
        press(&mut app, KeyCode::Esc);
        press(&mut app, KeyCode::Esc);
        assert!(app.open.is_none());
        assert_eq!(names(&app).len(), 3);
    }

    fn saga(can_edit: bool) -> CollectionDetail {
        CollectionDetail {
            collection: Collection { id: 8, name: "Saga".into(), owner: "bob".into(), can_edit, games: 2, ..Default::default() },
            rows: vec![row(2, "Hades", Status::Played, &[]), row(1, "Celeste", Status::Playing, &[])],
            secondary: HashSet::new(),
            orders: vec![Order { id: 5, name: "Historia".into(), games: vec![1] }],
            versions: HashMap::new(),
            run: None,
            upcoming: vec![],
            skipped: HashSet::new(),
            proposals: vec![Proposal {
                id: 3,
                author: "eva".into(),
                mine: false,
                changes: Changes { remove: vec![1], ..Default::default() },
                games: vec![row(1, "Celeste", Status::Playing, &[]).game],
                note: "sobra".into(),
                status: "pending".into(),
            }],
        }
    }

    #[test]
    fn collections_are_edited_by_their_owner_and_proposed_to_by_the_rest() {
        for can_edit in [true, false] {
            let mut app = app();
            press(&mut app, KeyCode::Char('c'));
            app.message(Msg::Collections(Ok(vec![saga(can_edit).collection])));
            draws(&mut app);
            press(&mut app, KeyCode::Char('x'));
            assert_eq!(app.confirm.is_some(), can_edit, "only its editors delete it");
            if can_edit {
                press(&mut app, KeyCode::Esc); // no to the confirmation
            }
            press(&mut app, KeyCode::Enter);
            app.message(Msg::Collection(8, Ok(saga(can_edit))));
            assert_eq!(names(&app), ["Hades", "Celeste"], "in the collection's order");
            draws(&mut app);

            press(&mut app, KeyCode::Char('P'));
            assert_eq!(app.proposals, Some(0));
            draws(&mut app);
            press(&mut app, KeyCode::Esc);

            press(&mut app, KeyCode::Char('E'));
            assert_eq!(app.editor.as_ref().unwrap().proposing(), !can_edit);
            assert_eq!(app.editor.as_ref().unwrap().changes(), Changes::default());
            // To the games, and down to the second one.
            press(&mut app, KeyCode::Tab);
            press(&mut app, KeyCode::Tab);
            press(&mut app, KeyCode::Down);
            press(&mut app, KeyCode::Char('x'));
            assert_eq!(app.editor.as_ref().unwrap().changes(), Changes { remove: vec![1], ..Default::default() });
            // Search from inside and add what is found.
            press(&mut app, KeyCode::Tab);
            typed(&mut app, "cel");
            press(&mut app, KeyCode::Enter);
            app.message(Msg::EditorFound("cel".into(), Ok((vec![row(4, "Celeste 64", Status::Played, &[])], true))));
            press(&mut app, KeyCode::Down);
            press(&mut app, KeyCode::Enter);
            assert_eq!(app.editor.as_ref().unwrap().changes(), Changes { add: vec![4], remove: vec![1], ..Default::default() });
            draws(&mut app);
            press(&mut app, KeyCode::Esc);
            assert!(matches!(app.confirm, Some(Confirm::Discard)), "changes are not thrown away without asking");
            draws(&mut app);
            press(&mut app, KeyCode::Esc);
            assert!(app.editor.is_some(), "no keeps editing");
            press(&mut app, KeyCode::Esc);
            press(&mut app, KeyCode::Enter);
            assert!(app.editor.is_none() && app.open.is_some());
        }
    }

    #[test]
    fn a_collection_has_orders_and_secondary_games() {
        let mut app = app();
        press(&mut app, KeyCode::Char('c'));
        app.message(Msg::Collections(Ok(vec![saga(true).collection])));
        press(&mut app, KeyCode::Enter);
        app.message(Msg::Collection(8, Ok(saga(true))));
        press(&mut app, KeyCode::Char('o'));
        assert_eq!(names(&app), ["Celeste"], "only the games of the order");
        draws(&mut app);
        press(&mut app, KeyCode::Char('o'));
        assert_eq!(names(&app).len(), 2);

        press(&mut app, KeyCode::Char('E'));
        press(&mut app, KeyCode::Esc);
        assert!(app.editor.is_none() && app.confirm.is_none(), "nothing to lose, nothing to ask");
        press(&mut app, KeyCode::Char('E'));
        [KeyCode::Tab, KeyCode::Tab, KeyCode::Char('s')].into_iter().for_each(|k| press(&mut app, k));
        assert_eq!(app.editor.as_ref().unwrap().changes(), Changes { secondary: vec![2], ..Default::default() });
        press(&mut app, KeyCode::Char('s'));
        press(&mut app, KeyCode::Esc);

        // The orders have their own screen: add the game one left out and play it first.
        press(&mut app, KeyCode::Char('O'));
        draws(&mut app);
        [KeyCode::Tab, KeyCode::Tab, KeyCode::Down, KeyCode::Char(' '), KeyCode::Char('K')].into_iter().for_each(|k| press(&mut app, k));
        let changed = OrderChange { id: Some(5), games: vec![2, 1], ..Default::default() };
        assert_eq!(app.editor.as_ref().unwrap().changes(), Changes { orders: vec![changed], ..Default::default() });

        // Delete it and make another, which starts empty and can copy the dates.
        press(&mut app, KeyCode::BackTab);
        press(&mut app, KeyCode::BackTab);
        press(&mut app, KeyCode::Char('x'));
        press(&mut app, KeyCode::Char('n'));
        typed(&mut app, "Corto");
        assert!(app.editor.as_ref().unwrap().changes().orders[1].games.is_empty());
        press(&mut app, KeyCode::BackTab);
        press(&mut app, KeyCode::Char('c'));
        let orders = app.editor.as_ref().unwrap().changes().orders;
        assert!(orders[0].delete);
        assert_eq!((orders[1].name.as_deref(), &orders[1].games), (Some("Corto"), &vec![2, 1]));
        draws(&mut app);
    }

    #[test]
    fn playing_a_collection_shows_the_next_game() {
        let mut detail = saga(true);
        detail.run = Some(Run { order: Some(5), secondary: true });
        detail.upcoming = vec![1];
        detail.secondary.insert(2);
        detail.skipped.insert(2);
        let mut app = app();
        press(&mut app, KeyCode::Char('c'));
        app.message(Msg::Collections(Ok(vec![detail.collection.clone()])));
        press(&mut app, KeyCode::Enter);
        app.message(Msg::Collection(8, Ok(detail)));
        assert_eq!(names(&app), ["Celeste"], "opens on the order being played");
        draws(&mut app);
        press(&mut app, KeyCode::Char('o'));
        draws(&mut app);
    }

    #[test]
    fn a_game_of_a_collection_can_become_a_version_of_another() {
        let mut app = app();
        press(&mut app, KeyCode::Char('c'));
        app.message(Msg::Collections(Ok(vec![saga(true).collection])));
        press(&mut app, KeyCode::Enter);
        app.message(Msg::Collection(8, Ok(saga(true))));
        press(&mut app, KeyCode::Char('V'));
        let editor = app.editor.as_ref().unwrap();
        assert_eq!((editor.place, editor.search.text().as_str()), (Some(2), "Hades"), "searched for already");
        app.message(Msg::EditorFound("Hades".into(), Ok((vec![row(1, "Celeste", Status::Playing, &[])], true))));
        press(&mut app, KeyCode::Down);
        press(&mut app, KeyCode::Enter);
        let changes = app.editor.as_ref().unwrap().changes();
        assert_eq!(changes, Changes { remove: vec![1], versions: vec![VersionChange { game: 2, alternatives: vec![1] }], ..Default::default() });
        press(&mut app, KeyCode::Esc);
        assert!(matches!(app.confirm, Some(Confirm::Discard)));
    }

    #[test]
    fn a_game_of_a_collection_can_be_played_in_another_version() {
        let mut detail = saga(true);
        let remake = row(9, "Celeste Remake", Status::Played, &[]);
        detail.versions.insert(1, Versions { others: vec![remake], shown: 9, chosen: false });
        let mut app = app();
        press(&mut app, KeyCode::Char('c'));
        app.message(Msg::Collections(Ok(vec![detail.collection.clone()])));
        press(&mut app, KeyCode::Enter);
        app.message(Msg::Collection(8, Ok(detail.clone())));
        assert_eq!(names(&app), ["Hades", "Celeste Remake"], "the version the server says to show");
        assert!(detail.finished(1), "any version completes the place");
        press(&mut app, KeyCode::Down);
        press(&mut app, KeyCode::Char('v'));
        assert_eq!(app.picking, Some((1, 1)));
        draws(&mut app);
        press(&mut app, KeyCode::Esc);

        // In the editor: take the version out, then add what IGDB suggests.
        press(&mut app, KeyCode::Char('E'));
        [KeyCode::Tab, KeyCode::Tab, KeyCode::Down, KeyCode::Char('v')].into_iter().for_each(|k| press(&mut app, k));
        app.message(Msg::EditorFound("Celeste".into(), Ok((vec![row(10, "Celeste 2026", Status::Played, &[])], true))));
        draws(&mut app);
        press(&mut app, KeyCode::BackTab);
        press(&mut app, KeyCode::Char('x'));
        assert_eq!(app.editor.as_ref().unwrap().changes(), Changes { versions: vec![VersionChange { game: 1, alternatives: vec![] }], ..Default::default() });
        press(&mut app, KeyCode::Tab);
        press(&mut app, KeyCode::Enter);
        assert_eq!(app.editor.as_ref().unwrap().changes(), Changes { versions: vec![VersionChange { game: 1, alternatives: vec![10] }], ..Default::default() });
        draws(&mut app);
        press(&mut app, KeyCode::Esc);
        assert!(app.editor.as_ref().unwrap().place.is_none(), "Esc goes back to the collection first");
    }

    #[test]
    fn a_new_collection_needs_a_name() {
        let mut app = app();
        press(&mut app, KeyCode::Char('c'));
        app.message(Msg::Collections(Ok(vec![])));
        press(&mut app, KeyCode::Char('n'));
        app.event(Event::Key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::CONTROL)));
        assert!(!app.editor.as_ref().unwrap().busy);
        typed(&mut app, "Zelda");
        assert_eq!(app.editor.as_ref().unwrap().changes(), Changes { name: Some("Zelda".into()), ..Default::default() });
        draws(&mut app);
        app.event(Event::Key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::CONTROL)));
        assert!(app.editor.as_ref().unwrap().busy);
    }

    #[test]
    fn a_filter_without_matches_becomes_a_search() {
        let mut app = app();
        press(&mut app, KeyCode::Char('/'));
        "zelda".chars().for_each(|c| press(&mut app, KeyCode::Char(c)));
        press(&mut app, KeyCode::Enter);
        assert!(app.searching && app.prompt.is_none());
        assert_eq!(app.query, "zelda");
        press(&mut app, KeyCode::Esc);
        assert_eq!(names(&app).len(), 3);
    }
}
