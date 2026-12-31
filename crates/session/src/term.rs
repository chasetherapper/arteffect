//! A pane's output on its way to a page (the desktop app's terminal page, or the same page in
//! a browser through `arteffect-session --web`): shared by both, so they draw alike.
//!
//! Messages are one tag byte then a payload:
//! `0` output bytes, `1` size echo (`cols:u16 rows:u16` LE), `2` exited
//! (`code:i32` LE), `3` attached (`pane:u64` LE; the page resets before replay),
//! `4` a fresh drawing from the mirror (reset + history + screen; the page shows its end),
//! `5` the link ended without an exit (text: why), `6` another client took the shell over (D97),
//! `7` a program copied this text (OSC 52), for the clipboard of the computer showing the page.

use std::sync::mpsc;
use std::time::{Duration, Instant};

use tty7_core::client::{DaemonMsg, WinSize};

use crate::mirror::Mirror;

/// Panes the app (or a browser through it) spawns carry this owner, so a relaunch finds them again.
pub const OWNER: &str = "arteffect-desktop";

/// Coalesce output into one message up to this size. Each message is a JS callback plus a
/// fetch (or a WebSocket frame), so fewer, larger ones keep `cat` from drowning the page.
pub const MAX_BATCH: usize = 512 * 1024;

/// Marks the reader's own "connection ended" note in the stream, apart from the daemon's errors.
pub const LINK_LOST: &str = "\u{1}link-lost:";
/// Marks "another client took this shell over" (D97).
pub const TAKEN_OVER_MARK: &str = "\u{1}taken-over";

/// How long the attach replay may stay quiet before it counts as finished.
const REPLAY_SETTLE: Duration = Duration::from_millis(60);
/// How long output must pause before an owed redraw goes out…
const DRAW_SETTLE: Duration = Duration::from_millis(30);
/// …and the longest a redraw waits for that pause.
const DRAW_LIMIT: Duration = Duration::from_millis(250);

/// Pane messages → channel, with the Term mirror in the middle (TTY7-ARCH §2).
///
/// xterm.js can't replay the daemon's ring faithfully (each segment was recorded at the
/// size the pane had then), and it reflows differently from alacritty on resize. So
/// every byte also goes through an alacritty `Term`, and the page gets a fresh drawing
/// of it instead of the raw bytes at three moments: when the attach replay is over,
/// after a size change, and when a full-screen program gives the main screen back.
/// Between those, output passes straight through, coalesced into big messages.
///
/// Output held back from the page can't be answered by xterm.js, so the mirror answers
/// its queries (device attributes, cursor position) through `reply` instead. Without
/// that, fish, which waits for `CSI c` at every prompt, stops reading keys after a resize.
/// Replayed history is not answered: those queries are old.
pub fn forward(orx: mpsc::Receiver<DaemonMsg>, send: impl Fn(Vec<u8>) -> bool, at: WinSize, reply: impl Fn(Vec<u8>) -> bool) {
    let mut mirror = Mirror::new(at.cols, at.rows);
    let mut replaying = true;
    // A redraw is owed since this moment; live output is held back (the mirror has it).
    let mut stale: Option<Instant> = Some(Instant::now());
    let mut batch: Vec<u8> = Vec::with_capacity(64 * 1024);
    let flush = |batch: &mut Vec<u8>| -> bool {
        if batch.len() <= 1 {
            return true;
        }
        send(std::mem::replace(batch, Vec::with_capacity(64 * 1024)))
    };
    let draw = |mirror: &Mirror| -> bool {
        let mut m = vec![4u8];
        m.extend_from_slice(&mirror.draw());
        send(m)
    };
    loop {
        let first = if replaying || stale.is_some() {
            match orx.recv_timeout(if replaying { REPLAY_SETTLE } else { DRAW_SETTLE }) {
                Ok(m) => Some(m),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
            }
        } else {
            match orx.recv() {
                Ok(m) => Some(m),
                Err(_) => return,
            }
        };
        let Some(first) = first else {
            // Quiet: the replay is over, and an owed drawing can go out.
            replaying = false;
            if stale.take().is_some() && !draw(&mirror) {
                return;
            }
            continue;
        };
        let mut next = Some(first);
        while let Some(msg) = next.take() {
            match msg {
                DaemonMsg::Size(s) => {
                    mirror.resize(s.cols, s.rows);
                    stale.get_or_insert_with(Instant::now);
                    if !flush(&mut batch) {
                        return;
                    }
                    let mut m = vec![1u8];
                    m.extend_from_slice(&s.cols.to_le_bytes());
                    m.extend_from_slice(&s.rows.to_le_bytes());
                    send(m);
                }
                DaemonMsg::Snapshot(b) => {
                    mirror.feed(&b);
                    mirror.take_replies();
                    mirror.take_copied(); // An old copy, replayed: leave the clipboard alone.
                    stale.get_or_insert_with(Instant::now);
                }
                DaemonMsg::Output(b) => {
                    replaying = false;
                    if mirror.feed(&b) {
                        stale.get_or_insert_with(Instant::now);
                    }
                    if let Some(text) = mirror.take_copied() {
                        let mut m = vec![7u8];
                        m.extend_from_slice(text.as_bytes());
                        if !send(m) {
                            return;
                        }
                    }
                    let answers = mirror.take_replies();
                    if stale.is_some() && !answers.is_empty() && !reply(answers) {
                        return;
                    }
                    match stale {
                        Some(since) if since.elapsed() >= DRAW_LIMIT => {
                            stale = None;
                            batch.clear();
                            if !draw(&mirror) {
                                return;
                            }
                        }
                        Some(_) => {}
                        None => {
                            if batch.is_empty() {
                                batch.push(0);
                            }
                            batch.extend_from_slice(&b);
                        }
                    }
                }
                DaemonMsg::Error(e) if e == TAKEN_OVER_MARK => {
                    if !flush(&mut batch) {
                        return;
                    }
                    send(vec![6u8]);
                    return;
                }
                DaemonMsg::Error(e) if e.starts_with(LINK_LOST) => {
                    if !flush(&mut batch) {
                        return;
                    }
                    let mut m = vec![5u8];
                    m.extend_from_slice(e[LINK_LOST.len()..].as_bytes());
                    send(m);
                    return;
                }
                DaemonMsg::Exited { code } => {
                    if !flush(&mut batch) {
                        return;
                    }
                    if stale.take().is_some() && !draw(&mirror) {
                        return;
                    }
                    let mut m = vec![2u8];
                    m.extend_from_slice(&code.unwrap_or(-1).to_le_bytes());
                    send(m);
                }
                _ => {}
            }
            if batch.len() < MAX_BATCH {
                next = orx.try_recv().ok();
            }
        }
        if !flush(&mut batch) {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A live copy reaches the page, held-back output or not; one in the replayed history doesn't.
    #[test]
    fn copies_reach_the_page_but_replayed_ones_do_not() {
        let (tx, rx) = mpsc::channel();
        let sent = std::sync::Mutex::new(Vec::new());
        tx.send(DaemonMsg::Snapshot(b"\x1b]52;c;b2xk\x07".to_vec())).unwrap();
        tx.send(DaemonMsg::Output(b"\x1b]52;c;bmV3\x07".to_vec())).unwrap();
        drop(tx);
        forward(rx, |m| { sent.lock().unwrap().push(m); true }, WinSize { cols: 20, rows: 4, cell_w: 0, cell_h: 0 }, |_| true);
        let copies: Vec<_> = sent.into_inner().unwrap().into_iter().filter(|m| m[0] == 7).collect();
        assert_eq!(copies, [b"\x07new".to_vec()]);
    }
}
