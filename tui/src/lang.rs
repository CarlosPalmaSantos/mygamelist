//! The language of the interface, shared by every thread.

use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Lang {
    Es,
    En,
}

static SPANISH: AtomicBool = AtomicBool::new(false);

impl Lang {
    pub fn current() -> Self {
        if SPANISH.load(Ordering::Relaxed) { Self::Es } else { Self::En }
    }

    pub fn set(self) {
        SPANISH.store(self == Self::Es, Ordering::Relaxed);
    }

    pub fn code(self) -> &'static str {
        match self {
            Self::Es => "es",
            Self::En => "en",
        }
    }

    pub fn other(self) -> Self {
        match self {
            Self::Es => Self::En,
            Self::En => Self::Es,
        }
    }

    /// The language of the terminal's locale.
    pub fn from_env() -> Self {
        let locale = ["LC_ALL", "LC_MESSAGES", "LANG"].into_iter().filter_map(|v| std::env::var(v).ok()).find(|v| !v.is_empty());
        if locale.is_some_and(|l| l.starts_with("es")) { Self::Es } else { Self::En }
    }
}

/// Picks the text for the current language.
pub fn tr(es: &'static str, en: &'static str) -> &'static str {
    match Lang::current() {
        Lang::Es => es,
        Lang::En => en,
    }
}

/// Like `tr`, for texts with values in them: `trf!("Hola {name}", "Hello {name}")`.
macro_rules! trf {
    ($es:literal, $en:literal) => {
        match $crate::lang::Lang::current() {
            $crate::lang::Lang::Es => format!($es),
            $crate::lang::Lang::En => format!($en),
        }
    };
}
pub(crate) use trf;
