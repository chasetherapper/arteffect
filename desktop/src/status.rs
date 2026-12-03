//! Agent status beyond the sidebar (D49): desktop notifications while the window is in the
//! background, and the tray's list of shells that need the person.
//!
//! The source is the session daemon's per-pane agent state (D44), polled once a second on a
//! thread of its own while the workbench is on. Polling never starts the daemon: with none
//! running there is nothing to report. The rules follow tty7's (`src/terminal/view.rs` at
//! 5cc39fd): only hook-reported states (`rich`) notify; a pane that starts waiting on the
//! person says so with the agent's message; a finished turn (one the agent reported, after
//! it worked) says how long it took, held back for a moment so a turn that ends only for the
//! next to start at once (a queued message, a Stop hook sending it back) says nothing.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use tty7_core::core::cli_agent::{AgentStatus, CLIAgent};
use tty7_core::daemon::control::PaneAgentState;

/// How long a finished turn must stay finished before it is announced (tty7's AGENT_DONE_SETTLE).
pub const DONE_SETTLE: Duration = Duration::from_millis(1500);

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Notice {
    /// The agent in `pane` waits on the person: a permission or a question.
    Waiting { pane: u64, agent: Option<CLIAgent>, message: Option<String> },
    /// It finished a turn, after `secs` of work when this app saw it start.
    Finished { pane: u64, agent: Option<CLIAgent>, secs: Option<u64> },
}

impl Notice {
    pub fn pane(&self) -> u64 {
        match self {
            Notice::Waiting { pane, .. } | Notice::Finished { pane, .. } => *pane,
        }
    }
}

struct Seen {
    status: AgentStatus,
    since: Option<u64>,
    turns: u64,
    /// When this app saw its current turn start.
    working_since: Option<Instant>,
}

/// Turns the daemon's snapshots into notices: only changes, never what was already so
/// when the app first looked.
#[derive(Default)]
pub struct Tracker {
    panes: HashMap<u64, Seen>,
    /// Finishes waiting out DONE_SETTLE: (due, the turn count it was for, the notice).
    pending: HashMap<u64, (Instant, u64, Notice)>,
    started: bool,
}

impl Tracker {
    pub fn update(&mut self, states: &[PaneAgentState], now: Instant) -> Vec<Notice> {
        let mut out = Vec::new();
        let first = !self.started;
        self.started = true;
        let mut next = HashMap::new();
        for s in states {
            let st = &s.state;
            let prev = self.panes.remove(&s.pane_id);
            let working_since = match (&prev, st.status) {
                (Some(p), AgentStatus::Working) if p.status == AgentStatus::Working => p.working_since,
                (_, AgentStatus::Working) => Some(now),
                (Some(p), _) => p.working_since,
                (None, _) => None,
            };
            if !first && st.rich {
                let was = prev.as_ref().map(|p| p.status);
                let new_wait = st.status == AgentStatus::Waiting && (was != Some(AgentStatus::Waiting) || prev.as_ref().is_some_and(|p| p.since != st.since_ms));
                if new_wait {
                    out.push(Notice::Waiting { pane: s.pane_id, agent: s.agent, message: st.message.clone().filter(|m| !m.trim().is_empty()) });
                }
                // After work it saw, or a turn so short the poll never saw it working.
                let finished = st.status == AgentStatus::Done
                    && !st.inferred
                    && prev.as_ref().is_some_and(|p| matches!(p.status, AgentStatus::Working | AgentStatus::Waiting) || st.turns > p.turns);
                if finished {
                    let secs = working_since.map(|t| now.saturating_duration_since(t).as_secs());
                    self.pending.insert(s.pane_id, (now + DONE_SETTLE, st.turns, Notice::Finished { pane: s.pane_id, agent: s.agent, secs }));
                }
            }
            let working_since = if st.status == AgentStatus::Done { None } else { working_since };
            next.insert(s.pane_id, Seen { status: st.status, since: st.since_ms, turns: st.turns, working_since });
        }
        self.panes = next;
        // A held finish is told once it has settled, and dropped if its pane moved on.
        let panes = &self.panes;
        self.pending.retain(|pane, (due, turns, notice)| {
            let still = panes.get(pane).is_some_and(|p| p.status == AgentStatus::Done && p.turns == *turns);
            if still && now >= *due {
                out.push(notice.clone());
                return false;
            }
            still
        });
        out
    }

    /// The panes whose agent waits on the person now, longest first.
    pub fn waiting(&self) -> Vec<u64> {
        let mut w: Vec<_> = self.panes.iter().filter(|(_, s)| s.status == AgentStatus::Waiting).map(|(p, s)| (s.since.unwrap_or(0), *p)).collect();
        w.sort();
        w.into_iter().map(|(_, p)| p).collect()
    }

    /// Whether `pane`'s agent still is where `notice` found it (a jump to it is still useful).
    pub fn still(&self, notice: &Notice) -> bool {
        let want = match notice {
            Notice::Waiting { .. } => AgentStatus::Waiting,
            Notice::Finished { .. } => AgentStatus::Done,
        };
        self.panes.get(&notice.pane()).is_some_and(|s| s.status == want)
    }
}

/// The notification's title and body.
pub fn text(n: &Notice, place: Option<&str>) -> (String, String) {
    let name = |a: &Option<CLIAgent>| a.map(|a| a.display_name()).unwrap_or("Agent");
    let at = place.map(|p| format!(" · {p}")).unwrap_or_default();
    match n {
        Notice::Waiting { agent, message, .. } => (format!("{} needs you{at}", name(agent)), message.clone().unwrap_or_else(|| "Waiting for your input".into())),
        Notice::Finished { agent, secs, .. } => (
            format!("{} finished{at}", name(agent)),
            match secs {
                Some(s) => format!("Finished after {}", duration(*s)),
                None => "Turn finished".into(),
            },
        ),
    }
}

fn duration(s: u64) -> String {
    match s {
        0..=59 => format!("{s}s"),
        60..=3599 => format!("{}m {}s", s / 60, s % 60),
        _ => format!("{}h {}m", s / 3600, (s % 3600) / 60),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tty7_core::core::cli_agent::AgentSessionState;

    fn st(pane: u64, status: AgentStatus, turns: u64, since: u64) -> PaneAgentState {
        PaneAgentState {
            pane_id: pane,
            agent: Some(CLIAgent::Codex),
            state: AgentSessionState { status, turns, since_ms: Some(since), rich: true, message: Some("Allow Bash?".into()), ..Default::default() },
        }
    }

    #[test]
    fn says_what_changed_never_what_was_already_so() {
        let mut t = Tracker::default();
        let t0 = Instant::now();
        // Already waiting when the app first looks: no notice.
        assert_eq!(t.update(&[st(1, AgentStatus::Waiting, 0, 1), st(2, AgentStatus::Idle, 0, 1)], t0), vec![]);
        assert_eq!(t.waiting(), vec![1]);
        // Pane 2 starts working, then waits.
        assert_eq!(t.update(&[st(1, AgentStatus::Waiting, 0, 1), st(2, AgentStatus::Working, 0, 2)], t0), vec![]);
        let n = t.update(&[st(1, AgentStatus::Waiting, 0, 1), st(2, AgentStatus::Waiting, 0, 3)], t0);
        assert_eq!(n, vec![Notice::Waiting { pane: 2, agent: Some(CLIAgent::Codex), message: Some("Allow Bash?".into()) }]);
        // Still waiting on the same thing: nothing new. A second question (a new since): again.
        assert_eq!(t.update(&[st(2, AgentStatus::Waiting, 0, 3)], t0), vec![]);
        assert_eq!(t.update(&[st(2, AgentStatus::Waiting, 0, 4)], t0).len(), 1);
    }

    #[test]
    fn a_finish_settles_first_and_says_how_long() {
        let mut t = Tracker::default();
        let t0 = Instant::now();
        t.update(&[st(1, AgentStatus::Idle, 0, 1)], t0);
        t.update(&[st(1, AgentStatus::Working, 0, 2)], t0);
        let t1 = t0 + Duration::from_secs(42);
        assert_eq!(t.update(&[st(1, AgentStatus::Done, 1, 3)], t1), vec![], "held back");
        let n = t.update(&[st(1, AgentStatus::Done, 1, 3)], t1 + DONE_SETTLE);
        assert_eq!(n, vec![Notice::Finished { pane: 1, agent: Some(CLIAgent::Codex), secs: Some(42) }]);
        assert_eq!(text(&n[0], Some("arteffect")), ("Codex finished · arteffect".into(), "Finished after 42s".into()));
        // Done and straight back to work (a queued message): never told.
        t.update(&[st(1, AgentStatus::Working, 1, 4)], t1);
        t.update(&[st(1, AgentStatus::Done, 2, 5)], t1);
        assert_eq!(t.update(&[st(1, AgentStatus::Working, 2, 6)], t1 + DONE_SETTLE * 2), vec![]);
    }

    #[test]
    fn guesses_and_unhooked_agents_stay_quiet() {
        let mut t = Tracker::default();
        let t0 = Instant::now();
        let mut s = st(1, AgentStatus::Working, 0, 1);
        t.update(&[s.clone()], t0);
        // A finish tty7 concluded itself (an interrupt), not one the agent reported.
        s.state.status = AgentStatus::Done;
        s.state.turns = 1;
        s.state.inferred = true;
        t.update(&[s.clone()], t0);
        assert_eq!(t.update(&[s.clone()], t0 + DONE_SETTLE), vec![]);
        // No hooks (rich false): the state came from the program's own notification.
        let mut u = st(2, AgentStatus::Idle, 0, 1);
        u.state.rich = false;
        t.update(&[u.clone()], t0);
        u.state.status = AgentStatus::Waiting;
        assert_eq!(t.update(&[u], t0), vec![]);
    }
}
