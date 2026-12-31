//! Catppuccin, Latte on light terminals and Mocha on dark ones. Screens are drawn with the
//! named ANSI colours, which `paint` turns into the flavour's own once a frame is complete.

use std::sync::atomic::{AtomicBool, Ordering};

use ratatui::{buffer::Buffer, style::Color};

static LIGHT: AtomicBool = AtomicBool::new(false);

struct Flavour {
    base: u32,
    text: u32,
    subtext: u32,
    overlay: u32,
    mauve: u32,
    pink: u32,
    red: u32,
    green: u32,
    yellow: u32,
    blue: u32,
}

const LATTE: Flavour =
    Flavour { base: 0xeff1f5, text: 0x4c4f69, subtext: 0x5c5f77, overlay: 0x8c8fa1, mauve: 0x8839ef, pink: 0xea76cb, red: 0xd20f39, green: 0x40a02b, yellow: 0xdf8e1d, blue: 0x1e66f5 };
const MOCHA: Flavour =
    Flavour { base: 0x1e1e2e, text: 0xcdd6f4, subtext: 0xbac2de, overlay: 0x7f849c, mauve: 0xcba6f7, pink: 0xf5c2e7, red: 0xf38ba8, green: 0xa6e3a1, yellow: 0xf9e2af, blue: 0x89b4fa };

/// `MYGAMELIST_THEME` (latte or mocha) wins over what the terminal says its background is.
/// Must run before the screen is taken over.
pub fn detect() {
    use terminal_colorsaurus::{QueryOptions, ThemeMode, theme_mode};
    let light = match std::env::var("MYGAMELIST_THEME").as_deref() {
        Ok("latte") => true,
        Ok("mocha") => false,
        _ => theme_mode(QueryOptions::default()).is_ok_and(|mode| mode == ThemeMode::Light),
    };
    LIGHT.store(light, Ordering::Relaxed);
}

pub fn paint(buffer: &mut Buffer) {
    let f = if LIGHT.load(Ordering::Relaxed) { &LATTE } else { &MOCHA };
    let rgb = |c: u32| Color::Rgb((c >> 16) as u8, (c >> 8) as u8, c as u8);
    // Colours that are already exact, such as those of covers drawn with half blocks, stay.
    let map = |color: Color, reset: u32| match color {
        Color::Reset => rgb(reset),
        Color::Cyan => rgb(f.mauve),
        Color::Magenta => rgb(f.pink),
        Color::Gray => rgb(f.subtext),
        Color::DarkGray => rgb(f.overlay),
        Color::Red => rgb(f.red),
        Color::Green => rgb(f.green),
        Color::Yellow => rgb(f.yellow),
        Color::Blue => rgb(f.blue),
        other => other,
    };
    for cell in &mut buffer.content {
        cell.fg = map(cell.fg, f.text);
        cell.bg = map(cell.bg, f.base);
    }
}
