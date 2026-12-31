//! Collections: the menu that lists them, the games of an open one, its editor and its proposals.

use ratatui::crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use super::{App, Confirm, Msg, Open};
use crate::{
    api::{Changes, Collection, CollectionDetail, Game, Result, Row},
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
}

/// Creates or edits a collection; for those who cannot edit it, the same form sends a proposal.
pub struct Editor {
    /// `None` for a new collection.
    pub before: Option<Before>,
    pub name: Input,
    pub description: Input,
    pub note: Input,
    pub search: Input,
    pub games: Vec<Game>,
    pub found: Vec<Game>,
    pub at: usize,
    pub found_at: usize,
    pub focus: EditorFocus,
    pub searching: bool,
    pub busy: bool,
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
            }),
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
        // Without an order, the server appends what is new after what stays.
        let appended: Vec<i64> = old.iter().copied().filter(|id| ids.contains(id)).chain(add.iter().copied()).collect();
        Changes {
            name: (name != old_name).then_some(name),
            description: (description != old_description).then_some(description),
            add,
            remove,
            order: if appended == ids { vec![] } else { ids },
        }
    }

    pub fn input(&mut self) -> Option<&mut Input> {
        match self.focus {
            EditorFocus::Name => Some(&mut self.name),
            EditorFocus::Description => Some(&mut self.description),
            EditorFocus::Search => Some(&mut self.search),
            EditorFocus::Note => Some(&mut self.note),
            EditorFocus::Games | EditorFocus::Found => None,
        }
    }

    fn step(&mut self, by: isize) {
        use EditorFocus::{Description, Found, Games, Name, Note, Search};
        let order: Vec<EditorFocus> = [
            Some(Name),
            Some(Description),
            (!self.games.is_empty()).then_some(Games),
            Some(Search),
            (!self.found.is_empty()).then_some(Found),
            self.proposing().then_some(Note),
        ]
        .into_iter()
        .flatten()
        .collect();
        let at = order.iter().position(|f| *f == self.focus).unwrap_or(0) as isize;
        self.focus = order[(at + by).rem_euclid(order.len() as isize) as usize];
    }

    fn key_in_games(&mut self, key: KeyEvent) {
        let last = self.games.len().saturating_sub(1);
        match key.code {
            KeyCode::Up | KeyCode::Char('k') => self.at = self.at.saturating_sub(1),
            KeyCode::Down | KeyCode::Char('j') => self.at = (self.at + 1).min(last),
            KeyCode::Char('K') if self.at > 0 => {
                self.games.swap(self.at, self.at - 1);
                self.at -= 1;
            }
            KeyCode::Char('J') if self.at < last => {
                self.games.swap(self.at, self.at + 1);
                self.at += 1;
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
                let selected = self.selected().map(|r| r.game.id);
                self.results = Some(detail.rows.clone());
                if let Some(at) = &mut self.proposals {
                    *at = (*at).min(detail.proposals.len().saturating_sub(1));
                }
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

    pub(super) fn editor_key(&mut self, key: KeyEvent) {
        let Some(editor) = &mut self.editor else { return };
        match (key.code, editor.focus) {
            (KeyCode::Esc, _) => self.editor = None,
            (KeyCode::Char('s'), _) if key.modifiers.contains(KeyModifiers::CONTROL) => self.save_editor(),
            (KeyCode::Tab, _) => editor.step(1),
            (KeyCode::BackTab, _) => editor.step(-1),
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
                    None => editor.games.push(game.clone()),
                }
            }
            (KeyCode::Enter, EditorFocus::Search) => {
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
