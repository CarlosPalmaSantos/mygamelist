use ratatui::{
    Frame,
    layout::{Constraint, Layout, Margin, Rect},
    style::{Color, Modifier, Style, Stylize},
    text::{Line, Span, Text},
    widgets::{Block, BorderType, Cell, Clear, List, ListItem, ListState, Padding, Paragraph, Row as TableRow, Scrollbar, ScrollbarOrientation, ScrollbarState, Table, Wrap},
};
use ratatui_image::{Resize, StatefulImage};

use crate::{
    api::{Playthrough, Status},
    app::{App, Confirm, Field, Focus, FolderMenu, Form, GameForm, Login, Prompt},
    input::Input,
    lang::{Lang, tr, trf},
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
    if let Some(folder) = &app.folder {
        let rows = app.results.iter().flatten();
        let done = rows.clone().filter(|r| matches!(r.status, Some(Status::Played | Status::Platinum))).count();
        let total = rows.count();
        let mut about = trf!("  {done}/{total} completados", "  {done}/{total} completed");
        if folder.public {
            about += tr(" · colección", " · collection");
        }
        if !folder.mine {
            let owner = &folder.owner;
            about += &trf!(" de {owner}", " by {owner}");
        }
        let back = tr("  Esc: volver", "  Esc: back");
        let name = format!(" {} ", folder.name);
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
    let title = if app.folder.is_some() {
        format!(" {} · {count} ", tr("Carpeta", "Folder"))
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
            _ if filtered && app.folder.is_none() => tr("Ningún juego coincide.\nEnter lo busca en todos los juegos.", "No games match.\nEnter searches all games for it."),
            Some(_) if filtered => tr("Ningún juego coincide.", "No games match."),
            Some(_) if app.folder.is_some() => {
                tr("Carpeta vacía.\nBusca un juego con b y pulsa f para meterlo.", "Empty folder.\nSearch for a game with b and press f to put it in.")
            }
            Some(_) => tr("Sin resultados.\nPulsa a para añadirlo a mano.", "No results.\nPress a to add it by hand."),
            None if app.library.is_empty() => {
                tr("Aún no has marcado ningún juego.\nPulsa b para buscar uno.", "You have not marked any games yet.\nPress b to search for one.")
            }
            None => tr("Ningún juego con este estado.", "No games with this status."),
        };
        frame.render_widget(Paragraph::new(text).wrap(Wrap { trim: true }).dark_gray().block(block), area);
        return;
    }
    let table = Table::new(
        rows.iter().map(|r| {
            let status = r.status.map_or(Span::raw(""), |s| Span::styled(format!("{} {}", s.icon(), s.label()), status_color(s)));
            let extra = if r.playthroughs > 1 { format!("×{}", r.playthroughs) } else { String::new() };
            let year = r.game.release_date.as_deref().and_then(|d| d.get(..4)).unwrap_or("");
            TableRow::new([Cell::new(r.game.name.clone()), Cell::new(extra.dark_gray()), Cell::new(year.to_owned().dark_gray()), Cell::new(status)])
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
        (None, Focus::List) => keys(&[
            help,
            ("/", tr("filtrar", "filter")),
            ("b", tr("buscar", "search")),
            ("c", tr("carpetas", "folders")),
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
        Confirm::RemoveFromFolder(..) => {
            let name = app.selected().map_or("", |r| &r.game.name);
            trf!("¿Quitar «{name}» de la carpeta?", "Remove “{name}” from the folder?")
        }
        Confirm::SignOut => tr("¿Cerrar la sesión?", "Sign out?").into(),
    };
    let area = popup(frame, 54, 7);
    let lines = vec![Line::from(text), Line::default(), keys(&[(tr("s", "y"), tr("sí", "yes")), ("Esc", "no")])];
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: true }).block(panel(tr(" Confirmar ", " Confirm "), true)), area);
}

fn draw_menu(frame: &mut Frame, menu: &FolderMenu) {
    let title = match &menu.game {
        Some((_, name)) => trf!(" Carpetas de {name} ", " Folders of {name} "),
        None => tr(" Carpetas y colecciones ", " Folders and collections ").into(),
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
            if f.public {
                spans.push(tr("  pública", "  public").fg(Color::Green));
            }
            if !f.mine {
                let owner = &f.owner;
                spans.push(trf!("  de {owner}", "  by {owner}").dark_gray());
            }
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
            ("p", tr("publicar", "publish")),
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
    key("c", tr("carpetas y colecciones", "folders and collections"));
    key("f", tr("meter el juego en carpetas", "put the game in folders"));
    key("o", tr("cambiar el orden", "change the order"));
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
