//! What arteffect reads from an agent's status hook before it is reported: whether it belongs
//! to the shell's own conversation, and what a permission request asks, in words.
//!
//! The report itself is tty7-core's (`agent_hooks::run_agent_hook_with`); this only looks at
//! the JSON the agent wrote on the hook's stdin.

use serde_json::Value;

/// A hook from a thread that is not the shell's own conversation: a sub-agent's (Codex and
/// Claude Code name it in `agent_id` / `agent_type`). Its turns start and stop on their own
/// and would be read as the shell's.
pub fn from_another_thread(payload: &Value) -> bool {
    ["agent_id", "agent_type"]
        .iter()
        .any(|k| payload.get(k).and_then(Value::as_str).is_some_and(|v| !v.is_empty()))
}

/// Whether a hook is left out of the shell's state: another thread's turn or session starting
/// or ending. Its permission requests and tool reports still count: a sub-agent that asks the
/// person something is the shell needing them.
pub fn not_the_shells(event: &str, payload: &Value) -> bool {
    matches!(event, "prompt-submit" | "stop" | "session-start" | "session-end") && from_another_thread(payload)
}

/// The command a permission request is about, as the agent would run it in a shell.
/// `tool_input.cmd` (Codex) or `tool_input.command` (Claude Code), a string or an argv; a
/// `sh -c <line>` argv gives the line.
pub fn asked_command(payload: &Value) -> Option<String> {
    let input = payload.get("tool_input")?;
    let cmd = input.get("cmd").or_else(|| input.get("command"))?;
    if let Some(line) = cmd.as_str() {
        return Some(line.trim().to_string()).filter(|l| !l.is_empty());
    }
    let argv: Vec<&str> = cmd.as_array()?.iter().map(Value::as_str).collect::<Option<_>>()?;
    match argv.as_slice() {
        [shell, flag, line] if is_shell(shell) && flag.starts_with('-') && flag.ends_with('c') => Some(line.trim().to_string()),
        [] => None,
        words => Some(words.join(" ")),
    }
}

fn is_shell(program: &str) -> bool {
    matches!(program.rsplit('/').next().unwrap_or(program), "sh" | "bash" | "zsh" | "dash")
}

/// What a permission request asks, for the shell's "Needs you": None when the hook already
/// carries the agent's own words (`message`), else the command and the agent's reason for it,
/// else the tool's name.
pub fn asked_in_words(payload: &Value) -> Option<String> {
    if payload.get("message").and_then(Value::as_str).is_some_and(|m| !m.is_empty()) {
        return None;
    }
    let input = payload.get("tool_input");
    let reason = input
        .and_then(|i| i.get("justification").or_else(|| i.get("description")))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|r| !r.is_empty());
    match (asked_command(payload), reason) {
        (Some(cmd), Some(reason)) => Some(format!("Run `{cmd}`? {reason}")),
        (Some(cmd), None) => Some(format!("Run `{cmd}`?")),
        (None, Some(reason)) => Some(reason.to_string()),
        (None, None) => payload
            .get("tool_name")
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
            .map(|t| format!("Allow {t}?")),
    }
}

/// The hook's stdin as it goes on to the report: a permission request that says nothing in
/// words gets its question added as `message`. Anything else, and anything that is not a JSON
/// object, is passed on as it came.
pub fn with_question(event: &str, input: String) -> String {
    if event != "permission-request" {
        return input;
    }
    let Ok(mut payload) = serde_json::from_str::<Value>(&input) else {
        return input;
    };
    let Some(words) = asked_in_words(&payload) else {
        return input;
    };
    match payload.as_object_mut() {
        Some(fields) => {
            fields.insert("message".into(), Value::String(words));
            payload.to_string()
        }
        None => input,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_sub_agents_hooks_are_not_the_shells() {
        assert!(from_another_thread(&json!({"agent_id": "a1", "session_id": "s"})));
        assert!(from_another_thread(&json!({"agent_type": "memory"})));
        assert!(!from_another_thread(&json!({"agent_id": null, "agent_type": "", "session_id": "s"})));
        assert!(!from_another_thread(&json!({})));
        let sub = json!({"agent_type": "memory"});
        assert!(not_the_shells("prompt-submit", &sub));
        assert!(not_the_shells("stop", &sub));
        assert!(!not_the_shells("permission-request", &sub));
        assert!(!not_the_shells("tool-complete", &sub));
        assert!(!not_the_shells("prompt-submit", &json!({"session_id": "s"})));
    }

    #[test]
    fn a_permission_request_is_put_in_words() {
        let codex = json!({"tool_name": "exec_command", "tool_input": {"cmd": "arteffect feedback check", "justification": "May I run the feedback check outside the sandbox?"}});
        assert_eq!(asked_in_words(&codex).as_deref(), Some("Run `arteffect feedback check`? May I run the feedback check outside the sandbox?"));
        let claude = json!({"tool_name": "Bash", "tool_input": {"command": "cargo test"}});
        assert_eq!(asked_in_words(&claude).as_deref(), Some("Run `cargo test`?"));
        assert_eq!(asked_in_words(&json!({"tool_input": {"command": ["bash", "-lc", "ls -la"]}})).as_deref(), Some("Run `ls -la`?"));
        assert_eq!(asked_in_words(&json!({"tool_name": "apply_patch", "tool_input": {}})).as_deref(), Some("Allow apply_patch?"));
        // The agent's own words win.
        assert_eq!(asked_in_words(&json!({"message": "Claude needs your permission", "tool_input": {"command": "ls"}})), None);
        assert_eq!(asked_in_words(&json!({})), None);
    }

    #[test]
    fn the_question_rides_along_only_on_a_permission_request() {
        let ask = json!({"session_id": "s", "tool_input": {"cmd": "git push"}}).to_string();
        let out: Value = serde_json::from_str(&with_question("permission-request", ask.clone())).unwrap();
        assert_eq!(out["message"], "Run `git push`?");
        assert_eq!(out["session_id"], "s");
        assert_eq!(with_question("tool-start", ask.clone()), ask);
        assert_eq!(with_question("permission-request", "not json".into()), "not json");
    }
}
