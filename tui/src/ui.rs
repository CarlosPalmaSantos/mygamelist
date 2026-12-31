use ratatui::{
    Frame,
    layout::{Constraint, Layout, Rect},
    style::{Color, Modifier, Style, Stylize},
    text::{Line, Span, Text},
    widgets::{Block, BorderType, Cell, Clear, List, ListItem, Padding, Paragraph, Row as TableRow, Table, Wrap},
};
use ratatui_image::{Resize, StatefulImage};

use crate::{
    api::{Playthrough, Status},
    app::{App, Confirm, Field, Focus, Form, GameForm, Login, Prompt},
    input::Input,
};

const ACCENT: Color = Color::Cyan;
const COVER: (u16, u16) = (22, 15);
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
        draw_list(frame, app, left);
        draw_detail(frame, app, right);
    } else if app.focus == Focus::Runs {
        draw_detail(frame, app, body);
    } else {
        draw_list(frame, app, body);
    }
    draw_bottom(frame, app, bottom);
    if let Some(form) = &app.form {
        draw_form(frame, form, app.notice.as_ref());
    }
    if let Some(form) = &app.game_form {
        draw_game_form(frame, form, app.notice.as_ref());
    }
    if let Some(confirm) = app.confirm {
        draw_confirm(frame, app, confirm);
    }
    if app.help {
        draw_help(frame);
    }
}

fn draw_tabs(frame: &mut Frame, app: &App, area: Rect) {
    if app.results.is_some() {
        let title = format!(" Resultados para «{}» ", app.search.text());
        frame.render_widget(Line::from(vec![title.bold().fg(ACCENT), " Esc: volver a mis juegos".dark_gray()]), area);
        return;
    }
    let mut counts = [0; Status::ALL.len()];
    for row in app.matching() {
        if let Some(status) = row.status {
            counts[status as usize] += 1;
        }
    }
    let tab = |label: &str, count: usize, color: Color, active: bool| {
        let style = if active { Style::new().fg(color).add_modifier(Modifier::BOLD | Modifier::REVERSED) } else { Style::new().fg(color) };
        Span::styled(format!(" {label} {count} "), style)
    };
    let mut spans = vec![tab("Todos", counts.iter().sum(), ACCENT, app.tab.is_none())];
    // Narrow terminals only have room for the current tab.
    let wide = area.width >= WIDE;
    if !wide && app.tab.is_some() {
        spans.clear();
    }
    for s in Status::ALL.into_iter().filter(|s| wide || app.tab == Some(*s)) {
        spans.push(tab(s.label(), counts[s as usize], status_color(s), app.tab == Some(s)));
    }
    if !wide {
        spans.push(" ←/→ cambia de estado".dark_gray());
    }
    frame.render_widget(Line::from(spans), area);
}

fn draw_list(frame: &mut Frame, app: &mut App, area: Rect) {
    let filter = app.filter.text();
    let title = match (&app.results, filter.is_empty()) {
        (Some(_), _) => " Búsqueda ".into(),
        (None, true) => " Mis juegos ".into(),
        (None, false) => format!(" Mis juegos · {filter} "),
    };
    let block = panel(title, app.focus == Focus::List);
    let rows = app.rows();
    if rows.is_empty() {
        let text = match (&app.results, app.loaded, app.library.is_empty()) {
            (Some(_), ..) => "¿No está? Pulsa a para añadirlo a mano.",
            (None, false, _) => "Cargando…",
            (None, true, true) => "Aún no has marcado ningún juego.\nPulsa b para buscar uno.",
            (None, true, false) => "Ningún juego coincide.",
        };
        frame.render_widget(Paragraph::new(text).dark_gray().block(block), area);
        return;
    }
    let table = Table::new(
        rows.iter().map(|r| {
            let status = r.status.map_or(Span::raw(""), |s| Span::styled(s.label(), status_color(s)));
            let extra = if r.playthroughs > 1 { format!("×{}", r.playthroughs) } else { String::new() };
            let year = r.game.release_date.as_deref().and_then(|d| d.get(..4)).unwrap_or("");
            TableRow::new([Cell::new(r.game.name.clone()), Cell::new(extra.dark_gray()), Cell::new(year.to_owned().dark_gray()), Cell::new(status)])
        }),
        [Constraint::Fill(1), Constraint::Length(3), Constraint::Length(4), Constraint::Length(10)],
    )
    .row_highlight_style(Style::new().add_modifier(Modifier::REVERSED))
    .block(block);
    frame.render_stateful_widget(table, area, &mut app.list);
}

fn draw_detail(frame: &mut Frame, app: &mut App, area: Rect) {
    let block = panel(" Ficha ", app.focus == Focus::Runs);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let Some(row) = app.selected().cloned() else { return };
    let detail = app.current().cloned();
    let game = &row.game;

    let [top, _, runs_area] =
        Layout::vertical([Constraint::Length(COVER.1), Constraint::Length(1), Constraint::Fill(1)]).areas(inner);
    let [cover, _, info] =
        Layout::horizontal([Constraint::Length(COVER.0), Constraint::Length(2), Constraint::Fill(1)]).areas(top);

    let image = game.cover.as_ref().and_then(|id| app.covers.get_mut(id)).and_then(Option::as_mut);
    if let Some(image) = image {
        frame.render_stateful_widget(StatefulImage::default().resize(Resize::Scale(None)), cover, image);
    }

    let status = detail.as_ref().map_or(row.status, |d| d.status);
    let mut lines = vec![
        Line::from(game.name.clone()).bold(),
        status.map_or("Sin marcar".dark_gray(), |s| Span::styled(s.label(), status_color(s)).bold()).into(),
        Line::default(),
    ];
    let facts = [game.release_date.clone().unwrap_or_default(), game.genres.join(", "), game.platforms.join(", ")];
    lines.extend(facts.into_iter().filter(|f| !f.is_empty()).map(|f| Line::from(f).dark_gray()));
    lines.push(Line::default());
    lines.extend(game.summary.iter().flat_map(|s| s.lines()).map(|l| Line::from(l.to_owned())));
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: true }), info);

    let Some(detail) = detail else {
        frame.render_widget("Cargando partidas…".dark_gray(), runs_area);
        return;
    };
    let [title, list] = Layout::vertical([Constraint::Length(1), Constraint::Fill(1)]).areas(runs_area);
    frame.render_widget("Partidas".bold(), title);
    if detail.playthroughs.is_empty() {
        frame.render_widget("Pulsa n para apuntar una.".dark_gray(), list);
        return;
    }
    let items = detail.playthroughs.iter().enumerate().rev().map(|(i, run)| run_item(i, run));
    let list_widget = List::new(items).highlight_symbol("▌ ").highlight_style(Style::new().fg(ACCENT));
    frame.render_stateful_widget(list_widget, list, &mut app.runs);
}

fn run_item(index: usize, run: &Playthrough) -> ListItem<'static> {
    let name = if index == 0 { "Primera partida".to_owned() } else { format!("Rejugada {index}") };
    let dates = match (&run.started_at, &run.finished_at) {
        (Some(a), Some(b)) => format!("{a} → {b}"),
        (Some(a), None) => format!("en curso desde {a}"),
        (None, Some(b)) => format!("terminada {b}"),
        (None, None) => "sin fechas".into(),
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
    if let Some(prompt) = app.prompt {
        let (label, input) = match prompt {
            Prompt::Filter => ("Filtrar por nombre o etiqueta: ", &app.filter),
            Prompt::Search => ("Buscar un juego: ", &app.search),
        };
        let mut spans = vec![label.fg(ACCENT).bold()];
        spans.extend(input_spans(input, true, false));
        frame.render_widget(Line::from(spans), area);
    } else if let Some((text, is_error)) = &app.notice {
        let color = if *is_error { Color::Red } else { Color::Green };
        frame.render_widget(Line::from(text.clone()).fg(color), area);
    } else {
        let keys = if app.focus == Focus::Runs {
            "Enter editar · n nueva · x borrar · Esc volver · ? ayuda"
        } else {
            "b buscar · a añadir · 1-6 estado · n partida · Enter partidas · / filtrar · ? ayuda · q salir"
        };
        frame.render_widget(keys.dark_gray(), area);
    }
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
    let label = Span::styled(format!("{label:<13}"), if focused { Style::new().fg(ACCENT).bold() } else { Style::new().dark_gray() });
    let mut spans = vec![label];
    spans.extend(input_spans(input, focused, secret));
    Line::from(spans)
}

fn draw_login(frame: &mut Frame, login: &Login, notice: Option<&(String, bool)>) {
    let area = popup(frame, 58, 12);
    let title = if login.register { " Crear cuenta " } else { " Entrar en MyGameList " };
    let [server, username, password] = &login.fields;
    let status = match (login.busy, notice) {
        (true, _) => "Conectando…".dark_gray().into(),
        (false, Some((text, _))) => Line::from(text.clone()).red(),
        (false, None) => Line::default(),
    };
    let toggle = if login.register { "Ctrl+R ya tengo cuenta" } else { "Ctrl+R crear cuenta" };
    let lines = vec![
        Line::default(),
        field_line("Servidor", server, login.focus == 0, false),
        field_line("Usuario", username, login.focus == 1, false),
        field_line("Contraseña", password, login.focus == 2, true),
        Line::default(),
        status,
        Line::default(),
        Line::default(),
        format!("Enter seguir · {toggle} · Esc salir").dark_gray().into(),
    ];
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }).block(panel(title, true)), area);
}

fn draw_form(frame: &mut Frame, form: &Form, notice: Option<&(String, bool)>) {
    let area = popup(frame, 76, 26);
    let title = format!(" {} · {} ", if form.id.is_some() { "Editar partida" } else { "Nueva partida" }, form.game_name);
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
        field_line("Empezada", &form.started, focused(Field::Started), false),
        field_line("Terminada", &form.finished, focused(Field::Finished), false),
        "             AAAA-MM-DD, o vacía".dark_gray().into(),
        Line::default(),
        Line::from("Retos de este juego").bold(),
        tags(true),
        field_line("Nuevo reto", &form.new_challenge, focused(Field::NewChallenge), false),
        Line::default(),
        Line::from("Etiquetas").bold(),
        tags(false),
        field_line("Nueva", &form.new_tag, focused(Field::NewTag), false),
        Line::default(),
        Line::from("Notas").style(if focused(Field::Notes) { Style::new().fg(ACCENT).bold() } else { Style::new().bold() }),
    ];
    lines.extend(multiline(&form.notes, focused(Field::Notes)));

    let [body, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(1)]).areas(inner);
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }), body);
    let foot_line = match notice {
        Some((text, true)) => Line::from(text.clone()).red(),
        _ => "Tab campo · Espacio marcar · Enter añadir · Ctrl+S guardar · Esc cancelar".dark_gray().into(),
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
    let block = panel(if form.id.is_some() { " Editar juego " } else { " Añadir un juego " }, true);
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let [body, foot] = Layout::vertical([Constraint::Fill(1), Constraint::Length(1)]).areas(inner);

    let [short @ .., summary] = &form.fields;
    let last = short.len();
    let mut lines: Vec<Line> =
        short.iter().enumerate().map(|(i, input)| field_line(GameForm::LABELS[i], input, form.focus == i, false)).collect();
    lines.push("Fecha AAAA-MM-DD. Plataformas y géneros, separados por comas.".dark_gray().into());
    lines.push(Line::default());
    let style = if form.focus == last { Style::new().fg(ACCENT).bold() } else { Style::new().bold() };
    lines.push(Line::from(GameForm::LABELS[last]).style(style));
    lines.extend(multiline(summary, form.focus == last));
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }), body);

    let foot_line = match notice {
        Some((text, true)) => Line::from(text.clone()).red(),
        _ => "Tab campo · Ctrl+S guardar · Esc cancelar · la portada se pone en la web".dark_gray().into(),
    };
    frame.render_widget(foot_line, foot);
}

fn draw_confirm(frame: &mut Frame, app: &App, confirm: Confirm) {
    let text = match confirm {
        Confirm::RemoveGame(_) => {
            let name = app.selected().map_or("", |r| &r.game.name);
            format!("¿Quitar «{name}» de tu lista? También se borrarán sus partidas.")
        }
        Confirm::DeleteRun(_) => "¿Borrar esta partida con sus notas?".into(),
        Confirm::SignOut => "¿Cerrar la sesión?".into(),
    };
    let area = popup(frame, 54, 7);
    let lines = vec![Line::from(text), Line::default(), "s sí · cualquier otra tecla no".dark_gray().into()];
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: true }).block(panel(" Confirmar ", true)), area);
}

fn draw_help(frame: &mut Frame) {
    let mut lines: Vec<Line> = vec![];
    let mut key = |k: &str, what: &str| lines.push(Line::from(vec![format!("{k:<12}").fg(ACCENT), what.to_owned().into()]));
    key("↑ ↓  j k", "moverse por la lista");
    key("← →  Tab", "cambiar de estado");
    key("/", "filtrar por nombre o etiqueta");
    key("b", "buscar un juego");
    key("a", "añadir un juego que no está en IGDB");
    key("e", "editar un juego añadido por ti");
    for (i, s) in Status::ALL.into_iter().enumerate() {
        key(&(i + 1).to_string(), &format!("marcar como {}", s.label()));
    }
    key("n", "apuntar una partida o rejugada");
    key("Enter", "ver y editar las partidas");
    key("x", "quitar el juego o borrar la partida");
    key("R", "actualizar");
    key("L", "cerrar sesión");
    key("q", "salir");
    let area = popup(frame, 54, lines.len() as u16 + 2);
    frame.render_widget(Paragraph::new(lines).block(panel(" Teclas ", true)), area);
}
