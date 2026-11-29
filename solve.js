// Fast drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff on every input, computed faster:
//  * every distinct line is interned once to a small integer id, so all
//    comparisons inside the search are integer equality tests;
//  * the common prefix / suffix are stripped on the id arrays;
//  * Myers's greedy search runs on one flat Int32Array (V, stored as x+1,
//    0 = no path) instead of allocating a linked path object per diagonal
//    per edit distance, with the exact makefun-diff tie-break (the
//    deletion when a deletion and an insertion reach the same point into
//    the old text, no edge-diagonal pruning) and a maximal snake after
//    every edit;
//  * a copy of V per edit distance is kept as the trace, and the edit
//    script is recovered by walking it backwards, recomputing each step's
//    choice from the stored V values (the snake length of a step is the
//    gap between the stored V and the step's edit point, so no equality
//    walk-back can slip past an edit);
//  * the patch is then rendered with the same header, hunk and context
//    rules as makefun-diff (3 kept lines of context, runs at most 6 kept
//    lines apart share a hunk, deletions before insertions, "%" after a
//    line with no trailing newline).

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

/** Split a text into lines exactly as makefun-diff tokenizes it, and map each line to an interned id. */
function tokenize(text, map, strs) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const hasLast = parts[last] !== '';
  const ids = new Int32Array(last + (hasLast ? 1 : 0));
  for (let i = 0; i < last; i++) {
    const s = parts[i] + '\n';
    let id = map.get(s);
    if (id === undefined) {
      id = strs.length;
      map.set(s, id);
      strs.push(s);
    }
    ids[i] = id;
  }
  if (hasLast) {
    const s = parts[last];
    let id = map.get(s);
    if (id === undefined) {
      id = strs.length;
      map.set(s, id);
      strs.push(s);
    }
    ids[last] = id;
  }
  return ids;
}

/**
 * The edit runs of the middle (prefix/suffix already stripped) as
 * [{ kind, count }] in order, reproducing makefun-diff's Myers search
 * exactly: for d = 1, 2, ... and each diagonal k = -d..d step 2, the
 * furthest x is the deletion's x (V[k-1]+1) when it reaches at least as
 * far into the old text as the insertion's x (V[k+1]), else the
 * insertion's; a candidate is ignored when it would step past the end
 * of its text; then the maximal snake of equal lines follows.
 */
function myersRuns(A, B) {
  const N = A.length;
  const M = B.length;
  if (N === 0 && M === 0) return [];
  const maxD = N + M;
  const off = maxD + 1;
  const vv = new Int32Array(2 * maxD + 3); // vv[off + k] = x + 1, 0 = no path
  const trace = [];

  // d = 0: the snake from (0, 0).
  let x = 0;
  let y = 0;
  while (x < N && y < M && A[x] === B[y]) {
    x++;
    y++;
  }
  vv[off] = x + 1;
  trace.push(vv.slice(off, off + 1));
  if (x >= N && y >= M) return [{ kind: KEEP, count: N }];

  let dFinal = -1;
  let kFinal = 0;
  outer: for (let d = 1; d <= maxD; d++) {
    for (let k = -d; k <= d; k += 2) {
      const idx = off + k;
      const remW = vv[idx - 1];
      const addW = vv[idx + 1];
      const rem = remW - 1;
      const add = addW - 1;
      const canRem = remW !== 0 && rem < N;
      const canAdd = addW !== 0 && add - k <= M;
      if (!canRem && !canAdd) {
        vv[idx] = 0;
        continue;
      }
      const byDel = canRem ? rem + 1 : -2;
      const byIns = canAdd ? add : -2;
      let xx = byDel >= byIns ? byDel : byIns;
      let yy = xx - k;
      while (xx < N && yy < M && A[xx] === B[yy]) {
        xx++;
        yy++;
      }
      vv[idx] = xx + 1;
      if (xx >= N && yy >= M) {
        dFinal = d;
        kFinal = k;
        break outer;
      }
    }
    trace.push(vv.slice(off - d, off + d + 1));
  }
  if (dFinal < 0) throw new Error('diff: the search ended without reaching both ends');
  trace.push(vv.slice(off - dFinal, off + dFinal + 1));

  // Backtrack the trace: for each d, the step's snake length is the gap
  // between the stored V and the step's edit point, and the step's kind
  // is recomputed from V[d-1] with the same tie-break as the forward pass.
  const rev = [];
  let k = kFinal;
  x = N;
  y = M;
  for (let d = dFinal; d >= 1; d--) {
    const cur = trace[d];
    const prev = trace[d - 1];
    const xEnd = cur[k + d] - 1;
    const lo = -(d - 1);
    const hi = d - 1;
    const remW = k - 1 >= lo && k - 1 <= hi ? prev[k - 1 + (d - 1)] : 0;
    const addW = k + 1 >= lo && k + 1 <= hi ? prev[k + 1 + (d - 1)] : 0;
    const rem = remW - 1;
    const add = addW - 1;
    const canRem = remW !== 0 && rem < N;
    const canAdd = addW !== 0 && add - k <= M;
    const byDel = canRem ? rem + 1 : -2;
    const byIns = canAdd ? add : -2;
    const isDel = byDel >= byIns;
    const xEdit = isDel ? byDel : byIns;
    const keeps = xEnd - xEdit;
    if (keeps > 0) rev.push({ kind: KEEP, count: keeps });
    rev.push({ kind: isDel ? DELETE : INSERT, count: 1 });
    if (isDel) {
      x = xEdit - 1;
      y = xEdit - k;
      k = k - 1;
    } else {
      x = xEdit;
      y = xEdit - k - 1;
      k = k + 1;
    }
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });

  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const lastRun = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (lastRun !== undefined && lastRun.kind === r.kind) lastRun.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // Fresh interning per case: nothing is carried from one case to the next.
  const map = new Map();
  const strs = [];
  const a = tokenize(input.old, map, strs);
  const b = tokenize(input.new, map, strs);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  const pushRun = (kind, count) => {
    if (count <= 0) return;
    const lastRun = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (lastRun !== undefined && lastRun.kind === kind) lastRun.count += count;
    else runs.push({ kind, count });
  };
  pushRun(KEEP, prefix);
  for (const r of myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix))) pushRun(r.kind, r.count);
  pushRun(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', strs[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', strs[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', strs[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', strs[a[at]]));
  }
  return out.join('');
}
