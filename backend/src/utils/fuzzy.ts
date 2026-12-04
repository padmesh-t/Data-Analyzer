/**
 * Fuzzy string matching equivalent to Python's difflib.get_close_matches (SequenceMatcher ratio).
 */
function sequenceMatcherRatio(a: string, b: string): number {
  if (!a && !b) return 1.0;
  if (!a || !b) return 0.0;
  if (a === b) return 1.0;

  // Compute LCS length / matching blocks approximation via DP
  const m = a.length;
  const n = b.length;
  const dp = new Uint16Array((m + 1) * (n + 1));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (a[i - 1] === b[j - 1]) {
        dp[i * (n + 1) + j] = dp[(i - 1) * (n + 1) + (j - 1)] + 1;
      } else {
        const up = dp[(i - 1) * (n + 1) + j];
        const left = dp[i * (n + 1) + (j - 1)];
        dp[i * (n + 1) + j] = up > left ? up : left;
      }
    }
  }
  const matches = dp[m * (n + 1) + n];
  return (2.0 * matches) / (m + n);
}

export function getCloseMatches(
  word: string,
  possibilities: Iterable<string>,
  n = 3,
  cutoff = 0.6
): string[] {
  const scored: Array<{ candidate: string; score: number }> = [];
  for (const candidate of possibilities) {
    const score = sequenceMatcherRatio(word, candidate);
    if (score >= cutoff) {
      scored.push({ candidate, score });
    }
  }
  scored.sort((x, y) => y.score - x.score);
  return scored.slice(0, Math.max(0, n)).map((s) => s.candidate);
}
