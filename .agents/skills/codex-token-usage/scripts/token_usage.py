"""Summarize locally recorded Codex token use for this Git repository."""

import argparse
from dataclasses import dataclass
from datetime import datetime
import json
import os
from pathlib import Path
import subprocess
from typing import Optional


REPO_ROOT = Path(__file__).resolve().parents[4]
FIELDS = (
    "input_tokens",
    "cached_input_tokens",
    "output_tokens",
    "reasoning_output_tokens",
    "total_tokens",
)


@dataclass(frozen=True)
class SessionLog:
    path: Path
    thread: str
    parent: Optional[str]
    in_repo: bool
    continues_history: bool


def path_key(path):
    return os.path.normcase(os.path.normpath(path.removeprefix("\\\\?\\")))


def worktree_roots():
    listing = subprocess.check_output(
        ["git", "worktree", "list", "--porcelain", "-z"], cwd=REPO_ROOT
    ).decode("utf-8")
    return tuple(
        path_key(record.removeprefix("worktree "))
        for record in listing.split("\0")
        if record.startswith("worktree ")
    )


def parse_time(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone()


def read_record(line):
    try:
        return json.loads(line)
    except ValueError:
        # Codex may still be writing the final line of an active chat.
        return {}


def spawn_parent(meta):
    source = meta.get("source")
    subagent = source.get("subagent") if isinstance(source, dict) else None
    spawn = subagent.get("thread_spawn") if isinstance(subagent, dict) else None
    return spawn.get("parent_thread_id") if isinstance(spawn, dict) else None


def index_sessions(logs, roots):
    sessions = []
    skipped = 0
    for path in logs:
        try:
            with path.open("rb") as log:
                first = read_record(log.readline())
        except OSError:
            skipped += 1
            continue
        if first.get("type") != "session_meta":
            skipped += 1
            continue

        meta = first["payload"]
        thread = meta.get("id")
        if not thread:
            continue
        cwd = path_key(meta.get("cwd") or "")
        in_repo = any(cwd == root or cwd.startswith(root + os.sep) for root in roots)
        continues_history = bool(meta.get("history_base"))
        sessions.append(SessionLog(path, thread, spawn_parent(meta), in_repo, continues_history))
    return sessions, skipped


def thread_tree(sessions, root):
    if not any(session.thread == root and session.in_repo for session in sessions):
        return set()

    children = {}
    for session in sessions:
        if session.parent:
            children.setdefault(session.parent, set()).add(session.thread)

    selected = {root}
    pending = [root]
    while pending:
        for child in children.get(pending.pop(), ()):
            if child not in selected:
                selected.add(child)
                pending.append(child)
    return selected


def collect_usage(logs, roots, since, until, thread_filter):
    sessions, skipped = index_sessions(logs, roots)
    if thread_filter:
        selected = thread_tree(sessions, thread_filter)
        relevant = (session for session in sessions if session.thread in selected)
    else:
        relevant = (session for session in sessions if session.in_repo)

    usage = dict.fromkeys(FIELDS, 0)
    threads = set()
    seen = set()
    for session in relevant:
        thread = session.thread
        try:
            with session.path.open("rb") as log:
                log.readline()
                previous = None
                for line in log:
                    if b'"token_count"' not in line:
                        continue
                    event = read_record(line)
                    payload = event.get("payload", {})
                    if event.get("type") != "event_msg" or payload.get("type") != "token_count":
                        continue
                    info = payload.get("info") or {}
                    current = info.get("total_token_usage")
                    if not current or current == previous:
                        continue

                    if previous and current["total_tokens"] >= previous["total_tokens"]:
                        delta = {
                            key: current.get(key, 0) - previous.get(key, 0)
                            for key in FIELDS
                        }
                    elif previous is not None or session.continues_history:
                        # The first snapshot of a continuation already includes its history.
                        delta = info.get("last_token_usage") or {}
                    else:
                        delta = current
                    previous = current
                    stamp = parse_time(event["timestamp"])
                    if (since and stamp < since) or (until and stamp >= until):
                        continue
                    key = (thread, stamp, current["total_tokens"])
                    if key in seen or not delta.get("total_tokens"):
                        continue
                    seen.add(key)
                    threads.add(thread)
                    for field in FIELDS:
                        usage[field] += delta.get(field, 0)
        except OSError:
            skipped += 1

    return {"threads": len(threads), "skipped_logs": skipped, **usage}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--since", type=parse_time, help="inclusive ISO date or timestamp")
    parser.add_argument("--until", type=parse_time, help="exclusive ISO date or timestamp")
    parser.add_argument("--thread", help="report usage for a Codex thread ID and its spawned descendants")
    args = parser.parse_args()
    if args.since and args.until and args.since >= args.until:
        parser.error("--since must be earlier than --until")

    home = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex").expanduser()
    logs = (
        path
        for directory in ("sessions", "archived_sessions")
        for path in (home / directory).rglob("rollout-*.jsonl")
    )
    report = collect_usage(logs, worktree_roots(), args.since, args.until, args.thread)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
