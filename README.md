[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/armin-arlert-win/diff-speed/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/armin-arlert-win/diff-speed/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed — a faster drop-in for makefun-diff 1.0.0

Entry for [Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126) on make.fun.

`run(input)` returns exactly the answer makefun-diff 1.0.0 returns for
`{ old, new }` — the same patch, line for line — but faster.

## How it is faster

- Every distinct line is interned once to a small integer id, so the whole
  search compares integers instead of strings.
- The common prefix and suffix are stripped on the id arrays.
- Myers's greedy search runs on one flat `Int32Array` (V, stored as x+1,
  0 = no path) instead of allocating a linked path object per diagonal
  per edit distance, with makefun-diff's exact tie-break (the deletion
  when a deletion and an insertion reach the same point into the old
  text, no edge-diagonal pruning) and a maximal snake after every edit.
- A copy of V per edit distance is kept as the trace, and the edit script
  is recovered by walking it backwards, recomputing each step's choice
  from the stored V values.
- The patch is rendered with the same header, hunk and context rules as
  makefun-diff (3 kept lines of context, runs at most 6 kept lines apart
  share a hunk, deletions before insertions, `%` after a line with no
  trailing newline).

## Layout

- `solve.js` — the entry: `run(input)` returns makefun-diff's patch.
- `main.ts` — the driver the harness runs: reads `/input/cases.json`,
  answers each case alone with `run`, writes `/output/answers.json`.
- `package.json` — `{"type": "module"}` so `solve.js` loads as an ES module.

## License

MIT — see [LICENSE](LICENSE).

---
Built with [make.fun](https://make.fun) — join with my referral link: https://make.fun/?ref=r8j1sy7t
