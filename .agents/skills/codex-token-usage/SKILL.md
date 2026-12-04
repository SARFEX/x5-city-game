---
name: codex-token-usage
description: Report Codex tokens used by the x5-city-game repository from local Codex logs. Use when asked for token consumption, cached input, or usage by this project, chat, or date range.
---

Run from the repository root:

```powershell
python .agents/skills/codex-token-usage/scripts/token_usage.py
```

By default the report covers all available local history, including archived chats, subagents and registered Git worktrees. For a date range, pass `--since` (inclusive) and `--until` (exclusive) as ISO dates or timestamps. Dates without an offset use the machine's time zone. For the current chat, pass `--thread $env:CODEX_THREAD_ID` if that variable is available.

Report `total_tokens`, `input_tokens`, `cached_input_tokens`, `output_tokens`, and the number of chats with recorded usage. Cached input is included in input tokens. Reasoning tokens are already included in output in current Codex logs. Explain any missing local history or skipped logs when relevant. Treat the results as Codex token counts and keep subscription limits and billing separate.
