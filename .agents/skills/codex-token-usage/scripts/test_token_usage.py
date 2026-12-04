import io
import json
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import token_usage


def usage(units):
    return {
        "input_tokens": 8 * units,
        "cached_input_tokens": 4 * units,
        "output_tokens": 2 * units,
        "reasoning_output_tokens": units,
        "total_tokens": 10 * units,
    }


def token_event(day, total, last=None):
    info = {"total_token_usage": usage(total)}
    if last is not None:
        info["last_token_usage"] = usage(last)
    return {
        "timestamp": f"2026-12-{day:02d}T12:00:00Z",
        "type": "event_msg",
        "payload": {"type": "token_count", "info": info},
    }


class TokenUsageTest(unittest.TestCase):
    def setUp(self):
        home = TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.home = Path(home.name)
        self.repo = self.home / "repo"
        self.other = self.home / "other"
        self.roots = (token_usage.path_key(str(self.repo)),)

    def write_session(self, directory, name, thread, cwd, events, parent=None, continuation=False):
        path = self.home / directory / f"rollout-{name}.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        meta = {"id": thread, "cwd": str(cwd), "source": "cli"}
        if parent:
            meta["source"] = {"subagent": {"thread_spawn": {"parent_thread_id": parent}}}
        if continuation:
            meta["history_base"] = {"type": "predecessor"}
        records = [{"type": "session_meta", "payload": meta}, *events]
        path.write_text("\n".join(json.dumps(record) for record in records), encoding="utf-8")
        return path

    def test_thread_report_includes_spawned_agents_from_both_directories(self):
        self.write_session("sessions/2026/12/01", "root", "root", self.repo, [token_event(1, 1)])
        self.write_session(
            "archived_sessions", "child", "child", self.other, [token_event(1, 2)], parent="root"
        )
        self.write_session(
            "sessions/2026/12/01", "grandchild", "grandchild", self.other,
            [token_event(1, 3)], parent="child"
        )
        self.write_session("sessions/2026/12/01", "unrelated", "unrelated", self.repo, [token_event(1, 5)])

        output = io.StringIO()
        with (
            patch.dict("os.environ", {"CODEX_HOME": str(self.home)}),
            patch("sys.argv", ["token_usage.py", "--thread", "root"]),
            patch.object(token_usage, "worktree_roots", return_value=self.roots),
            redirect_stdout(output),
        ):
            token_usage.main()

        self.assertEqual(json.loads(output.getvalue()), {"threads": 3, "skipped_logs": 0, **usage(6)})

    def test_date_range_and_continuation_deduplicate_descendant_usage(self):
        root = self.write_session("sessions", "root", "root", self.repo, [token_event(1, 10)])
        child = self.write_session(
            "archived_sessions", "child", "child", self.other,
            [token_event(1, 2), token_event(2, 5, 3), token_event(4, 12, 7)], parent="root"
        )
        continuation = self.write_session(
            "sessions", "continued", "child", self.other, [token_event(2, 5, 3), token_event(3, 7, 2)],
            continuation=True
        )
        grandchild = self.write_session(
            "sessions", "grandchild", "grandchild", self.other, [token_event(3, 4)], parent="child"
        )
        since = token_usage.parse_time("2026-12-02T12:00:00Z")
        until = token_usage.parse_time("2026-12-04T12:00:00Z")
        paths = [grandchild, continuation, child, root]

        for order in (iter(paths), reversed(paths)):
            self.assertEqual(
                token_usage.collect_usage(order, self.roots, since, until, "root"),
                {"threads": 2, "skipped_logs": 0, **usage(9)},
            )

    def test_project_membership_still_applies_to_requested_root_and_default_report(self):
        root = self.write_session("sessions", "root", "root", self.other, [token_event(1, 1)])
        child = self.write_session(
            "sessions", "child", "child", self.repo, [token_event(1, 2)], parent="root"
        )
        paths = [root, child]

        self.assertEqual(
            token_usage.collect_usage(paths, self.roots, None, None, "root"),
            {"threads": 0, "skipped_logs": 0, **usage(0)},
        )
        self.assertEqual(
            token_usage.collect_usage(paths, self.roots, None, None, None),
            {"threads": 1, "skipped_logs": 0, **usage(2)},
        )
