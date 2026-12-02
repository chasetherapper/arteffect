//! Follows the viewer's live event stream (`/api/events`) and turns it into
//! things the desktop shell shows: who is connected, and agent replies or new
//! exhibits worth a notification.

use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::time::Duration;

#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct Agent {
    pub agent: String,
    pub repo: Option<String>,
    /// The workbench shell it runs in, if any.
    #[serde(default)]
    pub pane: Option<u64>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Alert {
    /// An agent wrote in a comment thread.
    Reply { exhibit: String, exhibit_name: String, agent: String, body: String },
    /// An exhibit appeared that was not there before.
    NewExhibit { exhibit: String, exhibit_name: String },
}

pub enum Event {
    Presence(Vec<Agent>),
    Alert(Alert),
}

#[derive(Debug, Deserialize)]
struct Summary {
    id: String,
    name: String,
}

#[derive(Debug, Deserialize)]
struct Author {
    kind: String,
    name: String,
}

#[derive(Debug, Deserialize)]
struct Message {
    id: String,
    author: Author,
    body: String,
}

#[derive(Debug, Deserialize)]
struct Thread {
    messages: Vec<Message>,
}

/// Remembers what has been seen so only new things raise alerts. The first
/// look at the store only records; nothing that was already there alerts.
#[derive(Default)]
pub struct Tracker {
    primed: bool,
    exhibits: HashMap<String, String>,
    messages: HashSet<String>,
}

impl Tracker {
    fn exhibits(&mut self, list: Vec<Summary>) -> Vec<Alert> {
        let mut out = Vec::new();
        for s in list {
            if self.exhibits.insert(s.id.clone(), s.name.clone()).is_none() && self.primed {
                out.push(Alert::NewExhibit { exhibit: s.id, exhibit_name: s.name });
            }
        }
        out
    }

    fn comments(&mut self, exhibit: &str, threads: Vec<Thread>) -> Vec<Alert> {
        let name = self.exhibits.get(exhibit).cloned().unwrap_or_else(|| exhibit.to_string());
        let mut out = Vec::new();
        for m in threads.into_iter().flat_map(|t| t.messages) {
            if self.messages.insert(m.id) && self.primed && m.author.kind == "agent" {
                out.push(Alert::Reply { exhibit: exhibit.into(), exhibit_name: name.clone(), agent: m.author.name, body: m.body });
            }
        }
        out
    }
}

struct Api {
    base: String,
    agent: ureq::Agent,
}

impl Api {
    fn get(&self, path: &str) -> Result<serde_json::Value, ureq::Error> {
        self.agent.get(&format!("{}{path}", self.base)).call()?.body_mut().read_json()
    }

    fn list(&self) -> Result<Vec<Summary>, ureq::Error> {
        let v = self.get("/api/exhibits")?;
        Ok(serde_json::from_value(v["exhibits"].clone()).unwrap_or_default())
    }

    fn threads(&self, id: &str) -> Result<Vec<Thread>, ureq::Error> {
        let v = self.get(&format!("/api/exhibits/{id}"))?;
        Ok(serde_json::from_value(v["comments"].clone()).unwrap_or_default())
    }

    /// Re-reads the given exhibits (all of them when `ids` is empty).
    fn refresh(&self, t: &mut Tracker, ids: &[String]) -> Vec<Alert> {
        let mut alerts = Vec::new();
        let ids: Vec<String> = if ids.is_empty() || ids.iter().any(|i| !t.exhibits.contains_key(i)) {
            match self.list() {
                Ok(list) => {
                    let all: Vec<String> = list.iter().map(|s| s.id.clone()).collect();
                    alerts.extend(t.exhibits(list));
                    if ids.is_empty() { all } else { ids.to_vec() }
                }
                Err(_) => ids.to_vec(),
            }
        } else {
            ids.to_vec()
        };
        for id in ids {
            if let Ok(threads) = self.threads(&id) {
                alerts.extend(t.comments(&id, threads));
            }
        }
        alerts
    }
}

/// Runs forever on its own thread, reconnecting when the stream drops.
pub fn run(base: String, mut emit: impl FnMut(Event) + Send + 'static) {
    std::thread::spawn(move || {
        let api = Api {
            base: base.clone(),
            agent: ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(10))).build().new_agent(),
        };
        // The event stream stays open, so it gets an agent without a global timeout.
        let stream_agent = ureq::Agent::config_builder().build().new_agent();
        let mut tracker = Tracker::default();
        loop {
            // Catch up on anything missed while disconnected, then start alerting.
            for a in api.refresh(&mut tracker, &[]) {
                emit(Event::Alert(a));
            }
            tracker.primed = true;
            if let Ok(res) = stream_agent.get(&format!("{base}/api/events")).call() {
                let reader = BufReader::new(res.into_body().into_reader());
                let mut event = String::new();
                for line in reader.lines() {
                    let Ok(line) = line else { break };
                    if let Some(e) = line.strip_prefix("event: ") {
                        event = e.to_string();
                    } else if let Some(data) = line.strip_prefix("data: ") {
                        let v: serde_json::Value = serde_json::from_str(data).unwrap_or_default();
                        match event.as_str() {
                            "presence" => {
                                let agents = serde_json::from_value(v["agents"].clone()).unwrap_or_default();
                                emit(Event::Presence(agents));
                            }
                            "changed" => {
                                let ids: Vec<String> = serde_json::from_value(v["ids"].clone()).unwrap_or_default();
                                for a in api.refresh(&mut tracker, &ids) {
                                    emit(Event::Alert(a));
                                }
                            }
                            _ => {}
                        }
                    } else if line.is_empty() {
                        event.clear();
                    }
                }
            }
            emit(Event::Presence(Vec::new()));
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn thread(msgs: &[(&str, &str, &str)]) -> Thread {
        Thread {
            messages: msgs
                .iter()
                .map(|(id, kind, body)| Message { id: id.to_string(), author: Author { kind: kind.to_string(), name: "claude-code".into() }, body: body.to_string() })
                .collect(),
        }
    }

    fn summary(id: &str) -> Summary {
        Summary { id: id.into(), name: format!("{id} name") }
    }

    #[test]
    fn first_look_only_records() {
        let mut t = Tracker::default();
        assert!(t.exhibits(vec![summary("a")]).is_empty());
        assert!(t.comments("a", vec![thread(&[("1", "person", "hi"), ("2", "agent", "done")])]).is_empty());
    }

    #[test]
    fn alerts_on_new_agent_replies_and_exhibits_only() {
        let mut t = Tracker::default();
        t.exhibits(vec![summary("a")]);
        t.comments("a", vec![thread(&[("1", "person", "hi")])]);
        t.primed = true;
        let alerts = t.comments("a", vec![thread(&[("1", "person", "hi"), ("2", "agent", "fixed"), ("3", "person", "thanks")])]);
        assert_eq!(alerts, vec![Alert::Reply { exhibit: "a".into(), exhibit_name: "a name".into(), agent: "claude-code".into(), body: "fixed".into() }]);
        // Seen once, never again.
        assert!(t.comments("a", vec![thread(&[("2", "agent", "fixed")])]).is_empty());
        assert_eq!(t.exhibits(vec![summary("a"), summary("b")]), vec![Alert::NewExhibit { exhibit: "b".into(), exhibit_name: "b name".into() }]);
    }
}
