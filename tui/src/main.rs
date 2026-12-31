mod api;
mod app;
mod input;
mod ui;

use std::{io, sync::mpsc, time::Duration};

use ratatui::{
    DefaultTerminal,
    crossterm::{
        event::{self, DisableBracketedPaste, EnableBracketedPaste},
        execute,
    },
};
use ratatui_image::picker::Picker;

use crate::{api::Session, app::App};

fn main() -> io::Result<()> {
    // Release builds take the version from the git tag.
    let version = option_env!("MYGAMELIST_VERSION").unwrap_or(env!("CARGO_PKG_VERSION"));
    if std::env::args().len() > 1 {
        println!("mygamelist {version}\nCliente de terminal. Ábrelo sin argumentos y pulsa ? para ver las teclas.");
        return Ok(());
    }
    let terminal = ratatui::init();
    let _ = execute!(io::stdout(), EnableBracketedPaste);
    let result = run(terminal);
    let _ = execute!(io::stdout(), DisableBracketedPaste);
    ratatui::restore();
    result
}

fn run(mut terminal: DefaultTerminal) -> io::Result<()> {
    // Detects Kitty graphics (or Sixel, or iTerm2) and falls back to coloured half blocks.
    let picker = Picker::from_query_stdio().unwrap_or_else(|_| Picker::halfblocks());
    let (tx, rx) = mpsc::channel();
    let mut app = App::new(Session::load(), picker, tx);
    while !app.quit {
        let wait = app.tick();
        terminal.draw(|frame| ui::draw(frame, &mut app))?;
        // Poll in short steps so that network answers show up promptly.
        let step = Duration::from_millis(30);
        let mut waited = Duration::ZERO;
        loop {
            if event::poll(step)? {
                app.event(event::read()?);
                break;
            }
            if let Ok(msg) = rx.try_recv() {
                app.message(msg);
                break;
            }
            waited += step;
            if waited >= wait {
                break;
            }
        }
        while let Ok(msg) = rx.try_recv() {
            app.message(msg);
        }
    }
    Ok(())
}
