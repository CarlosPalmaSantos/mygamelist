//! Folders and public collections: the menu that lists them, and the games of an open one.

use std::collections::HashSet;

use ratatui::crossterm::event::{KeyCode, KeyEvent};
use serde_json::json;

use super::{App, Confirm, Msg};
use crate::{
    api::{Folder, Result, Row},
    input::Input,
    lang::tr,
};

/// The popup over the list: to open a folder, or to choose which ones hold a game.
pub struct FolderMenu {
    /// `Some` when putting that game (id and name) in folders.
    pub game: Option<(i64, String)>,
    /// The user's own first, then other people's collections.
    pub folders: Vec<Folder>,
    /// Ids of the folders that hold the game.
    pub inside: HashSet<i64>,
    pub at: usize,
    pub loaded: bool,
    /// Typing a name: for the folder with that id, or for a new one.
    pub naming: Option<(Option<i64>, Input)>,
}

impl FolderMenu {
    pub fn selected(&self) -> Option<&Folder> {
        self.folders.get(self.at)
    }
}

/// What the menu shows: the folders, and which hold the game in question.
pub type Listing = Result<(Vec<Folder>, Vec<i64>)>;

impl App {
    pub(super) fn open_folders(&mut self, game: Option<(i64, String)>) {
        self.menu = Some(FolderMenu { game, folders: vec![], inside: HashSet::new(), at: 0, loaded: false, naming: None });
        self.load_folders();
    }

    fn load_folders(&self) {
        let Some(menu) = &self.menu else { return };
        let game = menu.game.as_ref().map(|(id, _)| *id);
        self.spawn(move |api| {
            let listing = || {
                let mut folders = api.folders()?;
                let inside = match game {
                    Some(id) => api.game(id)?.folder_ids,
                    None => {
                        folders.extend(api.collections()?.into_iter().filter(|f| !f.mine));
                        vec![]
                    }
                };
                Ok((folders, inside))
            };
            Msg::Folders(game, listing())
        });
    }

    /// Shows a folder's games as a list, with everything that can be done on a game.
    fn open_folder(&mut self, folder: Folder) {
        self.menu = None;
        self.prompt = None;
        self.query = folder.name.clone();
        self.found_filter = Input::default();
        self.searching = true;
        self.results = Some(vec![]);
        let id = folder.id;
        self.folder = Some(folder);
        self.sync_selection();
        self.load_folder(id);
    }

    fn load_folder(&self, id: i64) {
        self.spawn(move |api| Msg::Folder(id, api.folder(id)));
    }

    pub(super) fn folders_listed(&mut self, game: Option<i64>, listing: Listing) {
        // Ignore the answer for a menu that was closed or reopened for something else.
        let Some(menu) = self.menu.as_mut().filter(|m| m.game.as_ref().map(|(id, _)| *id) == game) else { return };
        match listing {
            Ok((folders, inside)) => {
                menu.folders = folders;
                menu.inside = inside.into_iter().collect();
                menu.at = menu.at.min(menu.folders.len().saturating_sub(1));
                menu.loaded = true;
            }
            Err(e) => {
                self.menu = None;
                self.error(e);
            }
        }
    }

    pub(super) fn folder_opened(&mut self, id: i64, opened: Result<(Folder, Vec<Row>)>) {
        if self.folder.as_ref().is_none_or(|f| f.id != id) {
            return;
        }
        self.searching = false;
        match opened {
            Ok((folder, rows)) => {
                let selected = self.selected().map(|r| r.game.id);
                self.folder = Some(folder);
                self.results = Some(rows);
                self.select_game(selected);
            }
            Err(e) => self.error(e),
        }
    }

    /// Something about the folders was saved: show what there is now.
    pub(super) fn folders_changed(&mut self, saved: Result<()>, (es, en): (&'static str, &'static str)) {
        match saved {
            Ok(()) => self.notice = Some((tr(es, en).into(), false)),
            Err(e) => self.error(e),
        }
        self.load_folders();
        if let Some(folder) = &self.folder {
            self.load_folder(folder.id);
        }
    }

    pub(super) fn menu_key(&mut self, key: KeyEvent) {
        let Some(menu) = &mut self.menu else { return };
        if let Some((id, name)) = &mut menu.naming {
            match key.code {
                KeyCode::Esc => menu.naming = None,
                KeyCode::Enter if !name.text().trim().is_empty() => {
                    let (id, name) = (*id, name.text());
                    let game = menu.game.as_ref().map(|(id, _)| *id);
                    menu.naming = None;
                    self.spawn(move |api| {
                        let saved = match id {
                            Some(id) => api.update_folder(id, json!({ "name": name })),
                            // A folder made from a game starts with it inside.
                            None => api.create_folder(&name).and_then(|f| game.map_or(Ok(()), |g| api.set_in_folder(f.id, g, true))),
                        };
                        Msg::FoldersChanged(saved, ("Carpeta guardada", "Folder saved"))
                    });
                }
                _ => name.key(key),
            }
            return;
        }
        let len = menu.folders.len();
        match key.code {
            KeyCode::Esc | KeyCode::Char('q') => self.menu = None,
            KeyCode::Down | KeyCode::Char('j') => menu.at = (menu.at + 1).min(len.saturating_sub(1)),
            KeyCode::Up | KeyCode::Char('k') => menu.at = menu.at.saturating_sub(1),
            KeyCode::Char('n') => menu.naming = Some((None, Input::default())),
            KeyCode::Enter | KeyCode::Char(' ') => {
                let Some(folder) = menu.selected().cloned() else { return };
                match &menu.game {
                    Some((game, _)) => {
                        let (game, put) = (*game, !menu.inside.contains(&folder.id));
                        let done = if put { ("Añadido a la carpeta", "Added to the folder") } else { ("Quitado de la carpeta", "Removed from the folder") };
                        self.spawn(move |api| Msg::FoldersChanged(api.set_in_folder(folder.id, game, put), done));
                    }
                    None => self.open_folder(folder),
                }
            }
            // Renaming, publishing and deleting are for one's own folders, from the list of them.
            KeyCode::Char('r' | 'p' | 'x') | KeyCode::Delete if menu.game.is_none() => {
                let Some(folder) = menu.selected().filter(|f| f.mine).cloned() else { return };
                match key.code {
                    KeyCode::Char('r') => menu.naming = Some((Some(folder.id), Input::new(&folder.name))),
                    KeyCode::Char('p') => {
                        let public = !folder.public;
                        let done = if public {
                            ("Publicada como colección", "Published as a collection")
                        } else {
                            ("Vuelve a ser privada", "Private again")
                        };
                        self.spawn(move |api| Msg::FoldersChanged(api.update_folder(folder.id, json!({ "public": public })), done));
                    }
                    _ => self.confirm = Some(Confirm::DeleteFolder(folder.id)),
                }
            }
            _ => {}
        }
    }
}
