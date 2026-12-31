// Copied from tty7 (https://github.com/l0ng-ai/tty7, Apache-2.0), crates/tty7-gateway/src/mirror.rs
// at 5cc39fd4. Modified by arteffect contributors: HISTORY matches the desktop page's
// scrollback, the mirror collects its answers to terminal queries (`take_replies`) and the
// text programs copy (`take_copied`), a
// narrowing resize brings lines it pushed into history back when there's room below, and
// prompt marks (OSC 133) and hyperlinks (OSC 8) survive a drawing; see third_party/tty7/UPSTREAM.

//! A pane's screen as the desktop has it, drawn afresh for a phone.
//!
//! What the daemon hands an observer is the pane's raw output, ring segment by
//! ring segment, each at the size the pane was then. A desktop window plays
//! that back through alacritty and gets the screen it left. The phone plays it
//! through xterm.js, which wraps and reflows across those resizes in its own
//! way, so a shell's SIGWINCH redraws land on rows they were not meant for: a
//! prompt drawn twice, a program's output under the next prompt, half a logo
//! over yesterday's `ls`. The bytes are right; only the emulator that reads
//! them differs.
//!
//! So the gateway reads them with the desktop's own emulator, and the phone is
//! sent what that makes of them — the scrollback and the screen as plain
//! text and colours, the cursor, the modes that matter — at the moments its
//! own reading would part from the desktop's: on opening, after the pane
//! changes size, and when a full-screen program gives the main screen back.
//! Between those, output goes straight through, as before.

use alacritty_terminal::event::{Event, EventListener};
use alacritty_terminal::grid::Dimensions;
use alacritty_terminal::index::{Column, Line};
use alacritty_terminal::term::cell::{Cell, Flags};
use alacritty_terminal::term::{ClipboardType, Config, Term, TermMode};
use alacritty_terminal::term::cell::Hyperlink;
use alacritty_terminal::vte::ansi::{Color, Handler, Hyperlink as VteHyperlink, NamedColor, Processor};
use std::fmt::Write as _;
use std::sync::{Arc, Mutex};

/// How much history a fresh drawing carries: what the phone keeps itself
/// (desktop/web/terminal.ts `scrollback`).
const HISTORY: usize = 10000;

struct Size {
    cols: usize,
    rows: usize,
}

impl Dimensions for Size {
    fn total_lines(&self) -> usize {
        self.rows
    }
    fn screen_lines(&self) -> usize {
        self.rows
    }
    fn columns(&self) -> usize {
        self.cols
    }
}

/// Collects what the Term would write back to the pty: answers to queries
/// such as device attributes (`CSI c`) and cursor position (`CSI 6n`). And the
/// text a program put on the clipboard (OSC 52).
#[derive(Clone, Default)]
struct Replies {
    pty: Arc<Mutex<Vec<u8>>>,
    copied: Arc<Mutex<Option<String>>>,
}

impl EventListener for Replies {
    fn send_event(&self, event: Event) {
        match event {
            Event::PtyWrite(text) => self.pty.lock().unwrap().extend_from_slice(text.as_bytes()),
            Event::ClipboardStore(ClipboardType::Clipboard, text) => *self.copied.lock().unwrap() = Some(text),
            _ => {}
        }
    }
}

pub struct Mirror {
    term: Term<Replies>,
    replies: Replies,
    parser: Processor,
    marks: Marks,
}

/// Prompt marks (OSC 133, written by tty7's shell integration, D36), which alacritty
/// ignores. A drawing must carry them, or the page loses its prompt marks and exit codes
/// at every resize. So from a prompt's start (A) to its command running (C) the mirror
/// writes cells with a hyperlink of its own (`MARK`): links stay with their cells through
/// reflow. The drawing turns a run of them back into D (the previous command's exit code)
/// and A before it, and C after it.
const MARK: &str = "arteffect-prompt:";

#[derive(Default)]
struct Marks {
    /// Inside an OSC sequence: its first bytes (enough to tell 133 and its letter).
    osc: Option<Vec<u8>>,
    /// The last byte read was ESC (a sequence split across reads).
    esc: bool,
    /// Prompts so far (each run of `MARK` cells gets its own link id).
    count: u64,
    /// The exit code a D reported, for the next prompt.
    exit: Option<String>,
    /// A prompt's link is on the cursor (between A and C).
    open: bool,
}

/// What an OSC sequence in the output says about prompts.
enum Mark {
    Prompt,
    Running,
    Done(Option<String>),
}

impl Marks {
    /// Where in `bytes` a prompt mark ends, and what it was; picks up where the last read
    /// left off.
    fn next(&mut self, bytes: &[u8]) -> Option<(usize, Mark)> {
        let mut i = 0;
        while i < bytes.len() {
            // Most output has no OSC in it: skip to the next ESC.
            if self.osc.is_none() && !self.esc {
                match bytes[i..].iter().position(|&b| b == 0x1b) {
                    Some(at) => i += at,
                    None => return None,
                }
            }
            let b = bytes[i];
            i += 1;
            let esc = std::mem::take(&mut self.esc);
            if self.osc.is_none() {
                if esc && b == b']' {
                    self.osc = Some(Vec::new());
                }
                self.esc = b == 0x1b;
                continue;
            }
            // In an OSC: BEL or ST (ESC \\) ends it; another ESC or CAN/SUB cuts it short.
            let ended = b == 0x07 || (esc && b == b'\\');
            if ended || esc || b == 0x18 || b == 0x1a {
                let seq = self.osc.take().unwrap_or_default();
                if ended {
                    if let Some(m) = Self::parse(&seq) {
                        return Some((i, m));
                    }
                } else if esc && b == b']' {
                    self.osc = Some(Vec::new());
                } else if b == 0x1b {
                    self.esc = true;
                }
            } else if b == 0x1b {
                self.esc = true;
            } else if let Some(osc) = self.osc.as_mut().filter(|o| o.len() < 24) {
                osc.push(b);
            }
        }
        None
    }

    fn parse(seq: &[u8]) -> Option<Mark> {
        let rest = seq.strip_prefix(b"133;")?;
        match rest.first()? {
            b'A' => Some(Mark::Prompt),
            b'C' => Some(Mark::Running),
            b'D' => {
                let code = rest.get(2..).map(|c| String::from_utf8_lossy(c).split(';').next().unwrap_or("").to_string());
                Some(Mark::Done(code.filter(|c| !c.is_empty() && c.bytes().all(|b| b.is_ascii_digit()))))
            }
            _ => None,
        }
    }
}

impl Mirror {
    pub fn new(cols: u16, rows: u16) -> Mirror {
        let config = Config {
            scrolling_history: HISTORY,
            ..Config::default()
        };
        let replies = Replies::default();
        Mirror {
            term: Term::new(config, &size(cols, rows), replies.clone()),
            replies,
            parser: Processor::new(),
            marks: Marks::default(),
        }
    }

    /// Resizes, and when a narrowing pushed lines into history while the screen has
    /// blank rows under the cursor, brings those lines back: a wrapped line takes its
    /// extra rows from the empty space below, as xterm.js does, instead of hiding the
    /// top of the screen (alacritty keeps the bottom fixed). The cursor moves down with
    /// the content, so a shell's redraw relative to it still lands right.
    pub fn resize(&mut self, cols: u16, rows: u16) {
        let before = self.term.grid().history_size();
        self.term.resize(size(cols, rows));
        let grid = self.term.grid();
        let pushed = grid.history_size().saturating_sub(before);
        if pushed == 0 || self.alt() {
            return;
        }
        let screen = grid.screen_lines() as i32;
        let cursor = grid.cursor.point.line.0;
        let blank_below = (cursor + 1..screen)
            .rev()
            .take_while(|&l| {
                let row = &grid[Line(l)];
                (0..grid.columns()).all(|c| blank(&row[Column(c)]))
            })
            .count();
        let shift = pushed.min(blank_below);
        if shift == 0 {
            return;
        }
        // Rebuild from a drawing that leaves out the bottom `shift` blank rows: read
        // back at the same height, everything lands `shift` rows lower.
        let drawing = self.draw_without_bottom(shift as i32);
        let mut fresh = Mirror::new(cols, rows);
        fresh.feed(&drawing);
        fresh.take_replies();
        *self = fresh;
    }

    /// Reads output. True when it brought a full-screen program's exit: the
    /// main screen is back, and the phone's copy of it is the one that went
    /// stale while the program ran.
    pub fn feed(&mut self, mut bytes: &[u8]) -> bool {
        let was_alt = self.alt();
        while let Some((end, mark)) = self.marks.next(bytes) {
            self.parser.advance(&mut self.term, &bytes[..end]);
            bytes = &bytes[end..];
            self.mark(mark);
        }
        self.parser.advance(&mut self.term, bytes);
        was_alt && !self.alt()
    }

    fn mark(&mut self, mark: Mark) {
        let m = &mut self.marks;
        match mark {
            Mark::Prompt => {
                m.count += 1;
                m.open = true;
                let uri = format!("{MARK}{}", m.exit.take().unwrap_or_default());
                self.term.set_hyperlink(Some(VteHyperlink { id: Some(format!("arteffect-prompt-{}", m.count)), uri }));
            }
            Mark::Running | Mark::Done(_) => {
                if std::mem::take(&mut m.open) {
                    self.term.set_hyperlink(None);
                }
                if let Mark::Done(code) = mark {
                    m.exit = code;
                }
            }
        }
    }

    /// The Term's answers to queries in the output fed since the last call.
    /// Whoever withholds output from the real terminal must send these to the
    /// pane instead, or a program that waits for an answer (fish waits for
    /// `CSI c` at every prompt) hangs.
    pub fn take_replies(&mut self) -> Vec<u8> {
        std::mem::take(&mut *self.replies.pty.lock().unwrap())
    }

    /// The text a program last copied (OSC 52) in the output fed since the last call.
    /// Programs on another machine have no other way to this one's clipboard.
    pub fn take_copied(&mut self) -> Option<String> {
        self.replies.copied.lock().unwrap().take().filter(|t| !t.is_empty())
    }

    fn alt(&self) -> bool {
        self.term.mode().contains(TermMode::ALT_SCREEN)
    }

    /// The whole picture, for a terminal of the same width to read from a
    /// reset: history, screen, cursor and modes. The screen is written last
    /// and the cursor placed relative to its end, so a terminal taller than
    /// the pane shows it at the bottom with history above.
    pub fn draw(&self) -> Vec<u8> {
        self.draw_without_bottom(0)
    }

    /// [`Self::draw`], leaving out the last `drop` screen rows (blank ones, from
    /// [`Self::resize`]); the cursor is placed relative to the last row written.
    fn draw_without_bottom(&self, drop: i32) -> Vec<u8> {
        let mut out = String::new();
        // Everything back to the start, scrollback too.
        out.push_str("\x1bc\x1b[3J");
        let alt = self.alt();
        if alt {
            out.push_str("\x1b[?1049h");
        }
        let grid = self.term.grid();
        let cols = grid.columns();
        let rows = grid.screen_lines() as i32 - drop;
        // The alternate screen keeps no history.
        let history = if alt { 0 } else { grid.history_size() as i32 };
        let mut pen = Pen::default();
        // The link the cells being written carry: a prompt's mark or an OSC 8 hyperlink.
        let mut link: Option<Hyperlink> = None;
        for line in -history..rows {
            let row = &grid[Line(line)];
            let wrapped = row[Column(cols - 1)].flags.contains(Flags::WRAPLINE);
            // Blank cells at the end of a line are left unwritten unless they
            // carry a colour; a wrapped line is written whole, so the reader
            // wraps it too and knows the two rows are one line.
            let end = if wrapped {
                cols
            } else {
                (0..cols)
                    .rposition(|c| !blank(&row[Column(c)]))
                    .map_or(0, |c| c + 1)
            };
            for c in 0..end {
                let cell = &row[Column(c)];
                if cell
                    .flags
                    .intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER)
                {
                    continue;
                }
                let here = cell.hyperlink();
                if here != link {
                    link_change(link.as_ref(), here.as_ref(), &mut out);
                    link = here;
                }
                pen.to(cell, &mut out);
                out.push(cell.c);
                if let Some(marks) = cell.zerowidth() {
                    out.extend(marks);
                }
            }
            if line < rows - 1 && !wrapped {
                pen.reset(&mut out);
                out.push_str("\r\n");
            }
        }
        pen.reset(&mut out);
        // A prompt still open (the one at the cursor) stays open, as its A left it; a
        // hyperlink closes.
        if link.as_ref().is_some_and(|l| !l.uri().starts_with(MARK)) {
            out.push_str("\x1b]8;;\x1b\\");
        }

        let cursor = grid.cursor.point;
        let up = rows - 1 - cursor.line.0;
        if up > 0 {
            let _ = write!(out, "\x1b[{up}A");
        }
        let _ = write!(out, "\x1b[{}G", cursor.column.0 + 1);

        let mode = self.term.mode();
        for (flag, set) in [
            (TermMode::APP_CURSOR, "?1"),
            (TermMode::BRACKETED_PASTE, "?2004"),
            (TermMode::FOCUS_IN_OUT, "?1004"),
            (TermMode::MOUSE_REPORT_CLICK, "?1000"),
            (TermMode::MOUSE_DRAG, "?1002"),
            (TermMode::MOUSE_MOTION, "?1003"),
            (TermMode::SGR_MOUSE, "?1006"),
        ] {
            if mode.contains(flag) {
                let _ = write!(out, "\x1b[{set}h");
            }
        }
        if mode.contains(TermMode::APP_KEYPAD) {
            out.push_str("\x1b=");
        }
        if !mode.contains(TermMode::SHOW_CURSOR) {
            out.push_str("\x1b[?25l");
        }
        out.into_bytes()
    }
}

/// Write what ends the link `from` and starts `to` (see [`MARK`]).
fn link_change(from: Option<&Hyperlink>, to: Option<&Hyperlink>, out: &mut String) {
    let mark = |l: Option<&Hyperlink>| l.is_some_and(|l| l.uri().starts_with(MARK));
    match from {
        // Straight into the next prompt (a command with no output, or one left with
        // Ctrl+C): its A says enough.
        Some(_) if mark(from) && mark(to) => {}
        Some(_) if mark(from) => out.push_str("\x1b]133;C\x07"),
        Some(_) => out.push_str("\x1b]8;;\x1b\\"),
        None => {}
    }
    match to {
        Some(l) if l.uri().starts_with(MARK) => {
            let code = &l.uri()[MARK.len()..];
            if !code.is_empty() {
                let _ = write!(out, "\x1b]133;D;{code}\x07");
            }
            out.push_str("\x1b]133;A\x07");
        }
        Some(l) => {
            let _ = write!(out, "\x1b]8;id={};{}\x1b\\", l.id(), l.uri());
        }
        None => {}
    }
}

fn size(cols: u16, rows: u16) -> Size {
    // A zero-sized grid panics inside alacritty's index arithmetic.
    Size {
        cols: usize::from(cols).max(2),
        rows: usize::from(rows).max(1),
    }
}

fn blank(cell: &Cell) -> bool {
    cell.c == ' '
        && cell.bg == Color::Named(NamedColor::Background)
        && !cell
            .flags
            .intersects(Flags::INVERSE | Flags::ALL_UNDERLINES | Flags::STRIKEOUT)
        && cell.zerowidth().is_none()
}

/// The SGR state written so far, so a run of like cells costs one sequence.
#[derive(Default, PartialEq)]
struct Pen {
    set: Option<(Flags, Color, Color)>,
}

impl Pen {
    fn to(&mut self, cell: &Cell, out: &mut String) {
        let flags = cell.flags
            & (Flags::BOLD
                | Flags::DIM
                | Flags::ITALIC
                | Flags::ALL_UNDERLINES
                | Flags::INVERSE
                | Flags::HIDDEN
                | Flags::STRIKEOUT);
        let want = (flags, cell.fg, cell.bg);
        if self.set == Some(want) {
            return;
        }
        out.push_str("\x1b[0");
        for (flag, code) in [
            (Flags::BOLD, "1"),
            (Flags::DIM, "2"),
            (Flags::ITALIC, "3"),
            (Flags::INVERSE, "7"),
            (Flags::HIDDEN, "8"),
            (Flags::STRIKEOUT, "9"),
        ] {
            if flags.contains(flag) {
                out.push(';');
                out.push_str(code);
            }
        }
        if flags.contains(Flags::DOUBLE_UNDERLINE) {
            out.push_str(";21");
        } else if flags.intersects(Flags::ALL_UNDERLINES) {
            out.push_str(";4");
        }
        colour(cell.fg, false, out);
        colour(cell.bg, true, out);
        out.push('m');
        self.set = Some(want);
    }

    fn reset(&mut self, out: &mut String) {
        if self.set.is_some() {
            out.push_str("\x1b[0m");
            self.set = None;
        }
    }
}

fn colour(color: Color, bg: bool, out: &mut String) {
    let base = if bg { 40 } else { 30 };
    match color {
        Color::Spec(rgb) => {
            let _ = write!(out, ";{};2;{};{};{}", base + 8, rgb.r, rgb.g, rgb.b);
        }
        Color::Indexed(i) => {
            let _ = write!(out, ";{};5;{i}", base + 8);
        }
        Color::Named(named) => {
            let index = match named {
                NamedColor::Foreground | NamedColor::Background => return,
                NamedColor::DimBlack => 0,
                NamedColor::DimRed => 1,
                NamedColor::DimGreen => 2,
                NamedColor::DimYellow => 3,
                NamedColor::DimBlue => 4,
                NamedColor::DimMagenta => 5,
                NamedColor::DimCyan => 6,
                NamedColor::DimWhite => 7,
                NamedColor::BrightForeground | NamedColor::DimForeground | NamedColor::Cursor => {
                    return;
                }
                other => other as usize,
            };
            let code = if index < 8 {
                base + index
            } else {
                base + 60 + index - 8
            };
            let _ = write!(out, ";{code}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_copy_is_taken_once_even_split_across_reads() {
        let mut m = Mirror::new(20, 4);
        m.feed(b"a\x1b]52;c;aGVs");
        assert_eq!(m.take_copied(), None);
        m.feed(b"bG8=\x07b");
        assert_eq!(m.take_copied().as_deref(), Some("hello"));
        assert_eq!(m.take_copied(), None);
        // tmux leaves the target empty; asking to read the clipboard gets no answer.
        m.feed(b"\x1b]52;;aGk=\x1b\\\x1b]52;c;?\x07");
        assert_eq!(m.take_copied().as_deref(), Some("hi"));
        assert!(m.take_replies().is_empty());
        assert_eq!(screen(&m)[0], "ab");
    }

    /// What a terminal shows after reading `bytes`, as text, through the same
    /// emulator: the drawing has to read back as the screen it was made from.
    fn screen(mirror: &Mirror) -> Vec<String> {
        let grid = mirror.term.grid();
        let history = grid.history_size() as i32;
        (-history..grid.screen_lines() as i32)
            .map(|l| {
                let row = &grid[Line(l)];
                (0..grid.columns())
                    .map(|c| row[Column(c)].c)
                    .collect::<String>()
                    .trim_end()
                    .to_string()
            })
            .collect()
    }

    fn redrawn(mirror: &Mirror) -> Mirror {
        let grid = mirror.term.grid();
        let mut copy = Mirror::new(grid.columns() as u16, grid.screen_lines() as u16);
        copy.feed(&mirror.draw());
        copy
    }

    /// The OSC 133 marks in a drawing, in order (C, D;code, A).
    fn marks(drawing: &[u8]) -> Vec<String> {
        let s = String::from_utf8_lossy(drawing);
        s.split("\x1b]133;").skip(1).map(|m| m.split('\x07').next().unwrap().to_string()).collect()
    }

    // fish with tty7's integration: a prompt, `ls` (exit 0), `false` (exit 1, no output, so
    // no C in a drawing: nothing between its prompt and the next), a prompt.
    const SESSION: &str = "\x1b]133;A\x07~ $ \x1b]133;B\x07ls\r\n\x1b]133;C;ls\x07a.txt  b.txt\r\n\
        \x1b]133;D;0\x07\x1b]133;A\x07~ $ \x1b]133;B\x07false\r\n\x1b]133;C;false\x07\
        \x1b]133;D;1\x07\x1b]133;A\x07~ $ \x1b]133;B\x07";

    #[test]
    fn prompt_marks_and_exit_codes_survive_a_drawing() {
        let mut m = Mirror::new(40, 10);
        m.feed(SESSION.as_bytes());
        let d = m.draw();
        assert_eq!(marks(&d), ["A", "C", "D;0", "A", "D;1", "A"]);
        // The marks don't change what's on screen, and a drawing of a drawing is the same.
        let copy = redrawn(&m);
        assert_eq!(screen(&copy), screen(&m));
        assert_eq!(copy.draw(), d);
    }

    #[test]
    fn prompt_marks_survive_a_resize_that_reflows() {
        let mut m = Mirror::new(40, 10);
        m.feed(SESSION.as_bytes());
        m.resize(4, 10);
        assert_eq!(marks(&m.draw()), ["A", "C", "D;0", "A", "D;1", "A"]);
        m.resize(40, 10);
        assert_eq!(marks(&m.draw()), ["A", "C", "D;0", "A", "D;1", "A"]);
    }

    #[test]
    fn prompt_marks_split_across_reads() {
        let mut whole = Mirror::new(40, 10);
        whole.feed(SESSION.as_bytes());
        let mut bytes = Mirror::new(40, 10);
        for b in SESSION.as_bytes() {
            bytes.feed(std::slice::from_ref(b));
        }
        assert_eq!(bytes.draw(), whole.draw());
    }

    #[test]
    fn a_prompt_left_with_ctrl_c_is_its_own_mark() {
        let mut m = Mirror::new(40, 10);
        m.feed(b"\x1b]133;A\x07$ \x1b]133;B\x07typo^C\r\n\x1b]133;A\x07$ \x1b]133;B\x07");
        assert_eq!(marks(&m.draw()), ["A", "A"]);
    }

    #[test]
    fn hyperlinks_survive_a_drawing() {
        let mut m = Mirror::new(40, 10);
        m.feed(b"see \x1b]8;;https://example.com/\x1b\\the docs\x1b]8;;\x1b\\ now\r\n");
        let d = String::from_utf8(m.draw()).unwrap();
        assert!(d.contains("https://example.com/\x1b\\the docs\x1b]8;;\x1b\\ now"), "{d:?}");
        assert_eq!(redrawn(&m).draw(), m.draw());
    }

    #[test]
    fn narrowing_keeps_lines_on_screen_when_there_is_room_below() {
        // A line that wraps when the pane narrows takes a row from the empty space under
        // the prompt, not from the top of the screen (alacritty alone pushes the top row
        // into history, leaving the first half of the line out of sight).
        let mut m = Mirror::new(20, 6);
        m.feed(b"0123456789abcdefgh\r\nprompt> ");
        m.resize(10, 6);
        assert_eq!(m.term.grid().history_size(), 0, "{:?}", screen(&m));
        assert_eq!(screen(&m)[..3], ["0123456789", "abcdefgh", "prompt>"]);
        let cursor = m.term.grid().cursor.point;
        assert_eq!((cursor.line.0, cursor.column.0), (2, 8));
        // Typing lands after the prompt.
        m.feed(b"x");
        assert_eq!(screen(&m)[2], "prompt> x");
    }

    #[test]
    fn narrowing_a_full_screen_still_scrolls_into_history() {
        let mut m = Mirror::new(20, 3);
        m.feed(b"0123456789abcdefgh\r\nline two\r\nprompt> ");
        m.resize(10, 3);
        assert_eq!(m.term.grid().history_size(), 1);
        assert_eq!(screen(&m), ["0123456789", "abcdefgh", "line two", "prompt>"]);
    }

    #[test]
    fn answers_queries() {
        let mut m = Mirror::new(20, 4);
        m.feed(b"ab\x1b[6n\x1b[0c");
        let r = String::from_utf8(m.take_replies()).unwrap();
        assert!(r.starts_with("\x1b[1;3R"), "{r:?}");
        assert!(r.contains("\x1b[?6"), "{r:?}");
        assert!(m.take_replies().is_empty());
    }

    #[test]
    fn a_drawing_reads_back_as_the_screen_it_was_made_from() {
        let mut m = Mirror::new(20, 4);
        m.feed(b"one\r\ntwo\r\n\x1b[31mred\x1b[0m three\r\nfour\r\nfive $ ");
        let copy = redrawn(&m);
        assert_eq!(screen(&copy), screen(&m));
        assert_eq!(copy.term.grid().cursor.point, m.term.grid().cursor.point);
        // Colour survives.
        let red = |m: &Mirror| {
            let grid = m.term.grid();
            let history = grid.history_size() as i32;
            (-history..grid.screen_lines() as i32)
                .flat_map(|l| (0..grid.columns()).map(move |c| (l, c)))
                .find(|&(l, c)| {
                    grid[Line(l)][Column(c)].c == 'r' && grid[Line(l)][Column(c + 1)].c == 'e'
                })
                .map(|(l, c)| grid[Line(l)][Column(c)].fg)
        };
        assert_eq!(red(&copy), Some(Color::Named(NamedColor::Red)));
    }

    #[test]
    fn a_line_longer_than_the_pane_stays_one_line() {
        let mut m = Mirror::new(10, 3);
        m.feed(b"abcdefghijklmno\r\n$ ");
        let copy = redrawn(&m);
        assert_eq!(screen(&copy), screen(&m));
        let grid = copy.term.grid();
        let first = grid.history_size() as i32;
        let wrapped = (-first..grid.screen_lines() as i32)
            .any(|l| grid[Line(l)][Column(9)].flags.contains(Flags::WRAPLINE));
        assert!(wrapped, "the long line is still marked as wrapping");
    }

    #[test]
    fn a_full_screen_program_is_drawn_on_the_alternate_screen() {
        let mut m = Mirror::new(20, 4);
        m.feed(b"$ less\r\n\x1b[?1049h\x1b[2J\x1b[1;1Hpage one\x1b[4;1H:");
        let copy = redrawn(&m);
        assert!(copy.alt());
        assert_eq!(screen(&copy), screen(&m));
        assert_eq!(copy.term.grid().cursor.point, m.term.grid().cursor.point);
    }

    #[test]
    fn leaving_a_full_screen_program_is_told() {
        let mut m = Mirror::new(20, 4);
        assert!(!m.feed(b"\x1b[?1049hhi"));
        assert!(m.feed(b"\x1b[?1049l$ "));
    }

    #[test]
    fn wide_characters_take_their_two_cells_once() {
        let mut m = Mirror::new(10, 2);
        m.feed("你好 ok".as_bytes());
        let copy = redrawn(&m);
        assert_eq!(screen(&copy), screen(&m));
    }
}
