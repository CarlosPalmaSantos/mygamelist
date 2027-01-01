use ratatui::{
    Frame,
    layout::{Constraint, Layout, Margin, Rect},
    style::{Color, Modifier, Style, Stylize},
    text::{Line, Span, Text},
    widgets::{Block, BorderType, Cell, Clear, List, ListItem, ListState, Padding, Paragraph, Row as TableRow, Scrollbar, ScrollbarOrientation, ScrollbarState, Table, Wrap},
};
use ratatui_image::{Resize, StatefulImage};

use crate::{
    api::{CollectionDetail, Order, Playthrough, Proposal, Status},
    app::{App, CollectionMenu, Confirm, Editor, EditorFocus, Field, Focus, FolderMenu, Form, GameForm, Login, Open, Prompt},
    input::Input,
    lang::{Lang, tr, trf},
    theme,
};

const ACCENT: Color = Color::Cyan;
/// Tallest a cover gets, in rows. A row is as tall as two columns are wide, so 3:4 is 1.5 columns per row.
const COVER_ROWS: u16 = 15;
/// Below this width the detail replaces the list instead of sitting beside it.
const WIDE: u16 = 80;

fn status_color(status: Status) -> Color {
    match status {
        Status::Pending => Color::Gray,
        Status::Playing => Color::Green,
        Status::Paused => Color::Yellow,
        Status::Played => Color::Blue,
        Status::Platinum => Color::Magenta,
        Status::Dropped => Color::Red,
    }
}

fn panel(title: impl Into<Line<'static>>, active: bool) -> Block<'static> {
    let color = if active { ACCENT } else { Color::DarkGray };
    Block::bordered().border_type(BorderType::Rounded).border_style(color).title(title).padding(Padding::horizontal(1))
}

/// Shortcuts for the bottom line: each key stands out from what it does.
fn keys(list: &[(&'static str, &'static str)]) -> Line<'static> {
    let mut spans = vec![];
    for (key, what) in list {
        spans.extend([Span::styled(*key, Style::new().fg(ACCENT).bold()), format!(" {what}   ").dark_gray()]);
    }
    Line::from(spans)
}

fn popup(frame: &mut Frame, width: u16, height: u16) -> Rect {
    let area = frame.area().centered(Constraint::Length(width), Constraint::Length(height));
    frame.render_widget(Clear, area);
    area
}

pub fn draw(frame: &mut Frame, app: &mut App) {
    draw_screen(frame, app);
    theme::paint(frame.buffer_mut());
}

fn draw_screen(frame: &mut Frame, app: &mut App) {
    if let Some(login) = &app.login {
        draw_login(frame, login, app.notice.as_ref());
        return;
    }
    let [tabs, body, bottom] =
        Layout::vertical([Constraint::Length(1), Constraint::Fill(1), Constraint::Length(1)]).areas(frame.area());
    draw_tabs(frame, app, tabs);
    if body.width >= WIDE {
        let [left, right] = Layout::horizontal([Constraint::Percentage(45), Constraint::Fill(1)]).areas(body);
        draw_left(frame, app, left);
        draw_detail(frame, app, right);
    } else if app.focus == Focus::Runs {
        draw_detail(frame, app, body);
    } else {
        draw_left(frame, app, body);
    }
    draw_bottom(frame, app, bottom);
    if let Some(form) = &app.form {
        draw_form(frame, form, app.notice.as_ref());
    }
    if let Some(form) = &app.game_form {
        draw_game_form(frame, form, app.notice.as_ref());
    }
    if let Some(menu) = &app.collections {
        draw_collections(frame, menu);
    }
    if let (Some(at), Some(Open::Collection(detail))) = (app.proposals, &app.open) {
        draw_proposals(frame, detail, at, app.notice.as_ref());
    }
    if let (Some((place, at)), Some(Open::Collection(detail))) = (app.picking, &app.open) {
        draw_versions(frame, detail, place, at);
    }
    if let Some(editor) = &app.editor {
        draw_editor(frame, editor, app.notice.as_ref());
    }
    if let Some(menu) = &app.menu {
        draw_menu(frame, menu);
    }
    if let Some(confirm) = app.confirm {
        draw_confirm(frame, app, confirm);
    }
    if app.help {
        draw_help(frame);
    }
}

fn draw_tabs(frame: &mut Frame, app: &App, area: Rect) {
    if let Some(open) = &app.open {
        let rows = app.results.iter().flatten();
        let done = rows.clone().filter(|r| matches!(r.status, Some(Status::Played | Status::Platinum))).count();
        let total = rows.count();
        let (done, total, extras) = match open {
            Open::Folder(_) => (done, total, None),
            // Whatever the order on screen, progress speaks of the whole collection.
            Open::Collection(d) => {
                let count = |secondary: bool, finished: bool| {
                    d.rows.iter().filter(|r| d.secondary.contains(&r.game.id) == secondary && (!finished || d.finished(r.game.id))).count()
                };
                (count(false, true), count(false, false), Some((count(true, true), count(true, false))).filter(|e| e.1 > 0))
            }
        };
        let mut about = trf!("  {done}/{total} completados", "  {done}/{total} completed");
        if let Some((done, total)) = extras {
            about += &trf!(" · secundarios ◇ {done}/{total}", " · secondary ◇ {done}/{total}");
        }
        let name = match open {
            Open::Folder(f) => &f.name,
            Open::Collection(detail) => {
                let c = &detail.collection;
                if let Some(run) = detail.run {
                    let order = detail.orders.iter().find(|o| Some(o.id) == run.order).map_or(tr("por fecha", "by date"), |o| &o.name);
                    let next = detail.upcoming.first().and_then(|id| detail.ordered(None).into_iter().find(|r| detail.place_of(r.game.id) == *id));
                    let next = next.map_or_else(|| tr("nada pendiente", "nothing left").to_owned(), |r| r.game.name);
                    about += &trf!(" · ▶ {order}: {next}", " · ▶ {order}: {next}");
                }
                if !c.mine {
                    let owner = &c.owner;
                    about += &trf!(" · de {owner}", " · by {owner}");
                }
                if c.following {
                    about += tr(" · siguiendo", " · following");
                }
                if c.pending > 0 {
                    let n = c.pending;
                    about += &trf!(" · {n} por revisar (P)", " · {n} to review (P)");
                }
                &c.name
            }
        };
        let back = tr("  Esc: volver", "  Esc: back");
        let name = format!(" {name} ");
        frame.render_widget(Line::from(vec![name.fg(ACCENT).bold().reversed(), about.into(), back.dark_gray()]), area);
        return;
    }
    if app.results.is_some() {
        let query = &app.query;
        let title = trf!(" Resultados para «{query}» ", " Results for “{query}” ");
        let back = tr("  Esc: volver a mis juegos", "  Esc: back to my games");
        frame.render_widget(Line::from(vec![title.fg(ACCENT).bold().reversed(), back.dark_gray()]), area);
        return;
    }
    let mut counts = [0; Status::ALL.len()];
    for row in app.matching() {
        if let Some(status) = row.status {
            counts[status as usize] += 1;
        }
    }
    let tab = |label: String, color: Color, active: bool| {
        let style = Style::new().fg(color);
        Span::styled(label, if active { style.add_modifier(Modifier::BOLD | Modifier::REVERSED) } else { style })
    };
    let tabs = |full: bool| {
        let mut spans = vec![tab(format!(" {} {} ", tr("Todos", "All"), counts.iter().sum::<usize>()), ACCENT, app.tab.is_none())];
        for s in Status::ALL {
            let (count, active) = (counts[s as usize], app.tab == Some(s));
            let label = if full || active { format!(" {} {} {count} ", s.icon(), s.label()) } else { format!(" {} {count} ", s.icon()) };
            spans.push(tab(label, status_color(s), active));
        }
        Line::from(spans)
    };
    // Without room for every name, only the current tab shows its own.
    let line = Some(tabs(true)).filter(|l| l.width() <= area.width as usize).unwrap_or_else(|| tabs(false));
    frame.render_widget(line, area);
}

/// The list, under a box for whatever is being searched or filtered.
fn draw_left(frame: &mut Frame, app: &mut App, area: Rect) {
    let (label, input) = match app.prompt {
        Some(Prompt::Search) => (tr(" Buscar un juego ", " Search for a game "), &app.search),
        _ => (tr(" Filtrar ", " Filter "), app.filter()),
    };
    let typing = app.prompt.is_some();
    if !typing && input.text().is_empty() {
        draw_list(frame, app, area);
        return;
    }
    let [top, rest] = Layout::vertical([Constraint::Length(3), Constraint::Fill(1)]).areas(area);
    frame.render_widget(Paragraph::new(Line::from(input_spans(input, typing, false))).block(panel(label, typing)), top);
    draw_list(frame, app, rest);
}

fn draw_list(frame: &mut Frame, app: &mut App, area: Rect) {
    let rows = app.rows();
    let count = rows.len();
    let title = if let Some(open) = &app.open {
        let kind = match open {
            Open::Folder(_) => tr("Carpeta", "Folder"),
            Open::Collection(_) => tr("Colección", "Collection"),
        };
        let order = match open {
            Open::Collection(d) if !d.orders.is_empty() => {
                let name = d.orders.iter().find(|o| Some(o.id) == app.order).map_or(tr("Por fecha", "By date"), |o| &o.name);
                format!("· {name} (o) ")
            }
            _ => String::new(),
        };
        format!(" {kind} · {count} {order}")
    } else if app.results.is_some() {
        format!(" {} · {count} ", tr("Búsqueda", "Search"))
    } else {
        format!(" {} · {} ", tr("Mis juegos", "My games"), app.sort.label())
    };
    let block = panel(title, app.focus == Focus::List && app.prompt.is_none());
    if rows.is_empty() {
        let filtered = !app.filter().text().is_empty();
        let text = match &app.results {
            Some(_) if app.searching => tr("Buscando…", "Searching…"),
            None if !app.loaded => tr("Cargando…", "Loading…"),
            _ if filtered && app.open.is_none() => tr("Ningún juego coincide.\nEnter lo busca en todos los juegos.", "No games match.\nEnter searches all games for it."),
            Some(_) if filtered => tr("Ningún juego coincide.", "No games match."),
            Some(_) if matches!(app.open, Some(Open::Folder(_))) => {
                tr("Carpeta vacía.\nElige uno de tus juegos y pulsa f para meterlo.", "Empty folder.\nPick one of your games and press f to put it in.")
            }
            Some(_) if app.open.is_some() => tr("Colección vacía.\nPulsa E para añadir juegos.", "Empty collection.\nPress E to add games."),
            Some(_) => tr("Sin resultados.\nPulsa a para añadirlo a mano.", "No results.\nPress a to add it by hand."),
            None if app.library.is_empty() => {
                tr("Aún no has marcado ningún juego.\nPulsa b para buscar uno.", "You have not marked any games yet.\nPress b to search for one.")
            }
            None => tr("Ningún juego con este estado.", "No games with this status."),
        };
        frame.render_widget(Paragraph::new(text).wrap(Wrap { trim: true }).dark_gray().block(block), area);
        return;
    }
    // A collection numbers its games, and a filter must not renumber them.
    let position = |id: i64| match &app.open {
        Some(Open::Collection(d)) => {
            let place = d.place_of(id);
            // Secondary games hang from the list, and the next one to play points at itself.
            let mark = match (d.upcoming.first() == Some(&place), d.secondary.contains(&place)) {
                (true, _) => "▶ ",
                (false, true) => "  ↳ ",
                (false, false) => "",
            };
            app.results.iter().flatten().position(|r| r.game.id == id).map_or(String::new(), |i| format!("{}. {mark}", i + 1))
        }
        _ => String::new(),
    };
    let table = Table::new(
        rows.iter().map(|r| {
            let status = r.status.map_or(Span::raw(""), |s| Span::styled(format!("{} {}", s.icon(), s.label()), status_color(s)));
            let extra = if r.playthroughs > 1 { format!("×{}", r.playthroughs) } else { String::new() };
            let year = r.game.release_date.as_deref().and_then(|d| d.get(..4)).unwrap_or("");
            // How many ways there are to play it here.
            let versions = match &app.open {
                Some(Open::Collection(d)) => d.versions.get(&d.place_of(r.game.id)).map_or(String::new(), |v| format!(" ⇄{}", v.others.len() + 1)),
                _ => String::new(),
            };
            let (mut dim, mut skipped) = (false, "");
            if let Some(Open::Collection(d)) = &app.open {
                let place = d.place_of(r.game.id);
                dim = d.secondary.contains(&place) && d.upcoming.first() != Some(&place);
                if d.skipped.contains(&place) {
                    (dim, skipped) = (true, tr(" (saltado)", " (skipped)"));
                }
            }
            let name = Cell::new(position(r.game.id) + &r.game.name + &versions + skipped);
            TableRow::new([if dim { name.dark_gray() } else { name }, Cell::new(extra.dark_gray()), Cell::new(year.to_owned().dark_gray()), Cell::new(status)])
        }),
        [Constraint::Fill(1), Constraint::Length(3), Constraint::Length(4), Constraint::Length(12)],
    )
    // One colour for the whole row: each cell keeping its own would be hard to read reversed.
    .row_highlight_style(Style::new().fg(ACCENT).add_modifier(Modifier::REVERSED | Modifier::BOLD))
    .block(block);
    frame.render_stateful_widget(table, area, &mut app.list);

    if count > area.height.saturating_sub(2) as usize {
        let mut state = ScrollbarState::new(count).position(app.list.selected().unwrap_or(0));
        let bar = Scrollbar::new(ScrollbarOrientation::VerticalRight).begin_symbol(None).end_symbol(None).track_symbol(None);
        frame.render_stateful_widget(bar, area.inner(Margin::new(0, 1)), &mut state);
    }
}

fn draw_detail(frame: &mut Frame, app: &mut App, area: Rect) {
    let block = panel(tr(" Ficha ", " Details "), app.focus == Focus::Runs);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let Some(row) = app.selected().cloned() else { return };
    let detail = app.current().cloned();
    let game = &row.game;

    // Short terminals get a smaller cover, to leave room for the playthroughs.
    let rows = inner.height.saturating_sub(9).clamp(6, COVER_ROWS);
    let [top, _, statuses, _, runs_area] = Layout::vertical([
        Constraint::Length(rows),
        Constraint::Length(1),
        Constraint::Length(2),
        Constraint::Length(1),
        Constraint::Fill(1),
    ])
    .areas(inner);
    // Without a cover, the text takes its place.
    let (width, gap) = if game.cover.is_some() { (rows * 3 / 2, 2) } else { (0, 0) };
    let [cover, _, info] = Layout::horizontal([Constraint::Length(width), Constraint::Length(gap), Constraint::Fill(1)]).areas(top);

    let image = game.cover.as_ref().and_then(|id| app.covers.get_mut(id)).and_then(Option::as_mut);
    if let Some(image) = image {
        frame.render_stateful_widget(StatefulImage::default().resize(Resize::Scale(None)), cover, image);
    }

    let status = detail.as_ref().map_or(row.status, |d| d.status);
    let mut lines = vec![
        Line::from(game.name.clone()).bold(),
        Line::default(),
    ];
    let facts = [game.release_date.clone().unwrap_or_default(), game.genres.join(", "), game.platforms.join(", ")];
    lines.extend(facts.into_iter().filter(|f| !f.is_empty()).map(|f| Line::from(f).dark_gray()));
    let collections: Vec<&str> = detail.iter().flat_map(|d| &d.collections).map(|c| c.name.as_str()).collect();
    if !collections.is_empty() {
        let list = collections.join(", ");
        lines.push(Line::from(trf!("Colecciones: {list}", "Collections: {list}")).fg(ACCENT));
    }
    lines.push(Line::default());
    lines.extend(game.summary.iter().flat_map(|s| s.lines()).map(|l| Line::from(l.to_owned())));
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: true }), info);

    let mut spans = vec![];
    for (i, s) in Status::ALL.into_iter().enumerate() {
        let style = if status == Some(s) { Style::new().fg(status_color(s)).bold().reversed() } else { Style::new().dark_gray() };
        // Unbreakable inside, so that wrapping never splits a status in two.
        spans.extend([Span::styled(format!("{}\u{a0}{}\u{a0}{}", i + 1, s.icon(), s.label()), style), "  ".into()]);
    }
    frame.render_widget(Paragraph::new(Line::from(spans)).wrap(Wrap { trim: true }), statuses);

    let Some(detail) = detail else {
        frame.render_widget(tr("Cargando partidas…", "Loading playthroughs…").dark_gray(), runs_area);
        return;
    };
    let [title, list] = Layout::vertical([Constraint::Length(1), Constraint::Fill(1)]).areas(runs_area);
    frame.render_widget(tr("Partidas", "Playthroughs").bold(), title);
    if detail.playthroughs.is_empty() {
        frame.render_widget(tr("Pulsa n para apuntar una.", "Press n to log one.").dark_gray(), list);
        return;
    }
    let items = detail.playthroughs.iter().enumerate().rev().map(|(i, run)| run_item(i, run));
    let list_widget = List::new(items).highlight_symbol("▌ ").highlight_style(Style::new().fg(ACCENT));
    frame.render_stateful_widget(list_widget, list, &mut app.runs);
}

fn run_item(index: usize, run: &Playthrough) -> ListItem<'static> {
    let name = if index == 0 { tr("Primera partida", "First playthrough").to_owned() } else { trf!("Rejugada {index}", "Replay {index}") };
    let dates = match (&run.started_at, &run.finished_at) {
        (Some(a), Some(b)) => format!("{a} → {b}"),
        (Some(a), None) => trf!("en curso desde {a}", "in progress since {a}"),
        (None, Some(b)) => trf!("terminada {b}", "finished {b}"),
        (None, None) => tr("sin fechas", "no dates").into(),
    };
    let mut lines = vec![Line::from(vec![name.bold(), "  ".into(), dates.dark_gray()])];
    if !run.tags.is_empty() {
        let mut spans = vec![];
        for tag in &run.tags {
            let color = if tag.game_id.is_some() { Color::Yellow } else { ACCENT };
            spans.extend([Span::styled(format!("[{}]", tag.name), color), " ".into()]);
        }
        lines.push(Line::from(spans));
    }
    lines.extend(run.notes.lines().map(|l| Line::from(l.to_owned())));
    lines.push(Line::default());
    ListItem::new(lines)
}

fn draw_bottom(frame: &mut Frame, app: &App, area: Rect) {
    if let Some((text, is_error)) = &app.notice {
        let color = if *is_error { Color::Red } else { Color::Green };
        frame.render_widget(Line::from(text.clone()).fg(color), area);
        return;
    }
    let help = ("?", tr("ayuda", "help"));
    let line = match (app.prompt, app.focus) {
        (Some(Prompt::Search), _) => keys(&[("Enter", tr("buscar", "search")), ("Esc", tr("cancelar", "cancel"))]),
        (Some(Prompt::Filter), _) => {
            keys(&[("Enter", tr("aceptar", "accept")), ("↑↓", tr("moverse", "move")), ("Esc", tr("quitar el filtro", "clear the filter"))])
        }
        (None, Focus::Runs) => keys(&[
            ("Enter", tr("editar", "edit")),
            ("n", tr("nueva", "new")),
            ("x", tr("borrar", "delete")),
            ("Esc", tr("volver", "back")),
            help,
        ]),
        (None, Focus::List) if matches!(app.open, Some(Open::Collection(_))) => {
            let edit = match &app.open {
                Some(Open::Collection(d)) if d.collection.can_edit => tr("editar", "edit"),
                _ => tr("proponer", "propose"),
            };
            keys(&[help, ("p", tr("jugar", "play")), ("S", tr("saltar", "skip")), ("o", tr("orden", "order")), ("O", tr("órdenes", "orders")), ("v", tr("versión", "version")), ("m", tr("seguir", "follow")), ("E", edit), ("P", tr("propuestas", "proposals")), ("1-6", tr("estado", "status")), ("Esc", tr("volver", "back"))])
        }
        (None, Focus::List) => keys(&[
            help,
            ("/", tr("filtrar", "filter")),
            ("b", tr("buscar", "search")),
            ("c", tr("colecciones", "collections")),
            ("F", tr("carpetas", "folders")),
            ("f", tr("a carpeta", "to folder")),
            ("1-6", tr("estado", "status")),
            ("x", tr("quitar", "remove")),
            ("n", tr("partida", "playthrough")),
            ("Enter", tr("partidas", "playthroughs")),
            ("o", tr("orden", "sort")),
            ("a", tr("añadir", "add")),
            ("q", tr("salir", "quit")),
        ]),
    };
    frame.render_widget(line, area);
}

/// A text field with its cursor drawn as a reversed cell.
fn input_spans(input: &Input, focused: bool, secret: bool) -> Vec<Span<'static>> {
    let mask = |s: String| if secret { "•".repeat(s.chars().count()) } else { s };
    if !focused {
        return vec![mask(input.text()).into()];
    }
    let (before, at, after) = input.split();
    let under = at.map_or(" ".into(), |c| mask(c.to_string()));
    vec![mask(before).into(), under.reversed(), mask(after).into()]
}

fn field_line(label: &str, input: &Input, focused: bool, secret: bool) -> Line<'static> {
    let label = Span::styled(format!("{label:<15}"), if focused { Style::new().fg(ACCENT).bold() } else { Style::new().dark_gray() });
    let mut spans = vec![label];
    spans.extend(input_spans(input, focused, secret));
    Line::from(spans)
}

fn draw_login(frame: &mut Frame, login: &Login, notice: Option<&(String, bool)>) {
    let area = popup(frame, 58, 12);
    let title = if login.register { tr(" Crear cuenta ", " Create account ") } else { tr(" Entrar en MyGameList ", " Sign in to MyGameList ") };
    let [server, username, password] = &login.fields;
    let status = match (login.busy, notice) {
        (true, _) => tr("Conectando…", "Connecting…").dark_gray().into(),
        (false, Some((text, _))) => Line::from(text.clone()).red(),
        (false, None) => Line::default(),
    };
    let toggle = if login.register { tr("ya tengo cuenta", "sign in") } else { tr("crear cuenta", "create account") };
    let lines = vec![
        Line::default(),
        field_line(tr("Servidor", "Server"), server, login.focus == 0, false),
        field_line(tr("Usuario", "Username"), username, login.focus == 1, false),
        field_line(tr("Contraseña", "Password"), password, login.focus == 2, true),
        Line::default(),
        status,
        Line::default(),
        keys(&[("Enter", tr("seguir", "next")), ("Ctrl+R", toggle), ("Esc", tr("salir", "quit"))]),
        keys(&[("F2", match Lang::current() {
            Lang::Es => "English",
            Lang::En => "Español",
        })]),
    ];
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }).block(panel(title, true)), area);
}

fn draw_form(frame: &mut Frame, form: &Form, notice: Option<&(String, bool)>) {
    let area = popup(frame, 76, 26);
    let title = format!(" {} · {} ", if form.id.is_some() { tr("Editar partida", "Edit playthrough") } else { tr("Nueva partida", "New playthrough") }, form.game_name);
    let block = panel(title, true);
    let inner = block.inner(area);
    frame.render_widget(block, area);

    let focused = |f: Field| form.focus == f;
    let tags = |challenges: bool| {
        let mut spans = vec![];
        for (i, tag) in form.tags.iter().enumerate().filter(|(_, t)| t.game_id.is_some() == challenges) {
            let mark = if form.selected.contains(&tag.id) { "✓" } else { " " };
            let mut style = if form.selected.contains(&tag.id) { Style::new().fg(ACCENT).bold() } else { Style::new() };
            if focused(Field::Tag(i)) {
                style = style.add_modifier(Modifier::REVERSED);
            }
            spans.extend([Span::styled(format!("[{mark}] {}", tag.name), style), "  ".into()]);
        }
        Line::from(spans)
    };
    let mut lines = vec![
        field_line(tr("Empezada", "Started"), &form.started, focused(Field::Started), false),
        field_line(tr("Terminada", "Finished"), &form.finished, focused(Field::Finished), false),
        tr("               AAAA-MM-DD, o vacía", "               YYYY-MM-DD, or empty").dark_gray().into(),
        Line::default(),
        Line::from(tr("Retos de este juego", "Challenges of this game")).bold(),
        tags(true),
        field_line(tr("Nuevo reto", "New challenge"), &form.new_challenge, focused(Field::NewChallenge), false),
        Line::default(),
        Line::from(tr("Etiquetas", "Tags")).bold(),
        tags(false),
        field_line(tr("Nueva", "New tag"), &form.new_tag, focused(Field::NewTag), false),
        Line::default(),
        Line::from(tr("Notas", "Notes")).style(if focused(Field::Notes) { Style::new().fg(ACCENT).bold() } else { Style::new().bold() }),
    ];
    lines.extend(multiline(&form.notes, focused(Field::Notes)));

    let [body, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(1)]).areas(inner);
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }), body);
    let foot_line = match notice {
        Some((text, true)) => Line::from(text.clone()).red(),
        _ => keys(&[
            ("Tab", tr("campo", "field")),
            (tr("Espacio", "Space"), tr("marcar", "toggle")),
            ("Enter", tr("añadir", "add")),
            ("Ctrl+S", tr("guardar", "save")),
            ("Esc", tr("cancelar", "cancel")),
        ]),
    };
    frame.render_widget(foot_line, foot);
}

/// A text field that spans several lines.
fn multiline(input: &Input, focused: bool) -> Vec<Line<'static>> {
    if !focused {
        return Text::from(input.text()).lines;
    }
    let (before, at, after) = input.split();
    // The cursor may sit on a line break, which has no cell of its own.
    let (under, after) = match at {
        Some('\n') => (" ".to_owned(), format!("\n{after}")),
        Some(c) => (c.to_string(), after),
        None => (" ".to_owned(), after),
    };
    let mut lines: Vec<Line> = before.split('\n').map(|l| Line::from(l.to_owned())).collect();
    let mut after = after.split('\n').map(str::to_owned);
    if let Some(line) = lines.last_mut() {
        line.push_span(under.reversed());
        line.push_span(after.next().unwrap_or_default());
    }
    lines.extend(after.map(Line::from));
    lines
}

fn draw_game_form(frame: &mut Frame, form: &GameForm, notice: Option<&(String, bool)>) {
    let area = popup(frame, 76, 18);
    let block = panel(if form.id.is_some() { tr(" Editar juego ", " Edit game ") } else { tr(" Añadir un juego ", " Add a game ") }, true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let [body, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(1)]).areas(inner);

    let [short @ .., summary] = &form.fields;
    let last = short.len();
    let mut lines: Vec<Line> =
        short.iter().enumerate().map(|(i, input)| field_line(GameForm::label(i), input, form.focus == i, false)).collect();
    lines.push(tr("Fecha AAAA-MM-DD. Plataformas y géneros, separados por comas.", "Date YYYY-MM-DD. Platforms and genres separated by commas.").dark_gray().into());
    lines.push(Line::default());
    let style = if form.focus == last { Style::new().fg(ACCENT).bold() } else { Style::new().bold() };
    lines.push(Line::from(GameForm::label(last)).style(style));
    lines.extend(multiline(summary, form.focus == last));
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }), body);

    let foot_line = match notice {
        Some((text, true)) => Line::from(text.clone()).red(),
        _ => {
            let mut line = keys(&[("Tab", tr("campo", "field")), ("Ctrl+S", tr("guardar", "save")), ("Esc", tr("cancelar", "cancel"))]);
            line.push_span(tr("La portada se pone en la web", "Set the cover on the web").dark_gray());
            line
        }
    };
    frame.render_widget(foot_line, foot);
}

fn draw_confirm(frame: &mut Frame, app: &App, confirm: Confirm) {
    let text = match confirm {
        Confirm::RemoveGame(_) => {
            let name = app.selected().map_or("", |r| &r.game.name);
            trf!("¿Quitar «{name}» de tu lista? También se borrarán sus partidas.", "Remove “{name}” from your list? Its playthroughs will be deleted too.")
        }
        Confirm::DeleteRun(_) => tr("¿Borrar esta partida con sus notas?", "Delete this playthrough and its notes?").into(),
        Confirm::DeleteFolder(id) => {
            let name = app.menu.iter().flat_map(|m| &m.folders).find(|f| f.id == id).map_or("", |f| &f.name);
            trf!("¿Borrar la carpeta «{name}»? Los juegos y sus estados no se borran.", "Delete the folder “{name}”? Its games and their statuses stay.")
        }
        Confirm::DeleteCollection(_) => tr("¿Borrar la colección para todos, con sus propuestas?", "Delete the collection for everyone, with its proposals?").into(),
        Confirm::RemoveFromFolder(..) => {
            let name = app.selected().map_or("", |r| &r.game.name);
            trf!("¿Quitar «{name}» de la carpeta?", "Remove “{name}” from the folder?")
        }
        Confirm::Discard => tr("¿Descartar los cambios? No se han guardado.", "Discard your changes? They have not been saved.").into(),
        Confirm::SignOut => tr("¿Cerrar la sesión?", "Sign out?").into(),
    };
    let area = popup(frame, 54, 7);
    let lines = vec![Line::from(text), Line::default(), keys(&[(tr("s", "y"), tr("sí", "yes")), ("Esc", "no")])];
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: true }).block(panel(tr(" Confirmar ", " Confirm "), true)), area);
}

fn draw_menu(frame: &mut Frame, menu: &FolderMenu) {
    let title = match &menu.game {
        Some((_, name)) => trf!(" Carpetas de {name} ", " Folders of {name} "),
        None => tr(" Mis carpetas ", " My folders ").into(),
    };
    let height = (menu.folders.len() as u16).clamp(3, 16) + 5;
    let area = popup(frame, 80, height);
    let block = panel(title, true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let [body, _, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(1), Constraint::Length(2)]).areas(inner);

    if let Some((id, name)) = &menu.naming {
        let label = if id.is_some() { tr("Nombre", "Name") } else { tr("Nueva carpeta", "New folder") };
        frame.render_widget(field_line(label, name, true, false), body);
        frame.render_widget(keys(&[("Enter", tr("guardar", "save")), ("Esc", tr("cancelar", "cancel"))]), foot);
        return;
    }
    if menu.folders.is_empty() {
        let text = if menu.loaded {
            tr("Aún no hay carpetas. Pulsa n para crear una.", "There are no folders yet. Press n to make one.")
        } else {
            tr("Cargando…", "Loading…")
        };
        frame.render_widget(Paragraph::new(text).dark_gray().wrap(Wrap { trim: true }), body);
    } else {
        let items = menu.folders.iter().map(|f| {
            let mut spans = vec![];
            if menu.game.is_some() {
                spans.push(if menu.inside.contains(&f.id) { "[✓] ".fg(ACCENT).bold() } else { "[ ] ".into() });
            }
            spans.push(f.name.clone().into());
            ListItem::new(Line::from(spans))
        });
        let list = List::new(items).highlight_symbol("▌ ").highlight_style(Style::new().add_modifier(Modifier::BOLD | Modifier::REVERSED));
        frame.render_stateful_widget(list, body, &mut ListState::default().with_selected(Some(menu.at)));
    }
    let line = if menu.game.is_some() {
        keys(&[("Enter", tr("meter o sacar", "put in or take out")), ("n", tr("nueva", "new")), ("Esc", tr("cerrar", "close"))])
    } else {
        keys(&[
            ("Enter", tr("abrir", "open")),
            ("n", tr("nueva", "new")),
            ("r", tr("renombrar", "rename")),
            ("x", tr("borrar", "delete")),
            ("Esc", tr("cerrar", "close")),
        ])
    };
    frame.render_widget(Paragraph::new(line).wrap(Wrap { trim: true }), foot);
}

fn draw_help(frame: &mut Frame) {
    let mut lines: Vec<Line> = vec![];
    let mut key = |k: &str, what: &str| lines.push(Line::from(vec![format!("{k:<12}").fg(ACCENT), what.to_owned().into()]));
    key("↑ ↓  j k", tr("moverse por la lista", "move through the list"));
    key("← →  Tab", tr("cambiar de estado", "switch between statuses"));
    key("/", tr("filtrar la lista o los resultados", "filter the list or the results"));
    key("b  s", tr("buscar un juego", "search for a game"));
    key("c", tr("colecciones", "collections"));
    key("m  E  P", tr("en una colección: seguir, editar, propuestas", "in a collection: follow, edit, proposals"));
    key("o  v", tr("en una colección: orden, versión", "in a collection: order, version"));
    key("p  i  S", tr("jugarla, con secundarios, saltar", "play it, with secondary, skip"));
    key("O  V", tr("editar órdenes o versiones", "edit orders or versions"));
    key("F", tr("mis carpetas", "my folders"));
    key("f", tr("meter el juego en carpetas", "put the game in folders"));
    key("o", tr("cambiar el orden de la lista", "change the order of the list"));
    key("a", tr("añadir un juego que no está en IGDB", "add a game that IGDB does not have"));
    key("e", tr("editar un juego añadido por ti", "edit a game you added"));
    key("1-6", tr("cambiar el estado del juego", "change the status of the game"));
    key("n", tr("apuntar una partida o rejugada", "log a playthrough or replay"));
    key("Enter", tr("ver y editar las partidas", "see and edit the playthroughs"));
    key("x", tr("quitar el juego o borrar la partida", "remove the game or delete the playthrough"));
    key("R", tr("actualizar", "refresh"));
    key("F2", tr("cambiar a inglés", "switch to Spanish"));
    key("L", tr("cerrar sesión", "sign out"));
    key("q", tr("salir", "quit"));
    let area = popup(frame, 60, lines.len() as u16 + 2);
    frame.render_widget(Paragraph::new(lines).block(panel(tr(" Teclas ", " Keys "), true)), area);
}

fn draw_collections(frame: &mut Frame, menu: &CollectionMenu) {
    let height = (menu.items.len() as u16).clamp(3, 14) + 7;
    let area = popup(frame, 80, height);
    let block = panel(tr(" Colecciones ", " Collections "), true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let [body, about, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(2), Constraint::Length(2)]).areas(inner);
    if menu.items.is_empty() {
        let text = if menu.loaded {
            tr("Aún no hay colecciones. Pulsa n para crear una.", "There are no collections yet. Press n to make one.")
        } else {
            tr("Cargando…", "Loading…")
        };
        frame.render_widget(Paragraph::new(text).dark_gray().wrap(Wrap { trim: true }), body);
    } else {
        let items = menu.items.iter().map(|c| {
            let (done, games, owner) = (c.done, c.games, &c.owner);
            let mark = if c.following { "★ " } else { "  " };
            let mark = if c.playing { "▶ " } else { mark };
            let mut spans = vec![mark.fg(Color::Yellow), c.name.clone().into(), format!("  {done}/{games}").dark_gray()];
            if c.extras > 0 {
                let (done, extras) = (c.extras_done, c.extras);
                spans.push(format!(" ◇ {done}/{extras}").dark_gray());
            }
            if !c.mine {
                spans.push(trf!("  de {owner}", "  by {owner}").dark_gray());
            }
            if c.pending > 0 {
                let n = c.pending;
                spans.push(trf!("  {n} por revisar", "  {n} to review").fg(Color::Green));
            }
            if let Some(next) = &c.next {
                let name = &next.name;
                spans.push(trf!("  siguiente: {name}", "  next: {name}").fg(ACCENT));
            }
            ListItem::new(Line::from(spans))
        });
        let list = List::new(items).highlight_symbol("▌ ").highlight_style(Style::new().add_modifier(Modifier::BOLD | Modifier::REVERSED));
        frame.render_stateful_widget(list, body, &mut ListState::default().with_selected(Some(menu.at)));
        let description = menu.items.get(menu.at).map_or("", |c| &c.description);
        frame.render_widget(Paragraph::new(description).wrap(Wrap { trim: true }).dark_gray(), about);
    }
    let line = keys(&[
        ("Enter", tr("abrir", "open")),
        ("n", tr("nueva", "new")),
        ("m", tr("seguir", "follow")),
        ("x", tr("borrar", "delete")),
        ("Esc", tr("cerrar", "close")),
    ]);
    frame.render_widget(Paragraph::new(line).wrap(Wrap { trim: true }), foot);
}

fn draw_versions(frame: &mut Frame, detail: &CollectionDetail, place: i64, at: usize) {
    let all = detail.all_versions(place);
    let area = popup(frame, 72, (all.len() as u16).clamp(2, 12) + 5);
    let chosen = detail.versions.get(&place).is_some_and(|v| v.chosen);
    let title = if chosen { tr(" Versiones · elegida por ti ", " Versions · picked by you ") } else { tr(" Versiones · según tu lista ", " Versions · by your list ") };
    let block = panel(title, true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let [body, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(2)]).areas(inner);
    let shown = detail.versions.get(&place).map(|v| v.shown);
    let items = all.iter().map(|r| {
        let mark = if Some(r.game.id) == shown { "● " } else { "  " };
        let year = r.game.release_date.as_deref().and_then(|d| d.get(..4)).unwrap_or("");
        let status = r.status.map_or(String::new(), |s| format!("  {} {}", s.icon(), s.label()));
        ListItem::new(Line::from(vec![mark.fg(ACCENT), r.game.name.clone().into(), format!("  {year}{status}").dark_gray()]))
    });
    let list = List::new(items).highlight_symbol("▌ ").highlight_style(Style::new().add_modifier(Modifier::BOLD));
    frame.render_stateful_widget(list, body, &mut ListState::default().with_selected(Some(at)));
    let line = keys(&[("Enter", tr("elegir", "pick")), ("a", tr("según mi lista", "by my list")), ("Esc", tr("cerrar", "close"))]);
    frame.render_widget(Paragraph::new(line).wrap(Wrap { trim: true }), foot);
}

/// What a proposal would do, one line per change.
fn proposal_lines(p: &Proposal, orders: &[Order]) -> Vec<String> {
    let names = |ids: &[i64]| ids.iter().map(|id| p.games.iter().find(|g| g.id == *id).map_or("?", |g| &g.name)).collect::<Vec<_>>().join(", ");
    let c = &p.changes;
    let mut lines = vec![];
    if let Some(name) = &c.name {
        lines.push(trf!("Cambiar el nombre a «{name}»", "Rename to “{name}”"));
    }
    if let Some(text) = &c.description {
        lines.push(trf!("Descripción: {text}", "Description: {text}"));
    }
    for (ids, es, en) in [(&c.add, "Añadir", "Add"), (&c.remove, "Quitar", "Remove"), (&c.secondary, "Pasar a secundarios", "Make secondary"), (&c.main, "Pasar a principales", "Make main")] {
        if !ids.is_empty() {
            lines.push(format!("{}: {}", tr(es, en), names(ids)));
        }
    }
    for o in &c.orders {
        let Some(id) = o.id else {
            let (name, games) = (o.name.as_deref().unwrap_or(""), names(&o.games));
            lines.push(trf!("Nuevo orden «{name}»: {games}", "New order “{name}”: {games}"));
            continue;
        };
        let old = orders.iter().find(|x| x.id == id).map_or(tr("orden borrado", "deleted order"), |x| &x.name);
        if o.delete {
            lines.push(trf!("Borrar el orden «{old}»", "Delete the order “{old}”"));
        }
        if let Some(name) = &o.name {
            lines.push(trf!("Renombrar el orden «{old}» a «{name}»", "Rename the order “{old}” to “{name}”"));
        }
        if !o.games.is_empty() {
            let games = names(&o.games);
            lines.push(trf!("Cambiar el orden «{old}»: {games}", "Change the order “{old}”: {games}"));
        }
    }
    for v in &c.versions {
        let game = names(&[v.game]);
        lines.push(if v.alternatives.is_empty() {
            trf!("Quitar las versiones de {game}", "Remove the versions of {game}")
        } else {
            let versions = names(&v.alternatives);
            trf!("Versiones de {game}: {versions}", "Versions of {game}: {versions}")
        });
    }
    lines
}

fn draw_proposals(frame: &mut Frame, detail: &CollectionDetail, at: usize, notice: Option<&(String, bool)>) {
    let area = popup(frame, 76, 22);
    let block = panel(tr(" Propuestas ", " Proposals "), true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let [body, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(2)]).areas(inner);
    let items = detail.proposals.iter().map(|p| {
        let status = match p.status.as_str() {
            "accepted" => tr("aceptada", "accepted").fg(Color::Green),
            "rejected" => tr("rechazada", "rejected").fg(Color::Red),
            _ => tr("pendiente", "pending").fg(Color::Yellow),
        };
        let mut lines = vec![Line::from(vec![p.author.clone().bold(), "  ".into(), status])];
        // Lines are cut by hand: a list does not wrap them.
        let width = usize::from(body.width.saturating_sub(4)).max(8);
        let note = (!p.note.is_empty()).then(|| format!("“{}”", p.note));
        for text in proposal_lines(p, &detail.orders).into_iter().chain(note) {
            let chars: Vec<char> = text.chars().collect();
            lines.extend(chars.chunks(width).map(|c| Line::from(format!("  {}", c.iter().collect::<String>()))));
        }
        lines.push(Line::default());
        ListItem::new(lines)
    });
    if detail.proposals.is_empty() {
        frame.render_widget(tr("No hay propuestas.", "There are no proposals.").dark_gray(), body);
    } else {
        let list = List::new(items).highlight_symbol("▌ ").highlight_style(Style::new().fg(ACCENT));
        frame.render_stateful_widget(list, body, &mut ListState::default().with_selected(Some(at)));
    }
    let line = match notice {
        Some((text, true)) => Line::from(text.clone()).red(),
        _ => {
            let mine = detail.proposals.get(at).is_some_and(|p| p.mine);
            let mut list = vec![];
            if detail.collection.can_edit {
                list.extend([("a", tr("aceptar", "accept")), ("r", tr("rechazar", "reject"))]);
            }
            if mine {
                list.push(("x", tr("retirar u ocultar", "withdraw or dismiss")));
            }
            list.push(("Esc", tr("cerrar", "close")));
            keys(&list)
        }
    };
    frame.render_widget(Paragraph::new(line).wrap(Wrap { trim: true }), foot);
}

fn draw_editor_versions(frame: &mut Frame, editor: &Editor, place: i64, notice: Option<&(String, bool)>) {
    let area = popup(frame, 76, 24);
    let name = editor.games.iter().find(|g| g.id == place).map_or("", |g| &g.name);
    let block = panel(trf!(" Versiones de {name} ", " Versions of {name} "), true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let [list, _, search, found, foot] =
        Layout::vertical([Constraint::Fill(2), Constraint::Length(1), Constraint::Length(1), Constraint::Fill(3), Constraint::Length(2)]).areas(inner);
    let highlight = Style::new().add_modifier(Modifier::BOLD | Modifier::REVERSED);
    let selected = |on: bool, at: usize| ListState::default().with_selected(on.then_some(at));
    let year = |g: &crate::api::Game| g.release_date.as_deref().and_then(|d| d.get(..4)).unwrap_or("").to_owned();
    let versions = editor.versions_of(place);
    if versions.is_empty() {
        let text = tr("Sin otras versiones. Añade remakes o remasters desde abajo.", "No other versions. Add remakes or remasters below.");
        frame.render_widget(Paragraph::new(text).dark_gray().wrap(Wrap { trim: true }), list);
    } else {
        let items = versions.iter().map(|g| ListItem::new(format!("{} {}", g.name, year(g))));
        frame.render_stateful_widget(List::new(items).highlight_style(highlight), list, &mut selected(editor.focus == EditorFocus::Games, editor.version_at));
    }
    frame.render_widget(field_line(tr("Buscar", "Search"), &editor.search, editor.focus == EditorFocus::Search, false), search);
    if editor.searching {
        frame.render_widget(tr("  Buscando…", "  Searching…").dark_gray(), found);
    } else {
        let items = editor.found.iter().map(|g| {
            let mark = if versions.iter().any(|x| x.id == g.id) { "[✓]" } else { "[ ]" };
            ListItem::new(format!("  {mark} {} {}", g.name, year(g)))
        });
        frame.render_stateful_widget(List::new(items).highlight_style(highlight), found, &mut selected(editor.focus == EditorFocus::Found, editor.found_at));
    }
    let line = match notice {
        Some((text, true)) => Line::from(text.clone()).red(),
        _ => keys(&[("Tab", tr("campo", "field")), ("Enter", tr("buscar o marcar", "search or mark")), ("x", tr("quitar", "remove")), ("Esc", tr("volver", "back"))]),
    };
    frame.render_widget(Paragraph::new(line).wrap(Wrap { trim: true }), foot);
}

fn draw_editor(frame: &mut Frame, editor: &Editor, notice: Option<&(String, bool)>) {
    if let Some(place) = editor.place {
        return draw_editor_versions(frame, editor, place, notice);
    }
    let area = popup(frame, 76, 28);
    let title = if editor.orders_only {
        tr(" Órdenes de juego ", " Play orders ")
    } else if editor.proposing() {
        tr(" Proponer cambios ", " Propose changes ")
    } else if editor.before.is_some() {
        tr(" Editar colección ", " Edit collection ")
    } else {
        tr(" Nueva colección ", " New collection ")
    };
    let block = panel(title, true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let focused = |f: EditorFocus| editor.focus == f;
    let heading = |text: &'static str, on: bool| Line::from(text).style(if on { Style::new().fg(ACCENT).bold() } else { Style::new().bold() });

    let note = if editor.proposing() { 1 } else { 0 };
    let all = editor.tab == 0;
    let form = !editor.orders_only;
    let [top, tabs, games_title, games, search, found, note_area, foot] = Layout::vertical([
        Constraint::Length(if form { 3 } else { 0 }),
        Constraint::Length(u16::from(!form)),
        Constraint::Length(1),
        Constraint::Fill(3),
        Constraint::Length(u16::from(form)),
        Constraint::Fill(if form { 2 } else { 0 }),
        Constraint::Length(note),
        Constraint::Length(2),
    ])
    .areas(inner);
    let fields = vec![
        field_line(tr("Nombre", "Name"), &editor.name, focused(EditorFocus::Name), false),
        field_line(tr("Descripción", "Description"), &editor.description, focused(EditorFocus::Description), false),
    ];
    frame.render_widget(Paragraph::new(fields), top);
    let names = std::iter::once(tr("Por fecha", "By date").to_owned()).chain(editor.orders.iter().map(|o| match o.name.text() {
        name if name.is_empty() => tr("(sin nombre)", "(unnamed)").to_owned(),
        name => name,
    }));
    let mut spans = vec![];
    for (i, name) in names.enumerate() {
        let style = match (i == editor.tab, focused(EditorFocus::Tabs)) {
            (true, true) => Style::new().fg(ACCENT).bold().reversed(),
            (true, false) => Style::new().bold().reversed(),
            _ => Style::new().dark_gray(),
        };
        spans.extend([Span::styled(format!(" {name} "), style), " ".into()]);
    }
    frame.render_widget(Line::from(spans), tabs);
    match editor.tab.checked_sub(1) {
        None => frame.render_widget(heading(if form { tr("Juegos, por fecha (◇ secundario)", "Games, by date (◇ secondary)") } else { tr("Todos los juegos; n crea un orden", "Every game; n makes an order") }, focused(EditorFocus::Games)), games_title),
        Some(i) => frame.render_widget(field_line(tr("Nombre del orden", "Order name"), &editor.orders[i].name, focused(EditorFocus::OrderName), false), games_title),
    }
    let selected = |on: bool, at: usize| ListState::default().with_selected(on.then_some(at));
    let highlight = Style::new().add_modifier(Modifier::BOLD | Modifier::REVERSED);
    let items = editor.listed().into_iter().map(|(g, number)| {
        let mark = if editor.secondary.contains(&g.id) { "◇ " } else { "" };
        let versions = match editor.versions_of(g.id).len() {
            0 => String::new(),
            n => format!(" ⇄{}", n + 1),
        };
        match number {
            Some(n) => ListItem::new(format!("{n:>3}. {mark}{}{versions}", g.name)),
            None => ListItem::new(format!("  +  {mark}{}", g.name)).dark_gray(),
        }
    });
    frame.render_stateful_widget(List::new(items).highlight_style(highlight), games, &mut selected(focused(EditorFocus::Games), editor.at));
    if form {
        frame.render_widget(field_line(tr("Buscar juego", "Find a game"), &editor.search, focused(EditorFocus::Search), false), search);
    if editor.searching {
        frame.render_widget(tr("  Buscando…", "  Searching…").dark_gray(), found);
    } else {
        let items = editor.found.iter().map(|g| {
            let mark = if editor.games.iter().any(|x| x.id == g.id) { "[✓]" } else { "[ ]" };
            let year = g.release_date.as_deref().and_then(|d| d.get(..4)).unwrap_or("");
            ListItem::new(format!("  {mark} {} {year}", g.name))
        });
        frame.render_stateful_widget(List::new(items).highlight_style(highlight), found, &mut selected(focused(EditorFocus::Found), editor.found_at));
    }
    }
    if editor.proposing() {
        frame.render_widget(field_line(tr("Comentario", "Comment"), &editor.note, focused(EditorFocus::Note), false), note_area);
    }
    let line = match notice {
        Some((text, true)) => Line::from(text.clone()).red(),
        _ => {
            let save = if editor.proposing() { tr("enviar", "send") } else { tr("guardar", "save") };
            let mut list = vec![("Tab", tr("campo", "field"))];
            match editor.focus {
                EditorFocus::Tabs => {
                    list.extend([("← →", tr("elegir", "choose")), ("n", tr("nuevo orden", "new order"))]);
                    if !all {
                        list.push(("c", tr("copiar", "copy")));
                        list.push(("x", tr("borrar orden", "delete order")));
                    }
                }
                EditorFocus::Games if form => list.extend([("s", tr("secundario", "secondary")), ("v", tr("versiones", "versions")), ("x", tr("quitar", "remove"))]),
                EditorFocus::Games => list.extend([("K J", tr("subir, bajar", "move up, down")), (tr("Espacio", "Space"), tr("meter o sacar", "put in or take out"))]),
                EditorFocus::Search => list.push(("Enter", tr("buscar", "search"))),
                EditorFocus::Found => list.push(("Enter", tr("añadir o quitar", "add or remove"))),
                _ => {}
            }
            list.extend([("Ctrl+S", save), ("Esc", tr("cancelar", "cancel"))]);
            keys(&list)
        }
    };
    frame.render_widget(Paragraph::new(line).wrap(Wrap { trim: true }), foot);
}
