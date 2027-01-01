//! Collections: the menu that lists them, the games of an open one, its editor and its proposals.

use std::collections::{HashMap, HashSet};

use ratatui::crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use super::{App, Confirm, Msg, Open};
use crate::{
    api::{Changes, Collection, CollectionDetail, Game, Order, OrderChange, Result, Row, VersionChange},
    input::Input,
    lang::tr,
};

pub struct CollectionMenu {
    /// Followed ones first, as the server sends them.
    pub items: Vec<Collection>,
    pub at: usize,
    pub loaded: bool,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum EditorFocus {
    Name,
    Description,
    /// The line that chooses between the whole list and each order.
    Tabs,
    OrderName,
    Games,
    Search,
    Found,
    Note,
}

/// The collection as it was when the editor opened.
pub struct Before {
    pub id: i64,
    pub can_edit: bool,
    name: String,
    description: String,
    games: Vec<i64>,
    secondary: HashSet<i64>,
    orders: Vec<Order>,
    versions: HashMap<i64, Vec<i64>>,
}

/// An order on the form; `id` is `None` for a new one.
pub struct Draft {
    pub id: Option<i64>,
    pub name: Input,
    games: Vec<i64>,
}

const MAX_ORDERS: usize = 10;
const MAX_VERSIONS: usize = 10;

/// Creates or edits a collection; for those who cannot edit it, the same form sends a proposal.
pub struct Editor {
    /// `None` for a new collection.
    pub before: Option<Before>,
    pub name: Input,
    pub description: Input,
    pub note: Input,
    pub search: Input,
    pub games: Vec<Game>,
    pub secondary: HashSet<i64>,
    pub orders: Vec<Draft>,
    /// 0 is the whole list; the rest are `orders`, shifted by one.
    pub tab: usize,
    /// Other versions, by the id of the game whose place they share.
    pub versions: HashMap<i64, Vec<Game>>,
    /// The game whose versions are on screen, instead of the collection.
    pub place: Option<i64>,
    pub version_at: usize,
    pub found: Vec<Game>,
    pub at: usize,
    pub found_at: usize,
    pub focus: EditorFocus,
    pub searching: bool,
    pub busy: bool,
    /// Editing the play orders, which have a screen of their own.
    pub orders_only: bool,
    /// Opened straight on a game's versions, so leaving them closes the editor.
    pub direct: bool,
}

impl Editor {
    fn new(detail: Option<&CollectionDetail>) -> Self {
        let games: Vec<Game> = detail.map_or_else(Vec::new, |d| d.rows.iter().map(|r| r.game.clone()).collect());
        Self {
            before: detail.map(|d| Before {
                id: d.collection.id,
                can_edit: d.collection.can_edit,
                name: d.collection.name.clone(),
                description: d.collection.description.clone(),
                games: games.iter().map(|g| g.id).collect(),
                secondary: d.secondary.clone(),
                orders: d.orders.clone(),
                versions: d.versions.iter().map(|(place, v)| (*place, v.others.iter().map(|r| r.game.id).collect())).collect(),
            }),
            versions: detail.map_or_else(HashMap::new, |d| d.versions.iter().map(|(place, v)| (*place, v.others.iter().map(|r| r.game.clone()).collect())).collect()),
            place: None,
            version_at: 0,
            secondary: detail.map_or_else(HashSet::new, |d| d.secondary.clone()),
            orders: detail.map_or_else(Vec::new, |d| d.orders.iter().map(|o| Draft { id: Some(o.id), name: Input::new(&o.name), games: o.games.clone() }).collect()),
            tab: 0,
            name: Input::new(detail.map_or("", |d| &d.collection.name)),
            description: Input::new(detail.map_or("", |d| &d.collection.description)),
            note: Input::default(),
            search: Input::default(),
            games,
            found: vec![],
            at: 0,
            found_at: 0,
            focus: EditorFocus::Name,
            searching: false,
            busy: false,
            orders_only: false,
            direct: false,
        }
    }

    pub fn proposing(&self) -> bool {
        self.before.as_ref().is_some_and(|b| !b.can_edit)
    }

    /// What turns the collection as it was into what is on the form.
    pub fn changes(&self) -> Changes {
        let (name, description) = (self.name.text().trim().to_owned(), self.description.text().trim().to_owned());
        let (old_name, old_description, old) = self.before.as_ref().map_or(("", "", &[][..]), |b| (&b.name, &b.description, &b.games));
        let ids: Vec<i64> = self.games.iter().map(|g| g.id).collect();
        let add: Vec<i64> = ids.iter().copied().filter(|id| !old.contains(id)).collect();
        let remove = old.iter().copied().filter(|id| !ids.contains(id)).collect();
        let was_secondary = |id: &i64| self.before.as_ref().is_some_and(|b| b.secondary.contains(id));
        let secondary = ids.iter().copied().filter(|id| self.secondary.contains(id) && !was_secondary(id)).collect();
        let main = ids.iter().copied().filter(|id| !self.secondary.contains(id) && was_secondary(id)).collect();
        let before = self.before.as_ref().map_or(&[][..], |b| &b.orders);
        let mut orders: Vec<OrderChange> = before
            .iter()
            .filter(|o| !self.orders.iter().any(|d| d.id == Some(o.id)))
            .map(|o| OrderChange { id: Some(o.id), delete: true, ..Default::default() })
            .collect();
        for (i, draft) in self.orders.iter().enumerate() {
            let (name, games) = (draft.name.text().trim().to_owned(), self.order_games(i));
            let Some(was) = before.iter().find(|o| draft.id == Some(o.id)) else {
                orders.push(OrderChange { name: Some(name), games, ..Default::default() });
                continue;
            };
            // Leaving the collection takes a game out of its orders by itself.
            let kept: Vec<i64> = was.games.iter().copied().filter(|id| ids.contains(id)).collect();
            let renamed = name != was.name;
            if renamed || games != kept {
                let games = if games != kept { games } else { vec![] };
                orders.push(OrderChange { id: draft.id, name: renamed.then_some(name), games, delete: false });
            }
        }
        // A game with a place of its own is no longer a version of another.
        let versions = ids
            .iter()
            .filter_map(|&game| {
                let alternatives: Vec<i64> = self.versions_of(game).iter().map(|v| v.id).collect();
                let was: Vec<i64> = self.before.as_ref().and_then(|b| b.versions.get(&game)).map_or_else(Vec::new, |v| v.iter().copied().filter(|id| !ids.contains(id)).collect());
                (alternatives != was).then_some(VersionChange { game, alternatives })
            })
            .collect();
        Changes {
            versions,
            secondary,
            main,
            orders,
            name: (name != old_name).then_some(name),
            description: (description != old_description).then_some(description),
            add,
            remove,
        }
    }

    pub fn versions_of(&self, place: i64) -> Vec<&Game> {
        self.versions.get(&place).into_iter().flatten().filter(|v| !self.games.iter().any(|g| g.id == v.id)).collect()
    }

    /// Puts a game among the versions on screen, or takes it out. False if it has a place already.
    fn toggle_version(&mut self, game: Game) -> bool {
        let Some(place) = self.place else { return true };
        let mut list: Vec<Game> = self.versions_of(place).into_iter().cloned().collect();
        if let Some(i) = list.iter().position(|v| v.id == game.id) {
            list.remove(i);
        } else {
            let elsewhere = self.games.iter().any(|g| g.id != place && self.versions_of(g.id).iter().any(|v| v.id == game.id));
            if game.id == place || elsewhere || list.len() >= MAX_VERSIONS {
                return false;
            }
            // A game with a place of its own gives it up, and brings its versions along.
            if self.games.iter().any(|g| g.id == game.id) {
                list.extend(self.versions_of(game.id).into_iter().cloned());
                self.games.retain(|g| g.id != game.id);
                self.at = self.at.min(self.games.len().saturating_sub(1));
            }
            list.push(game);
        }
        self.version_at = self.version_at.min(list.len().saturating_sub(1));
        self.versions.insert(place, list);
        true
    }

    /// Back to the collection from the versions of a game.
    fn close_versions(&mut self) {
        self.place = None;
        self.search = Input::default();
        self.found = vec![];
        self.searching = false;
        self.focus = EditorFocus::Games;
    }

    /// The games of an order that are still in the collection.
    fn order_games(&self, order: usize) -> Vec<i64> {
        self.orders[order].games.iter().copied().filter(|id| self.games.iter().any(|g| g.id == *id)).collect()
    }

    /// The games as the current tab lists them, each with its number if it is part of it.
    pub fn listed(&self) -> Vec<(&Game, Option<usize>)> {
        if self.tab == 0 {
            return self.games.iter().enumerate().map(|(i, g)| (g, Some(i + 1))).collect();
        }
        let chosen = self.order_games(self.tab - 1);
        let inside = chosen.iter().enumerate().filter_map(|(i, id)| self.games.iter().find(|g| g.id == *id).map(|g| (g, Some(i + 1))));
        inside.chain(self.games.iter().filter(|g| !chosen.contains(&g.id)).map(|g| (g, None))).collect()
    }

    /// Every order needs a name of its own and some game.
    fn orders_complete(&self) -> bool {
        let names: HashSet<String> = self.orders.iter().map(|o| o.name.text().trim().to_lowercase()).collect();
        names.len() == self.orders.len() && !names.contains("") && (0..self.orders.len()).all(|i| !self.order_games(i).is_empty())
    }

    /// Whether closing now would lose something.
    pub fn dirty(&self) -> bool {
        self.changes() != Changes::default() || !self.note.text().trim().is_empty()
    }

    pub fn input(&mut self) -> Option<&mut Input> {
        match self.focus {
            EditorFocus::Name => Some(&mut self.name),
            EditorFocus::Description => Some(&mut self.description),
            EditorFocus::Search => Some(&mut self.search),
            EditorFocus::Note => Some(&mut self.note),
            EditorFocus::OrderName => self.tab.checked_sub(1).map(|i| &mut self.orders[i].name),
            EditorFocus::Tabs | EditorFocus::Games | EditorFocus::Found => None,
        }
    }

    fn step(&mut self, by: isize) {
        use EditorFocus::{Description, Found, Games, Name, Note, OrderName, Search, Tabs};
        let all = self.tab == 0;
        let (orders, form) = (self.orders_only, !self.orders_only);
        let order: Vec<EditorFocus> = [
            form.then_some(Name),
            form.then_some(Description),
            orders.then_some(Tabs),
            (orders && !all).then_some(OrderName),
            (!self.games.is_empty() && (form || !all)).then_some(Games),
            form.then_some(Search),
            (form && !self.found.is_empty()).then_some(Found),
            self.proposing().then_some(Note),
        ]
        .into_iter()
        .flatten()
        .collect();
        let at = order.iter().position(|f| *f == self.focus).unwrap_or(0) as isize;
        self.focus = order[(at + by).rem_euclid(order.len() as isize) as usize];
    }

    fn show_tab(&mut self, tab: usize) {
        self.tab = tab.min(self.orders.len());
        self.at = 0;
    }

    fn key_in_tabs(&mut self, key: KeyEvent) {
        match key.code {
            KeyCode::Left | KeyCode::Char('h') => self.show_tab(self.tab.saturating_sub(1)),
            KeyCode::Right | KeyCode::Char('l') => self.show_tab(self.tab + 1),
            KeyCode::Char('n') if self.orders.len() < MAX_ORDERS => {
                // It starts empty: choosing the games in turn fills it.
                self.orders.push(Draft { id: None, name: Input::default(), games: vec![] });
                self.show_tab(self.orders.len());
                self.focus = EditorFocus::OrderName;
            }
            KeyCode::Char('c') if self.tab > 0 => self.copy_order(),
            KeyCode::Char('x') | KeyCode::Delete if self.tab > 0 => {
                self.orders.remove(self.tab - 1);
                self.show_tab(self.tab - 1);
            }
            KeyCode::Down | KeyCode::Enter => self.step(1),
            KeyCode::Up => self.step(-1),
            _ => {}
        }
    }

    /// Fills the order on screen from the release dates, then from each other order in turn.
    fn copy_order(&mut self) {
        let current = self.tab - 1;
        let sources: Vec<Vec<i64>> = std::iter::once(self.games.iter().map(|g| g.id).collect())
            .chain((0..self.orders.len()).filter(|i| *i != current).map(|i| self.order_games(i)))
            .filter(|games: &Vec<i64>| !games.is_empty())
            .collect();
        let now = self.order_games(current);
        let next = sources.iter().position(|s| *s == now).map_or(0, |i| (i + 1) % sources.len());
        if let Some(games) = sources.get(next) {
            self.orders[current].games = games.clone();
        }
    }

    fn key_in_games(&mut self, key: KeyEvent) {
        let last = self.games.len().saturating_sub(1);
        match key.code {
            KeyCode::Up | KeyCode::Char('k') => self.at = self.at.saturating_sub(1),
            KeyCode::Down | KeyCode::Char('j') => self.at = (self.at + 1).min(last),
            _ if self.tab > 0 => self.key_in_order(key),
            KeyCode::Char('s') => {
                if let Some(id) = self.games.get(self.at).map(|g| g.id)
                    && !self.secondary.remove(&id)
                {
                    self.secondary.insert(id);
                }
            }
            KeyCode::Char('x') | KeyCode::Delete if !self.games.is_empty() => {
                self.games.remove(self.at);
                self.at = self.at.min(self.games.len().saturating_sub(1));
                if self.games.is_empty() {
                    self.focus = EditorFocus::Search;
                }
            }
            _ => {}
        }
    }

    fn key_in_order(&mut self, key: KeyEvent) {
        let Some(id) = self.listed().get(self.at).map(|(g, _)| g.id) else { return };
        let order = self.tab - 1;
        let mut games = self.order_games(order);
        let inside = games.iter().position(|g| *g == id);
        match (key.code, inside) {
            (KeyCode::Char(' ') | KeyCode::Enter, None) => games.push(id),
            (KeyCode::Char(' ' | 'x') | KeyCode::Enter | KeyCode::Delete, Some(i)) => {
                games.remove(i);
            }
            (KeyCode::Char('K'), Some(i)) if i > 0 => {
                games.swap(i, i - 1);
                self.at -= 1;
            }
            (KeyCode::Char('J'), Some(i)) if i + 1 < games.len() => {
                games.swap(i, i + 1);
                self.at += 1;
            }
            _ => return,
        }
        self.orders[order].games = games;
    }
}

impl App {
    pub(super) fn open_collections(&mut self) {
        self.collections = Some(CollectionMenu { items: vec![], at: 0, loaded: false });
        self.load_collections();
    }

    fn load_collections(&self) {
        self.spawn(|api| Msg::Collections(api.collections()));
    }

    pub(super) fn load_collection(&self, id: i64) {
        self.spawn(move |api| Msg::Collection(id, api.collection(id)));
    }

    pub(super) fn collections_listed(&mut self, listed: Result<Vec<Collection>>) {
        let Some(menu) = &mut self.collections else { return };
        match listed {
            Ok(items) => {
                // Stay on the same collection, as following moves it.
                let id = menu.items.get(menu.at).map(|c| c.id);
                menu.at = items.iter().position(|c| Some(c.id) == id).unwrap_or(menu.at.min(items.len().saturating_sub(1)));
                menu.items = items;
                menu.loaded = true;
            }
            Err(e) => {
                self.collections = None;
                self.error(e);
            }
        }
    }

    /// Shows a collection's games as a list, with everything that can be done on a game.
    fn open_collection(&mut self, collection: Collection) {
        self.collections = None;
        self.prompt = None;
        self.query = collection.name.clone();
        self.order = None;
        self.found_filter = Input::default();
        self.searching = true;
        self.results = Some(vec![]);
        let id = collection.id;
        self.open = Some(Open::Collection(Box::new(CollectionDetail { collection, ..Default::default() })));
        self.sync_selection();
        self.load_collection(id);
    }

    fn open_detail(&self) -> Option<&CollectionDetail> {
        match &self.open {
            Some(Open::Collection(detail)) => Some(detail),
            _ => None,
        }
    }

    pub(super) fn collection_opened(&mut self, id: i64, opened: Result<CollectionDetail>) {
        if self.open_detail().is_none_or(|d| d.collection.id != id) {
            return;
        }
        self.searching = false;
        match opened {
            Ok(detail) => {
                // The version on screen may change, so keep to its place.
                let place = self.selected().map(|r| detail.place_of(r.game.id));
                // Opens on the order being played.
                if self.open_detail().is_some_and(|d| d.rows.is_empty()) {
                    self.order = detail.run.and_then(|r| r.order);
                }
                // It may have been deleted meanwhile.
                self.order = self.order.filter(|id| detail.orders.iter().any(|o| o.id == *id));
                self.results = Some(detail.ordered(self.order));
                if let Some(at) = &mut self.proposals {
                    *at = (*at).min(detail.proposals.len().saturating_sub(1));
                }
                let selected = self.results.iter().flatten().map(|r| r.game.id).find(|id| Some(detail.place_of(*id)) == place);
                self.open = Some(Open::Collection(Box::new(detail)));
                self.select_game(selected);
            }
            // Most likely deleted meanwhile.
            Err(e) => {
                self.proposals = None;
                self.close_search();
                self.error(e);
            }
        }
    }

    pub(super) fn collections_changed(&mut self, saved: Result<()>, (es, en): (&'static str, &'static str)) {
        match saved {
            Ok(()) => self.notice = Some((tr(es, en).into(), false)),
            Err(e) => self.error(e),
        }
        self.load_collections();
        self.reload_open();
    }

    pub(super) fn editor_saved(&mut self, saved: Result<()>, done: (&'static str, &'static str)) {
        match saved {
            Ok(()) => {
                self.editor = None;
                self.collections_changed(Ok(()), done);
            }
            Err(e) => {
                if let Some(editor) = &mut self.editor {
                    editor.busy = false;
                }
                self.error(e);
            }
        }
    }

    pub(super) fn editor_found(&mut self, query: String, found: Result<(Vec<Row>, bool)>) {
        let Some(editor) = self.editor.as_mut().filter(|e| e.searching && e.search.text().trim() == query) else { return };
        editor.searching = false;
        match found {
            Ok((rows, _)) => {
                editor.found = rows.into_iter().map(|r| r.game).collect();
                editor.found_at = 0;
            }
            Err(e) => self.error(e),
        }
    }

    fn follow(&mut self, id: i64, follow: bool) {
        let done = if follow { ("Ahora sigues la colección", "You follow the collection now") } else { ("Has dejado de seguirla", "You no longer follow it") };
        self.spawn(move |api| Msg::CollectionsChanged(api.follow(id, follow), done));
    }

    pub(super) fn toggle_follow(&mut self) {
        if let Some((id, following)) = self.open_detail().map(|d| (d.collection.id, d.collection.following)) {
            self.follow(id, !following);
        }
    }

    pub(super) fn edit_open_collection(&mut self) {
        // Not before its games have arrived: saving would take them all out.
        if !self.searching && self.open_detail().is_some() {
            self.editor = self.open_detail().map(|d| Editor::new(Some(d)));
        }
    }

    /// The whole list, then each order, and round again.
    pub(super) fn next_order(&mut self) {
        let Some(detail) = self.open_detail() else { return };
        let at = detail.orders.iter().position(|o| Some(o.id) == self.order).map_or(0, |i| i + 1);
        let order = detail.orders.get(at).map(|o| o.id);
        let rows = detail.ordered(order);
        let selected = self.selected().map(|r| r.game.id);
        self.order = order;
        self.results = Some(rows);
        self.list.select(Some(0));
        self.select_game(selected);
    }

    pub(super) fn show_versions(&mut self) {
        let Some(id) = self.selected().map(|r| r.game.id) else { return };
        let Some(detail) = self.open_detail().filter(|_| !self.searching) else { return };
        let place = detail.place_of(id);
        match detail.versions.get(&place) {
            Some(v) => {
                let at = detail.all_versions(place).iter().position(|r| r.game.id == v.shown).unwrap_or(0);
                self.picking = Some((place, at));
            }
            None => self.notice = Some((tr("Este juego no tiene otras versiones aquí", "This game has no other versions here").into(), false)),
        }
    }

    pub(super) fn versions_key(&mut self, key: KeyEvent) {
        let Some((place, at)) = self.picking else { return };
        let Some(detail) = self.open_detail() else {
            self.picking = None;
            return;
        };
        let (collection, all) = (detail.collection.id, detail.all_versions(place));
        let version = match key.code {
            KeyCode::Down | KeyCode::Char('j') => return self.picking = Some((place, (at + 1).min(all.len().saturating_sub(1)))),
            KeyCode::Up | KeyCode::Char('k') => return self.picking = Some((place, at.saturating_sub(1))),
            KeyCode::Enter => all.get(at).map(|r| r.game.id),
            KeyCode::Char('a') => None,
            KeyCode::Esc | KeyCode::Char('q') => return self.picking = None,
            _ => return,
        };
        self.picking = None;
        self.spawn(move |api| Msg::CollectionsChanged(api.pick_version(collection, place, version), ("Versión elegida", "Version picked")));
    }

    pub(super) fn show_proposals(&mut self) {
        if !self.searching && self.open_detail().is_some() {
            self.proposals = Some(0);
        }
    }

    pub(super) fn collections_key(&mut self, key: KeyEvent) {
        let Some(menu) = &mut self.collections else { return };
        let selected = menu.items.get(menu.at);
        match key.code {
            KeyCode::Esc | KeyCode::Char('q') => self.collections = None,
            KeyCode::Down | KeyCode::Char('j') => menu.at = (menu.at + 1).min(menu.items.len().saturating_sub(1)),
            KeyCode::Up | KeyCode::Char('k') => menu.at = menu.at.saturating_sub(1),
            KeyCode::Char('n') => {
                self.collections = None;
                self.editor = Some(Editor::new(None));
            }
            KeyCode::Enter => {
                if let Some(collection) = selected.cloned() {
                    self.open_collection(collection);
                }
            }
            KeyCode::Char('m') => {
                if let Some((id, following)) = selected.map(|c| (c.id, c.following)) {
                    self.follow(id, !following);
                }
            }
            KeyCode::Char('x') | KeyCode::Delete => {
                self.confirm = selected.filter(|c| c.can_edit).map(|c| Confirm::DeleteCollection(c.id));
            }
            _ => {}
        }
    }

    pub(super) fn proposals_key(&mut self, key: KeyEvent) {
        let Some(at) = self.proposals else { return };
        let Some(detail) = self.open_detail() else {
            self.proposals = None;
            return;
        };
        let (id, can_edit, len) = (detail.collection.id, detail.collection.can_edit, detail.proposals.len());
        let selected = detail.proposals.get(at).map(|p| (p.id, p.mine, p.status == "pending"));
        match (key.code, selected) {
            (KeyCode::Esc | KeyCode::Char('q'), _) => self.proposals = None,
            (KeyCode::Down | KeyCode::Char('j'), _) => self.proposals = Some((at + 1).min(len.saturating_sub(1))),
            (KeyCode::Up | KeyCode::Char('k'), _) => self.proposals = Some(at.saturating_sub(1)),
            (KeyCode::Char(c @ ('a' | 'r')), Some((proposal, _, true))) if can_edit => {
                let accept = c == 'a';
                let done = if accept { ("Propuesta aceptada", "Proposal accepted") } else { ("Propuesta rechazada", "Proposal rejected") };
                self.spawn(move |api| Msg::CollectionsChanged(api.decide(id, proposal, accept), done));
            }
            (KeyCode::Char('x') | KeyCode::Delete, Some((proposal, true, _))) => {
                self.spawn(move |api| Msg::CollectionsChanged(api.withdraw(id, proposal), ("Propuesta retirada", "Proposal withdrawn")));
            }
            _ => {}
        }
    }

    fn save_editor(&mut self) {
        let Some(editor) = self.editor.as_mut().filter(|e| !e.busy) else { return };
        let changes = editor.changes();
        if editor.name.text().trim().is_empty() {
            self.notice = Some((tr("Ponle un nombre", "Give it a name").into(), true));
            return;
        }
        if !editor.orders_complete() {
            self.notice = Some((tr("Cada orden necesita un nombre distinto y algún juego", "Every order needs its own name and some game").into(), true));
            return;
        }
        if changes == Changes::default() {
            self.notice = Some((tr("No has cambiado nada", "Nothing has changed").into(), true));
            return;
        }
        editor.busy = true;
        match &editor.before {
            None => self.spawn(move |api| Msg::EditorSaved(api.create_collection(&changes), ("Colección creada", "Collection created"))),
            Some(b) if b.can_edit => {
                let id = b.id;
                self.spawn(move |api| Msg::EditorSaved(api.change_collection(id, &changes), ("Colección guardada", "Collection saved")));
            }
            Some(b) => {
                let (id, note) = (b.id, editor.note.text());
                self.spawn(move |api| Msg::EditorSaved(api.propose(id, &changes, &note), ("Propuesta enviada", "Proposal sent")));
            }
        }
    }

    fn editor_search(&mut self) {
        let Some(editor) = &mut self.editor else { return };
        let query = editor.search.text().trim().to_owned();
        if !query.is_empty() {
            editor.searching = true;
            editor.found = vec![];
            self.spawn(move |api| {
                let found = api.search(&query);
                Msg::EditorFound(query, found)
            });
        }
    }

    /// Shows the versions of a game in the editor, with what may be one of them already searched for.
    fn open_place(&mut self, place: i64) {
        let Some(editor) = &mut self.editor else { return };
        let Some(name) = editor.games.iter().find(|g| g.id == place).map(|g| g.name.clone()) else { return };
        editor.place = Some(place);
        editor.version_at = 0;
        editor.search = Input::new(&name);
        editor.found = vec![];
        editor.focus = EditorFocus::Search;
        editor.searching = true;
        self.spawn(move |api| {
            let found = api.versions(place).and_then(|mut games| {
                for row in api.search(&name)?.0 {
                    if !games.iter().any(|g| g.id == row.game.id) {
                        games.push(row.game);
                    }
                }
                games.retain(|g| g.id != place);
                Ok((games.into_iter().map(|game| Row { game, status: None, playthroughs: 0, tags: vec![] }).collect(), true))
            });
            Msg::EditorFound(name, found)
        });
    }

    pub(super) fn edit_versions(&mut self) {
        let Some(id) = self.selected().map(|r| r.game.id) else { return };
        let Some(place) = self.open_detail().map(|d| d.place_of(id)) else { return };
        self.edit_open_collection();
        if let Some(editor) = &mut self.editor {
            editor.direct = true;
            self.open_place(place);
        }
    }

    pub(super) fn edit_orders(&mut self) {
        self.edit_open_collection();
        if let Some(editor) = &mut self.editor {
            editor.orders_only = true;
            editor.tab = usize::from(!editor.orders.is_empty());
            editor.focus = EditorFocus::Tabs;
        }
    }

    /// Starts playing in the order on screen, or stops if that is the one being played.
    pub(super) fn toggle_playing(&mut self) {
        let Some((id, run)) = self.open_detail().filter(|_| !self.searching).map(|d| (d.collection.id, d.run)) else { return };
        let order = self.order;
        if run.is_some_and(|r| r.order == order) {
            self.spawn(move |api| Msg::CollectionsChanged(api.stop_playing(id), ("Has dejado de jugarla", "You stopped playing it")));
        } else {
            let secondary = run.is_none_or(|r| r.secondary);
            self.spawn(move |api| Msg::CollectionsChanged(api.play(id, order, secondary), ("Jugando en este orden", "Playing in this order")));
        }
    }

    pub(super) fn toggle_run_secondary(&mut self) {
        let Some((id, Some(run))) = self.open_detail().map(|d| (d.collection.id, d.run)) else { return };
        let done = if run.secondary { ("Se saltan los secundarios", "Secondary games are left out") } else { ("Con secundarios", "With secondary games") };
        self.spawn(move |api| Msg::CollectionsChanged(api.play(id, run.order, !run.secondary), done));
    }

    pub(super) fn toggle_skip(&mut self) {
        let Some(game) = self.selected().map(|r| r.game.id) else { return };
        let Some(detail) = self.open_detail().filter(|_| !self.searching) else { return };
        let (id, place) = (detail.collection.id, detail.place_of(game));
        let on = !detail.skipped.contains(&place);
        let done = if on { ("Juego saltado", "Game skipped") } else { ("Ya no se salta", "No longer skipped") };
        self.spawn(move |api| Msg::CollectionsChanged(api.skip(id, place, on), done));
    }

    fn editor_versions_key(&mut self, key: KeyEvent) {
        use EditorFocus::{Found, Games, Search};
        let Some(editor) = &mut self.editor else { return };
        let Some(place) = editor.place else { return };
        let count = editor.versions_of(place).len();
        let order: Vec<EditorFocus> = [(count > 0).then_some(Games), Some(Search), (!editor.found.is_empty()).then_some(Found)].into_iter().flatten().collect();
        let at = order.iter().position(|f| *f == editor.focus).unwrap_or(0);
        match (key.code, editor.focus) {
            (KeyCode::Esc, _) if editor.direct && editor.dirty() => self.confirm = Some(Confirm::Discard),
            (KeyCode::Esc, _) if editor.direct => self.editor = None,
            (KeyCode::Esc, _) => editor.close_versions(),
            (KeyCode::Tab, _) => editor.focus = order[(at + 1) % order.len()],
            (KeyCode::BackTab, _) => editor.focus = order[(at + order.len() - 1) % order.len()],
            (KeyCode::Up | KeyCode::Char('k'), Games) => editor.version_at = editor.version_at.saturating_sub(1),
            (KeyCode::Down | KeyCode::Char('j'), Games) => editor.version_at = (editor.version_at + 1).min(count.saturating_sub(1)),
            (KeyCode::Char('x') | KeyCode::Delete, Games) => {
                if let Some(game) = editor.versions_of(place).get(editor.version_at).copied().cloned() {
                    editor.toggle_version(game);
                }
                if editor.versions_of(place).is_empty() {
                    editor.focus = Search;
                }
            }
            (KeyCode::Up | KeyCode::Char('k'), Found) if editor.found_at > 0 => editor.found_at -= 1,
            (KeyCode::Up | KeyCode::Char('k'), Found) => editor.focus = Search,
            (KeyCode::Down | KeyCode::Char('j'), Found) => editor.found_at = (editor.found_at + 1).min(editor.found.len().saturating_sub(1)),
            (KeyCode::Enter | KeyCode::Char(' '), Found) => {
                if let Some(game) = editor.found.get(editor.found_at).cloned()
                    && !editor.toggle_version(game)
                {
                    self.notice = Some((tr("Ese juego ya está en la colección", "That game is already in the collection").into(), true));
                }
            }
            (KeyCode::Enter, Search) => self.editor_search(),
            (KeyCode::Down, Search) if !editor.found.is_empty() => editor.focus = Found,
            (_, Search) => editor.search.key(key),
            _ => {}
        }
    }

    pub(super) fn editor_key(&mut self, key: KeyEvent) {
        let Some(editor) = &mut self.editor else { return };
        if editor.place.is_some() && !(key.code == KeyCode::Char('s') && key.modifiers.contains(KeyModifiers::CONTROL)) {
            return self.editor_versions_key(key);
        }
        if let (KeyCode::Char('v'), EditorFocus::Games, false) = (key.code, editor.focus, editor.orders_only) {
            if let Some(place) = editor.games.get(editor.at).map(|g| g.id) {
                self.open_place(place);
            }
            return;
        }
        match (key.code, editor.focus) {
            (KeyCode::Esc, _) if editor.dirty() => self.confirm = Some(Confirm::Discard),
            (KeyCode::Esc, _) => self.editor = None,
            (KeyCode::Char('s'), _) if key.modifiers.contains(KeyModifiers::CONTROL) => self.save_editor(),
            (KeyCode::Tab, _) => editor.step(1),
            (KeyCode::BackTab, _) => editor.step(-1),
            (_, EditorFocus::Tabs) => editor.key_in_tabs(key),
            (_, EditorFocus::Games) => editor.key_in_games(key),
            (KeyCode::Up | KeyCode::Char('k'), EditorFocus::Found) if editor.found_at > 0 => editor.found_at -= 1,
            (KeyCode::Up | KeyCode::Char('k'), EditorFocus::Found) => editor.focus = EditorFocus::Search,
            (KeyCode::Down | KeyCode::Char('j'), EditorFocus::Found) => editor.found_at = (editor.found_at + 1).min(editor.found.len().saturating_sub(1)),
            (KeyCode::Enter | KeyCode::Char(' '), EditorFocus::Found) => {
                let Some(game) = editor.found.get(editor.found_at) else { return };
                match editor.games.iter().position(|g| g.id == game.id) {
                    Some(i) => {
                        editor.games.remove(i);
                        editor.at = editor.at.min(editor.games.len().saturating_sub(1));
                    }
                    None => {
                        editor.games.push(game.clone());
                        editor.games.sort_by_key(|g| (g.release_date.is_none(), g.release_date.clone(), g.name.clone()));
                    }
                }
            }
            (KeyCode::Enter, EditorFocus::Search) => self.editor_search(),
            (KeyCode::Down | KeyCode::Enter, _) => editor.step(1),
            (KeyCode::Up, _) => editor.step(-1),
            _ => {
                if let Some(input) = editor.input() {
                    input.key(key);
                }
            }
        }
    }
}
