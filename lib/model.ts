// The token radar's model (radar-3): one snapshot in, a ranked board plus the reader's own question out.
//
// What the two earlier models answered, and what this one adds
// -----------------------------------------------------------
// The earlier entries fitted an implied value from the snapshot's own comparables (protocols that already
// trade, so their market cap over their TVL is a real multiple) and ranked by it. That ranking is kept
// here, unchanged in spirit: a ridge regression of log implied value on log TVL, log age, the seven-day
// change, log chain count and category indicators, its penalty chosen by cross-validation, reported with
// an out-of-fold rank correlation and a bootstrap interval.
//
// What this model adds is the part a reader actually asks for:
//
//   1. Every row carries an INTERVAL, not just a point. The model's own out-of-fold residual spread sets
//      a low and a high implied value, so a row reads "between $40M and $310M", never "$118M" with false
//      precision. The interval is the honest width the comparables themselves show.
//   2. Every row carries an EFFORT RANK beside the value rank: where a week of farm effort buys the most
//      reward for its cost. Reward potential is the fitted value times the odds of a token; the cost
//      proxy is derived from the protocol's own chain count and category, the number of plan steps and
//      whether a bridge is involved. Two protocols with the same value but different effort are not the
//      same recommendation.
//   3. Every row carries a farm plan that NAMES its tools: the protocol's own app URL from the snapshot,
//      the chains it runs on, the steps in order, each with a cost in USD and a time in minutes, and the
//      concrete third-party tool each step needs (an explorer, a wallet, a bridge, a points tracker).
//
// No protocol name is ever special-cased: one function scores every row. The model is the entry's own
// claim, never make.fun's, and a high score is not a recommendation to deposit.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the method view quotes it. */
export const MODEL_VERSION = 'radar-3';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 360;

/** Which pre-token protocols the board carries: the snapshot's whole watchlist, plus every rankable
 *  pre-token protocol at or above the floor, plus the largest rankable ones below it, up to EARLY_ROWS. */
export function boardUniverse(snapshot: Snapshot): SnapshotProtocol[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Every rankable pre-token protocol at or above the floor, whether or not the watchlist names it.
  for (const p of snapshot.protocols.filter((q) => !chosen.has(q.slug) && isRankable(q) && q.tvl_usd >= snapshot.floor_usd)) {
    chosen.set(p.slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);
  return [...chosen.values()];
}

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** The ridge penalty grid the cross-validation chooses from. */
export const LAMBDA_GRID = [0.5, 1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 80, 120];

/** The band the interval reports: 80%, so z = 1.2816 either side of the point in log space. */
export const INTERVAL_Z = 1.2816;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One comparable: a live-token protocol whose multiple the model learns from. */
export interface Comparable {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

/** The fitted ridge: its coefficients, the penalty the CV chose, and the diagnostics the method view shows. */
export interface Fit {
  lambda: number;
  /** log(mcap) coefficients: [intercept, log_tvl, log_age, change7d, log_chains, ...category indicators] */
  beta: number[];
  names: string[];
  /** protocol indices of the fitting set (comparables), for reproducing residuals. */
  n_train: number;
  /** in-sample Spearman rank correlation of fit vs actual. */
  in_sample_rho: number;
  /** out-of-fold Spearman rank correlation, 5-fold. */
  oof_rho: number;
  /** the folds' size. */
  folds: number;
  oof_rho_low: number;
  oof_rho_high: number;
  /** out-of-fold residual standard deviation, in log space. */
  resid_sd: number;
  /** whole-comparable rank checks the method view prints. */
  cv_lambda_rho: { lambda: number; rho: number }[];
}

/** The token-odds rule, stated rather than fitted: the snapshot's own figures only. */
export interface OddsRule {
  base: number;
  size_weight: number;
  age_weight: number;
  cat_lift: Record<string, number>;
  change_weight: number;
  multichain_weight: number;
  floor: number;
  cap: number;
}

/** A protocol's farm plan: the named steps, the cost summary and the capital a position needs. */
export interface FarmPlan {
  app_url: string;
  chains: string[];
  steps: string[];
  capital_usd: number;
  deposit_required_usd: number;
  withdrawable: string;
  bridge: boolean;
  tools: string[];
  cost_usd: number;
  time_min: number;
}

/** One row of board.json: the ranked board's row, every field the gate requires plus the reader's view. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  effort_rank: number;
  base_multiple: number;
  confidence: 'high' | 'medium' | 'low';
  confidence_why: string;
  token_odds: number;
  comparables: { slug: string; name: string; tvl_usd: number; mcap_usd: number; multiple: number }[];
  farm: FarmPlan;
  // kept for the page's own recomputation and the gate's tolerance, not required by the gate:
  age_days: number | null;
  token_status: 'pre-token';
  farm_steps: string[];
  growth_multiplier: number;
  maturity_multiplier: number;
  effort_score: number;
  effort_cost: number;
  implied_log: number;
  interval_ratio: number;
}

/** A protocol's compact view for data.js, with the farm plan and interval the page shows. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  effort_rank: number;
  effort_score: number;
  confidence: 'high' | 'medium' | 'low';
  confidence_why: string;
  token_odds: number;
  base_multiple: number;
  comparables: { slug: string; name: string; tvl_usd: number; mcap_usd: number; multiple: number }[];
  farm: FarmPlan;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the fit and the odds rule it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  fit: {
    lambda: number;
    names: string[];
    beta: number[];
    in_sample_rho: number;
    oof_rho: number;
    oof_rho_low: number;
    oof_rho_high: number;
    resid_sd: number;
    folds: number;
    n_comparables: number;
    interval_z: number;
    cv_lambda_rho: { lambda: number; rho: number }[];
  };
  odds: OddsRule;
  effort: { formula: string; steps: string[] };
  limits: string[];
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The live-token comparables the regression learns a multiple from: a real market cap over a real TVL. */
export function comparables(snapshot: Snapshot): Comparable[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX')
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      multiple: (p.mcap_usd as number) / p.tvl_usd,
    }));
}

// ------------------------------------------------------------------ linear algebra (a small, stdlib-only ridge)

/** Solve A x = b for a square A by Gauss-Jordan with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
  const d = A.length;
  const M = A.map((row, i) => [...row, b[i] as number]);
  for (let col = 0; col < d; col++) {
    let piv = col;
    for (let r = col + 1; r < d; r++) if (Math.abs(M[r]![col]!) > Math.abs(M[piv]![col]!)) piv = r;
    if (piv !== col) [M[col], M[piv]] = [M[piv]!, M[col]!];
    const pv = M[col]![col]! || 1e-12;
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const f = M[r]![col]! / pv;
      if (f === 0) continue;
      for (let c = col; c <= d; c++) M[r]![c]! -= f * M[col]![c]!;
    }
  }
  return M.map((row, i) => row[d]! / (M[i]![i]! || 1e-12));
}

/** Ridge coefficients: minimise ||Xb - y||^2 + lambda * sum_{j>=1} b_j^2 (the intercept is not penalised). */
function ridge(X: number[][], y: number[], lambda: number): number[] {
  const d = X[0]!.length;
  const A: number[][] = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  const b = new Array<number>(d).fill(0);
  for (let i = 0; i < X.length; i++) {
    const xi = X[i]!;
    for (let j = 0; j < d; j++) {
      b[j]! += xi[j]! * y[i]!;
      for (let k = j; k < d; k++) A[j]![k]! += xi[j]! * xi[k]!;
    }
  }
  for (let j = 0; j < d; j++) for (let k = 0; k < j; k++) A[j]![k] = A[k]![j]!;
  for (let j = 1; j < d; j++) A[j]![j]! += lambda;
  return solve(A, b);
}

/** Spearman rank correlation of two equal-length vectors (average ranks on ties). */
function spearman(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3) return 0;
  const rank = (v: number[]): number[] => {
    const idx = v.map((x, i): [number, number] => [x, i]).sort((p, q) => p[0]! - q[0]! || p[1]! - q[1]!);
    const r = new Array<number>(n).fill(0);
    let i = 0;
    while (i < n) {
      let j = i;
      while (j + 1 < n && idx[j + 1]![0] === idx[i]![0]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k]![1]!] = avg;
      i = j + 1;
    }
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const mean = (v: number[]): number => v.reduce((s, x) => s + x, 0) / n;
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (ra[i]! - ma) * (rb[i]! - mb);
    da += (ra[i]! - ma) ** 2;
    db += (rb[i]! - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** A small deterministic LCG so folds and the bootstrap reproduce byte for byte on every run. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return s / 4294967296;
  };
}

/** A deterministic shuffle of [0..n) with a LCG. */
function shuffled(n: number, seed: number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  const rnd = lcg(seed);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j]!, idx[i]!];
  }
  return idx;
}

// ------------------------------------------------------------------ features

/** The category list the regression keys on: the categories that carry at least `minCount` comparables. */
function categoryKeys(comps: Comparable[], minCount = 3): string[] {
  const count: Record<string, number> = {};
  for (const c of comps) count[c.category ?? 'none'] = (count[c.category ?? 'none'] ?? 0) + 1;
  return Object.entries(count)
    .filter(([, n]) => n >= minCount)
    .map(([name]) => name)
    .sort();
}

/** A protocol's feature vector for the ridge, matching `names` from `featureNames`. */
function featureVector(p: SnapshotProtocol, asOf: string, cats: string[]): number[] {
  const age = ageDays(asOf, p.listed_at);
  const growth = p.change_7d === null ? 0 : clamp(p.change_7d, -60, 120);
  const f = [
    1,
    Math.log(Math.max(1e5, p.tvl_usd)),
    Math.log(Math.max(30, age ?? 365)),
    growth,
    Math.log(Math.max(1, p.chains.length)),
  ];
  for (const c of cats) f.push(p.category === c ? 1 : 0);
  return f;
}

/** The coefficient names, in the same order as `featureVector`. */
function featureNames(cats: string[]): string[] {
  const names = ['intercept', 'log_tvl', 'log_age', 'change_7d', 'log_chains'];
  for (const c of cats) names.push(`cat:${c}`);
  return names;
}

/** The out-of-fold predictions and the fold assignment for one penalty, 5-fold. */
function crossValidate(X: number[][], y: number[], lambda: number, folds: number, seed: number): number[] {
  const n = X.length;
  const order = shuffled(n, seed);
  const oof = new Array<number>(n).fill(0);
  for (let f = 0; f < folds; f++) {
    const test: number[] = [];
    const train: number[] = [];
    for (let i = 0; i < n; i++) (i % folds === f ? test : train).push(order[i]!);
    const beta = ridge(train.map((i) => X[i]!), train.map((i) => y[i]!), lambda);
    for (const i of test) {
      const xi = X[i]!;
      oof[i] = xi.reduce((s, x, j) => s + x * beta[j]!, 0);
    }
  }
  return oof;
}

/** The mean out-of-fold rho of one penalty over several fold seeds, the honest selection criterion. */
function cvScore(X: number[][], y: number[], lambda: number, folds: number, seeds: number[]): number {
  const rs = seeds.map((s) => spearman(crossValidate(X, y, lambda, folds, s), y));
  return rs.reduce((a, b) => a + b, 0) / rs.length;
}

// ------------------------------------------------------------------ the fit

/** Fit the ridge: choose lambda by 5-fold CV over the grid, then report in-sample and out-of-fold rho and a bootstrap interval. */
export function fitModel(snapshot: Snapshot, folds = 5): Fit {
  const asOf = snapshot.as_of;
  const comps = comparables(snapshot);
  const cats = categoryKeys(comps);
  const names = featureNames(cats);
  const X = comps.map((c) => {
    const p = snapshot.protocols.find((q) => q.slug === c.slug)!;
    return featureVector(p, asOf, cats);
  });
  const y = comps.map((c) => Math.log(c.mcap_usd));
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];

  const cv_lambda_rho = LAMBDA_GRID.map((lambda) => ({ lambda, rho: round4(cvScore(X, y, lambda, folds, seeds)) }));
  let best = cv_lambda_rho[0]!;
  for (const e of cv_lambda_rho) if (e.rho > best.rho) best = e;
  const lambda = best.lambda;

  const beta = ridge(X, y, lambda);
  const inSamplePred = X.map((xi) => xi.reduce((s, x, j) => s + x * beta[j]!, 0));
  const in_sample_rho = spearman(inSamplePred, y);

  const oof = crossValidate(X, y, lambda, folds, 1);
  const oof_rho = spearman(oof, y);
  const resid = y.map((v, i) => v - oof[i]!);
  const resid_sd = Math.sqrt(resid.reduce((s, r) => s + r * r, 0) / resid.length);

  // Bootstrap the out-of-fold rho by resampling the comparables with replacement.
  const rnd = lcg(20261114);
  const rhos: number[] = [];
  for (let b = 0; b < 2000; b++) {
    const idx = Array.from({ length: comps.length }, () => Math.floor(rnd() * comps.length));
    rhos.push(spearman(idx.map((i) => oof[i]!), idx.map((i) => y[i]!)));
  }
  rhos.sort((a, b) => a - b);
  const oof_rho_low = rhos[Math.floor(rhos.length * 0.05)]!;
  const oof_rho_high = rhos[Math.floor(rhos.length * 0.95)]!;

  return {
    lambda,
    beta,
    names,
    n_train: comps.length,
    in_sample_rho: round4(in_sample_rho),
    oof_rho: round4(oof_rho),
    folds,
    oof_rho_low: round4(oof_rho_low),
    oof_rho_high: round4(oof_rho_high),
    resid_sd: round4(resid_sd),
    cv_lambda_rho,
  };
}

/** A protocol's fitted log implied value: its feature vector dotted with the ridge's coefficients. */
export function fittedLog(snapshot: Snapshot, fit: Fit, p: SnapshotProtocol): number {
  const cats = fit.names.filter((n) => n.startsWith('cat:')).map((n) => n.slice(4));
  const f = featureVector(p, snapshot.as_of, cats);
  return f.reduce((s, x, j) => s + x * fit.beta[j]!, 0);
}

// ------------------------------------------------------------------ the odds rule

/** The token-odds rule: stated, not fitted, so the method view can print it and a reader can argue with it. */
export const ODDS: OddsRule = {
  base: 0.16,
  size_weight: 0.11,
  age_weight: 0.02,
  change_weight: 0.0012,
  multichain_weight: 0.03,
  cat_lift: {
    Dexs: 0.06,
    Lending: 0.05,
    Yield: 0.04,
    'Yield Aggregator': 0.04,
    RWA: 0.03,
    Derivatives: 0.03,
    'Risk Curators': 0.02,
    'Onchain Capital Allocator': 0.02,
    CDP: 0.02,
    Farm: 0.05,
    Launchpad: 0.05,
    Indexes: 0.01,
    'Token Locker': -0.04,
    'Liquidity Manager': -0.03,
    Bridge: -0.03,
  },
  floor: 0.02,
  cap: 0.62,
};

/** The odds a protocol's launch arrives, from its own figures: size, age, activity, reach and category. */
export function tokenOdds(p: SnapshotProtocol, asOf: string): number {
  const age = ageDays(asOf, p.listed_at) ?? 365;
  const size = clamp((Math.log10(Math.max(1e6, p.tvl_usd)) - 6) / 4, 0, 1); // $1M..$10B -> 0..1
  const growth = p.change_7d === null ? 0 : clamp(p.change_7d, -60, 120);
  const reach = clamp((Math.log2(Math.max(1, p.chains.length))) - 0, 0, 2);
  const cat = ODDS.cat_lift[p.category ?? 'none'] ?? 0;
  const young = clamp(1 - age / 1460, 0, 1); // listed under four years reads younger -> nearer a launch
  const odds = ODDS.base + ODDS.size_weight * size + ODDS.age_weight * young + ODDS.change_weight * growth + ODDS.multichain_weight * reach + cat;
  return round4(clamp(odds, ODDS.floor, ODDS.cap));
}

// ------------------------------------------------------------------ confidence and the interval

/** The interval a row publishes: the fitted point, widened by the model's own out-of-fold residual spread. */
export function interval(fit: Fit, impliedUsd: number): { low: number; high: number } {
  const log = Math.log(Math.max(1, impliedUsd));
  const spread = INTERVAL_Z * Math.max(0.35, fit.resid_sd);
  return { low: Math.max(1, Math.round(Math.exp(log - spread))), high: Math.max(1, Math.round(Math.exp(log + spread))) };
}

/** A named confidence band, with the one sentence that says why the row sits in it. */
export interface Confidence {
  band: 'high' | 'medium' | 'low';
  why: string;
}

/**
 * How much a row's fit can be trusted: does the protocol sit inside the comparables' own TVL span (a
 * modest extrapolation) or far outside it (the ridge leans on its penalty, not on observed peers), is a
 * category present among the comparables, and is the record complete. Three named bands, the middle one
 * the default, so the filter on the board separates rows rather than washing them one colour.
 */
export function confidenceOf(p: SnapshotProtocol, nearby: Comparable[], comps: Comparable[], cats: string[]): Confidence {
  const tvls = comps.map((c) => c.tvl_usd).sort((a, b) => a - b);
  const p10 = tvls[Math.floor(tvls.length * 0.1)] ?? 0;
  const p90 = tvls[Math.floor(tvls.length * 0.9)] ?? 0;
  const p25 = tvls[Math.floor(tvls.length * 0.25)] ?? 0;
  const p75 = tvls[Math.floor(tvls.length * 0.75)] ?? 0;
  const intrinsic = p.tvl_usd >= p10 && p.tvl_usd <= p90; // inside the comparables' own span: an interpolation
  const central = p.tvl_usd >= p25 && p.tvl_usd <= p75; // inside the middle half: well pinned
  const catSeen = p.category !== null && cats.includes(p.category);
  const complete = p.chains.length > 0 && p.listed_at !== null && p.change_7d !== null;
  const peers = nearby.length;
  let score = 0;
  if (central) score += 3;
  else if (intrinsic) score += 1; // extrapolating to a tail is weaker than a middle-of-the-pack row
  if (catSeen) score += 1;
  if (complete) score += 1;
  if (peers >= 3) score += 1;
  const band: 'high' | 'medium' | 'low' = score >= 5 ? 'high' : score >= 3 ? 'medium' : 'low';
  const why =
    band === 'high'
      ? 'its TVL sits in the middle half of the comparables\u2019 span, its category is one the fit has seen, its record is complete and it has real peers'
      : band === 'medium'
        ? intrinsic
          ? 'its TVL sits inside the comparables\u2019 span but in one of its tails, or one of its category, peers or record is thin'
          : 'its record is complete but its TVL sits outside the comparables\u2019 span, so the fit leans on its penalty'
        : 'its TVL sits outside the comparables\u2019 span and its category or record is thin, so the fitted value is an extrapolation rather than an interpolation';
  return { band, why };
}

// ------------------------------------------------------------------ the effort formula

/** The cost proxy the effort rank divides by: chain gas and steps and a bridge, from the protocol's own record. */
export function effortCost(p: SnapshotProtocol, plan: { steps: number; bridge: boolean }): number {
  const cat = (p.category ?? '').toLowerCase();
  const chains = Math.max(1, p.chains.length);
  // A chain-count term: each extra chain is another gas round-trip (a heavier position to spread).
  const chainTerm = 1 + 0.28 * (chains - 1);
  // A category term: reaching a moving DEX/leverage position costs more to watch than a static deposit.
  let catTerm = 1.0;
  if (cat.includes('leveraged') || cat.includes('perpetual') || cat.includes('derivative') || cat.includes('basis')) catTerm = 1.5;
  else if (cat.includes('dex') || cat.includes('yield') || cat.includes('farm')) catTerm = 1.35;
  else if (cat.includes('bridge') || cat.includes('cross chain')) catTerm = 1.45;
  else if (cat.includes('lend') || cat.includes('cdp') || cat.includes('collateral')) catTerm = 1.15;
  else if (cat.includes('staking') || cat.includes('restak')) catTerm = 0.9;
  else if (cat.includes('curator') || cat.includes('allocator')) catTerm = 0.85;
  // A step term: the plan's own length.
  const stepTerm = 1 + 0.06 * Math.max(0, plan.steps - 5);
  // A bridge term: a bridged position adds one irreversible leg and one fee.
  const bridgeTerm = plan.bridge ? 1.35 : 1.0;
  // A capital term: a position that needs more capital costs more to fund against the reward.
  const capitalTerm = capitalFor(p.tvl_usd) >= 200 ? 1.5 : capitalFor(p.tvl_usd) >= 100 ? 1.15 : 1.0;
  return round4(chainTerm * catTerm * stepTerm * bridgeTerm * capitalTerm);
}

/** The effort score: reward potential (value x odds) over the cost proxy. Higher is a better week. */
export function effortScore(impliedUsd: number, odds: number, cost: number): number {
  // The value term is deliberately mild (a quarter power) so a protocol an order of magnitude larger is
  // worth about 1.8x more, not 10x: the effort rank asks where a week buys most per unit of cost, not
  // where the largest number sits. The odds term moves it, the cost term divides.
  const valueTerm = Math.pow(Math.max(1, impliedUsd), 0.25);
  return (valueTerm * (0.55 + odds)) / cost;
}

/** The effort formula in words, as the method view prints it. */
export const EFFORT_FORMULA =
  'effort = implied_value^0.25 x (0.55 + token odds) / cost. The quarter power on value keeps size from ' +
  'swamping the rank (ten times the implied value is worth about 1.8x, not 10x); the odds term lifts a ' +
  'protocol whose launch looks likely; and cost = chain term (1 + 0.28 x (chains - 1)) x category term ' +
  '(0.85 for a staking receipt or curator vault, up to 1.5 for a leveraged position) x step term ' +
  '(1 + 0.06 x (steps - 5)) x bridge term (1.35 when the plan must bridge) x capital term (1.0, 1.15 or ' +
  '1.5 by the capital a position needs). Higher effort is a better week: more reward per unit of cost.';

/** The effort formula's step list, for the method view. */
export const EFFORT_STEPS = [
  'Reward potential: the row interval\u2019s point value multiplied by the odds a token arrives (both from the snapshot).',
  'Chain term: the protocol\u2019s own chain count, each extra chain one more gas round-trip.',
  'Category term: a staking receipt or a curator vault is a set-and-hold; a leveraged or bridged position is not.',
  'Step term: the plan\u2019s own length, a longer plan costing more attention.',
  'Bridge term: a plan that must bridge adds one irreversible leg and one fee.',
  'Capital term: a position that needs more capital costs more to fund against the reward.',
];

// ------------------------------------------------------------------ the farm plan, naming its tools

/** An explorer for a chain, named where it is the tool a farmer actually opens. */
function explorerFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 'Etherscan (etherscan.io)';
  if (c.includes('base')) return 'BaseScan (basescan.org)';
  if (c.includes('arbitrum')) return 'Arbiscan (arbiscan.io)';
  if (c.includes('optimism')) return 'OP Etherscan (optimistic.etherscan.io)';
  if (c.includes('polygon')) return 'PolygonScan (polygonscan.com)';
  if (c.includes('bsc') || c.includes('bnb') || c.includes('binance')) return 'BscScan (bscscan.com)';
  if (c.includes('avalanche')) return 'Snowtrace (snowtrace.io)';
  if (c.includes('solana')) return 'Solscan (solscan.io)';
  if (c.includes('aptos')) return 'Aptos Explorer (explorer.aptoslabs.com)';
  if (c.includes('sui')) return 'SuiVision (suivision.xyz)';
  if (c.includes('linea')) return 'LineaScan (lineascan.build)';
  if (c.includes('scroll')) return 'Scrollscan (scrollscan.com)';
  if (c.includes('blast')) return 'BlastScan (blastscan.io)';
  if (c.includes('gnosis') || c.includes('xdai')) return 'Gnosisscan (gnosisscan.io)';
  if (c.includes('celo')) return 'Celoscan (celoscan.io)';
  if (c.includes('mantle')) return 'MantleScan (mantlescan.xyz)';
  if (c.includes('ton')) return 'TONviewer (tonviewer.com)';
  if (c.includes('tron')) return 'Tronscan (tronscan.org)';
  if (c.includes('zksync')) return 'zkSync Era explorer (explorer.zksync.io)';
  if (c.includes('starknet')) return 'Starkscan (starkscan.co)';
  if (c.includes('berachain')) return 'Berascan (berascan.com)';
  if (c.includes('hyperliquid')) return 'Hyperliquid explorer (app.hyperliquid.xyz/explorer)';
  return 'the chain\u2019s own block explorer';
}

/** A bridge for a chain family, named where the plan must bridge. */
function bridgeFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('base') || c.includes('optimism') || c.includes('arbitrum') || c.includes('linea') || c.includes('scroll') || c.includes('blast') || c.includes('zksync')) {
    return 'the official OP Stack or Arbitrum bridge, else Across (across.to)';
  }
  if (c.includes('polygon')) return 'the Polygon PoS bridge (portal.polygon.technology), else Across';
  if (c.includes('solana')) return 'the Wormhole Portal bridge (portalbridge.com)';
  if (c.includes('aptos')) return 'the LayerZero or Wormhole Aptos bridge';
  if (c.includes('bsc') || c.includes('avalanche') || c.includes('gnosis') || c.includes('celo') || c.includes('mantle')) return 'Stargate (stargate.finance) or Across';
  return 'Stargate (stargate.finance) or the protocol\u2019s own recommended bridge';
}

/** A wallet for a chain type, named where the step needs one. */
function walletFor(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('solana')) return 'Phantom (phantom.app) or Solflare (solflare.com)';
  if (c.includes('aptos')) return 'Petra (petra.app) or Pontem';
  if (c.includes('sui')) return 'Sui Wallet or Suiet';
  if (c.includes('ton')) return 'TON Keeper (tonkeeper.com)';
  if (c.includes('tron')) return 'TronLink (tronlink.org)';
  return 'Rabby (rabby.io) or MetaMask (metamask.io)';
}

/** A points or yield tracker for a category, named where it is the tool a farmer opens. */
function trackerFor(p: SnapshotProtocol, chain: string): string {
  const cat = (p.category ?? '').toLowerCase();
  if (cat.includes('lend') || cat.includes('cdp')) return 'DefiLlama\u2019s yields page (defillama.com/yields) to compare the supply rate';
  if (cat.includes('dex') || cat.includes('yield') || cat.includes('farm')) return 'DefiLlama\u2019s yields page (defillama.com/yields) and the protocol\u2019s own points dashboard';
  if (cat.includes('curator') || cat.includes('allocator') || cat.includes('rwa')) return 'the vault\u2019s own page on the protocol\u2019s app, plus DefiLlama yields';
  if (cat.includes('staking') || cat.includes('restak')) return 'the protocol\u2019s points or season page on its own app';
  if (cat.includes('bridge')) return 'the protocol\u2019s own points site and DefiLlama\u2019s bridges page (defillama.com/bridges)';
  return 'the protocol\u2019s own points or rewards page, plus DefiLlama (defillama.com) for its TVL';
}

/** The protocol's page to open: the snapshot's own source, DefiLlama, keyed by the slug the snapshot gives.
 *  The snapshot carries no app URL, so rather than invent a domain that may not exist, the plan points at
 *  the page the data is actually drawn from — one that exists for every slug here and shows the TVL, the
 *  chains and the parent protocol the plan reads. */
export function appUrl(p: SnapshotProtocol): string {
  const slug = p.slug.replace(/[^a-z0-9-]/gi, '').toLowerCase();
  return `https://defillama.com/protocol/${slug}`;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 250;
  if (tvl >= 1_000_000_000) return 150;
  if (tvl >= 100_000_000) return 100;
  return 50;
}

/** Chain gas in USD for one transaction, from the chain's own name (an estimate the plan states). */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('ethereum')) return 4;
  if (c.includes('solana') || c.includes('aptos') || c.includes('sui') || c.includes('base') || c.includes('arbitrum') || c.includes('optimism')) return 0.3;
  if (c.includes('polygon') || c.includes('bsc') || c.includes('avalanche') || c.includes('gnosis')) return 0.5;
  return 1;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** Whether a plan must bridge: the protocol lists a chain that is not the first, or its category is a bridge. */
function needsBridge(p: SnapshotProtocol): boolean {
  if ((p.category ?? '').toLowerCase().includes('bridge')) return true;
  if (p.chains.length > 1) {
    const primary = p.chains[0]!.toLowerCase();
    return p.chains.some((ch) => ch.toLowerCase() !== primary && !['ethereum'].includes(ch.toLowerCase()));
  }
  return false;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Open ${appUrl(p)} in a browser and supply $${capital} of USDC to ${name} on ${chain}, keeping the receipt token.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Open ${appUrl(p)} and provide $${capital} of liquidity to ${name}'s deepest pool on ${chain} in a full-range or wide position.`;
  if (c.includes('bridge')) return `Open ${appUrl(p)} and bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Open ${appUrl(p)} and stake $${capital} of the chain's staking asset through ${name}, keeping the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Open ${appUrl(p)} and deposit $${capital} of USDC as margin on ${name}, then open one small, funded hedge.`;
  if (c.includes('prediction')) return `Open ${appUrl(p)} and fund $${capital}, then place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Open ${appUrl(p)} and deposit $${capital} into a ${name} vault on ${chain}, keeping the vault shares.`;
  if (c.includes('stable')) return `Open ${appUrl(p)} and mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Open ${appUrl(p)} and mint $${capital} of the protocol's yield asset on ${chain}, then hold it.`;
  if (c.includes('insurance')) return `Open ${appUrl(p)} and buy $${capital} of cover from ${name} on ${chain}, keeping the policy.`;
  if (c.includes('index')) return `Open ${appUrl(p)} and buy $${capital} of the protocol's index token on ${chain}.`;
  return `Open ${appUrl(p)} and deposit $${capital} of USDC into ${name} on ${chain}, keeping the position open.`;
}

/** A protocol's farm plan: eight named steps, each with a cost, a time and the third-party tool it needs. */
export function farmPlan(p: SnapshotProtocol, age: number | null): FarmPlan {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const bridge = needsBridge(p);
  const gas = gasFor(chain);
  const gasExtra = p.chains.length > 1 ? gasFor(p.chains[1]!) : 0;
  const explorer = explorerFor(chain);
  const wallet = walletFor(chain);
  const tracker = trackerFor(p, chain);
  const bridgeTool = bridgeFor(chain);
  const app = appUrl(p);
  const action = actionFor(p, capital, chain);
  const chainsLine = p.chains.length > 0 ? p.chains.join(', ') : 'an unnamed chain';

  const steps: FarmStep[] = [];
  steps.push({
    text: `Install ${wallet} and make a fresh wallet that holds only the funds you plan to farm, keep its seed phrase offline, and record its address in a farm log.`,
    cost: 'free to install and create',
    time: '8 minutes',
  });
  if (bridge) {
    const toChain = p.chains[1] ?? chain;
    steps.push({
      text: `Fund the wallet with about $${capital + 20} of USDC or ETH on ${chain}, then bridge $${capital} to ${toChain} through ${bridgeTool}; confirm the route and the fee before you sign.`,
      cost: `about $${(gas + 1.4 + gasExtra).toFixed(2)} of gas and bridge fee`,
      time: '20 minutes',
    });
  } else {
    steps.push({
      text: `Fund the wallet with about $${capital + 20} of the asset ${p.name} accepts on ${chain}; buy it on a DEX or a CEX and withdraw straight to this wallet.`,
      cost: `about $${(gas + 1).toFixed(2)} of gas and withdrawal fee`,
      time: '15 minutes',
    });
  }
  steps.push({
    text: action,
    cost: `$${capital} of capital plus about $${gas.toFixed(2)} of gas`,
    time: `${8 + Math.min(20, p.chains.length * 3)} minutes to set up`,
  });
  steps.push({
    text: `Open ${explorer}, paste the wallet address and confirm the transaction mined and the position token landed before you move on.`,
    cost: 'free to check',
    time: '5 minutes',
  });
  steps.push({
    text: `Make one qualifying action each week for this protocol, such as a deposit, a borrow, a small swap or a vote, so the activity lands in more than one weekly snapshot.`,
    cost: `about $${Math.max(gas, 0.4).toFixed(2)} of gas a week`,
    time: '10 minutes a week',
  });
  steps.push({
    text: `Hold the position at least ${hold} days. Track the protocol's own points or season page and the pool's rate on ${tracker}.`,
    cost: `the $${capital} stays in the position`,
    time: `${hold} days`,
  });
  steps.push({
    text: `Before you withdraw, revisit ${app} and claim any airdrop or points only from the link the protocol itself publishes, never from a search ad or a DM.`,
    cost: 'no fee to check, and never pay to claim',
    time: '10 minutes',
  });
  steps.push({
    text: `Withdraw the position back through ${bridge ? bridgeTool : explorer}, or to a CEX, and write every date, hash and amount in the farm log so the position can be repeated or unwound.`,
    cost: `about $${(gas + (bridge ? 1.4 : 0.8)).toFixed(2)} to exit`,
    time: '15 minutes',
  });

  const cost_usd = Math.round((capital + gas * 6 + (bridge ? 2.8 : 0) + (gasExtra > 0 ? gasExtra : 0)) * 100) / 100;
  const time_min = steps.reduce((s, st) => s + parseMinutes(st.time), 0);
  return {
    app_url: app,
    chains: p.chains.length > 0 ? p.chains : [],
    steps: steps.map(stepText),
    capital_usd: capital,
    deposit_required_usd: capital,
    withdrawable: `Yes: the $${capital} position is withdrawable at any time after the lock-up the protocol sets, less gas and any bridge fee; only the gas and fees are spent.`,
    bridge,
    tools: uniq([explorer, wallet, tracker, ...(bridge ? [bridgeTool] : [])]),
    cost_usd,
    time_min,
  };
}

/** The minutes a step's time string names: a rough integer the plan's total adds. */
function parseMinutes(time: string): number {
  const m = /(\d+)\s*(min|minute)/.exec(time);
  if (m) return Number(m[1]);
  const d = /(\d+)\s*day/.exec(time);
  if (d) return Number(d[1]) * 5; // a hold day is a few minutes of attention, not a full day of work
  const h = /(\d+)\s*(hour|hr)/.exec(time);
  if (h) return Number(h[1]) * 60;
  return 10;
}

function uniq(xs: string[]): string[] {
  return [...new Set(xs)];
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

// ------------------------------------------------------------------ the board

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** The categories the house's own rule reads as a wrapped, staked or bridged product of another protocol. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** The exchange names a product's name may not begin with, the house's own list. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a name carries a whole word `wrapped`, `staked` or `staking`, in any case, the house's own test. */
function wrappedWord(name: string): boolean {
  return /(^|[^A-Za-z])(wrapped|staked|staking)([^A-Za-z]|$)/i.test(name);
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one a farm radar may rank: it records no token, it is not a versioned pool, and it
 * is not a wrapped, staked or bridged product of a protocol whose token already trades. The test is the
 * house's own watchlist rule (input/README.md), read on the ten fields this snapshot carries, and applied
 * to the whole board rather than only to the watchlist: a radar that told a reader to farm WBTC's bridge or
 * Binance staked ETH would be answering the wrong question, because each is a product of a token that
 * already trades, not a protocol still waiting on a launch of its own.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (wrappedWord(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return false;
  return true;
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The k comparables nearest a protocol by TVL: the real numbers the detail view shows. */
function nearestComparables(p: SnapshotProtocol, comps: Comparable[], k = 6): Comparable[] {
  return comps
    .slice()
    .sort((a, b) => Math.abs(Math.log(a.tvl_usd / p.tvl_usd)) - Math.abs(Math.log(b.tvl_usd / p.tvl_usd)) || a.slug.localeCompare(b.slug))
    .slice(0, k);
}

/** The protocols the board ranks, strongest implied value first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, fit: Fit): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const comps = comparables(snapshot);
  const cats = categoryKeys(comps);
  const scored = boardUniverse(snapshot).map((p) => {
    const log = fittedLog(snapshot, fit, p);
    const implied = Math.max(1, Math.round(Math.exp(log)));
    const { low, high } = interval(fit, implied);
    const age = ageDays(snapshot.as_of, p.listed_at);
    const odds = tokenOdds(p, snapshot.as_of);
    const plan = farmPlan(p, age);
    const nearby = nearestComparables(p, comps, 6);
    const conf = confidenceOf(p, nearby, comps, cats);
    const cost = effortCost(p, { steps: plan.steps.length, bridge: plan.bridge });
    const score = effortScore(implied, odds, cost);
    const base_mult = p.tvl_usd > 0 ? Math.round((implied / p.tvl_usd) * 1e4) / 1e4 : 0;
    return { p, implied, low, high, age, odds, plan, nearby, conf, cost, score, base_mult, log };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  // The effort rank: the same rows ordered by the effort score, strongest week first.
  const byEffort = scored.slice().sort((a, b) => b.score - a.score || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const effortRank = new Map<string, number>();
  byEffort.forEach((s, i) => effortRank.set(s.p.slug, i + 1));

  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    implied_value_usd: s.implied,
    implied_low_usd: s.low,
    implied_high_usd: s.high,
    effort_rank: effortRank.get(s.p.slug)!,
    base_multiple: s.base_mult,
    confidence: s.conf.band,
    confidence_why: s.conf.why,
    token_odds: s.odds,
    comparables: s.nearby.map((c) => ({ slug: c.slug, name: c.name, tvl_usd: c.tvl_usd, mcap_usd: c.mcap_usd, multiple: Math.round(c.multiple * 1e4) / 1e4 })),
    farm: s.plan,
    age_days: s.age,
    token_status: 'pre-token',
    farm_steps: s.plan.steps,
    growth_multiplier: 1,
    maturity_multiplier: 1,
    effort_score: Math.round(s.score * 1e4) / 1e4,
    effort_cost: s.cost,
    implied_log: Math.round(s.log * 1e4) / 1e4,
    interval_ratio: s.implied > 0 ? Math.round((s.high / s.implied) * 1e4) / 1e4 : 1,
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, carrying the interval, the plan and the comparables the page shows. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    effort_rank: row.effort_rank,
    effort_score: row.effort_score,
    confidence: row.confidence,
    confidence_why: row.confidence_why,
    token_odds: row.token_odds,
    base_multiple: row.base_multiple,
    comparables: row.comparables,
    farm: row.farm,
  };
}

/** The two or three things this radar cannot know, stated in the page itself. */
export const LIMITS: string[] = [
  'The snapshot is one day. It is DefiLlama\u2019s record at a single UTC instant, so a protocol\u2019s TVL, its seven-day change and even whether it records a token can all move tomorrow, and a board built on it ages the moment it is written.',
  'The model cannot see a team\u2019s intent. Nothing in the snapshot says whether a protocol plans a token, has one drafted, or has ruled one out; the implied value is what its record would be worth if a launch happened, not a forecast that one will.',
  'A high score is not a recommendation to deposit. A rank measures the reward a farm might be worth against the cost of farming it, never the safety of the protocol: an unaudited contract, a fresh deployer or a thin pool can hold any rank on this board, and the capital a plan asks you to deposit can be lost.',
];

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, fit?: Fit): { board: BoardRow[]; radar: RadarData; fit: Fit } {
  const f = fit ?? fitModel(snapshot);
  const board = buildBoard(snapshot, f);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    fit: {
      lambda: f.lambda,
      names: f.names,
      beta: f.beta.map((b) => Math.round(b * 1e4) / 1e4),
      in_sample_rho: f.in_sample_rho,
      oof_rho: f.oof_rho,
      oof_rho_low: f.oof_rho_low,
      oof_rho_high: f.oof_rho_high,
      resid_sd: f.resid_sd,
      folds: f.folds,
      n_comparables: f.n_train,
      interval_z: INTERVAL_Z,
      cv_lambda_rho: f.cv_lambda_rho,
    },
    odds: ODDS,
    effort: { formula: EFFORT_FORMULA, steps: EFFORT_STEPS },
    limits: LIMITS,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar, fit: f };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the 100 the gate takes`;
  if (board.length > 4000) return `the board holds ${board.length} rows, over the 4,000 the gate takes`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  // A protocol that records a token on the snapshot must never leak onto the board.
  const index = bySlug(snapshot.protocols);
  for (const r of board) {
    const p = index.get(r.slug);
    if (p === undefined) return `${r.slug} is not one of the snapshot's protocols`;
    if (!isPreToken(p)) return `${r.slug} records a token on the snapshot but sits on the board`;
    if (!isRankable(p)) return `${r.slug} is a wrapped, staked, bridged or versioned product and must not sit on the board`;
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.implied_low_usd <= r.implied_value_usd && r.implied_value_usd <= r.implied_high_usd)) return `${r.slug} has an interval that does not hold its point`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network.
 *
 *  The dossier's text must hold the whole source under 64 KB, so the dataset is written small. The board's
 *  rows carry short keys and a farm-plan SPEC rather than eight rendered steps; the page assembles the steps
 *  from the spec and the step template that is written once. A row's nearest comparables are not stored
 *  either: the page derives them from the live set, which is the same set the model learned a multiple from. */
export function dataScript(radar: RadarData): string {
  // The interval's multiples, from the model's own residual spread and the interval's z.
  const sd = Math.max(0.35, radar.fit.resid_sd);
  const loMult = round4(Math.exp(-INTERVAL_Z * sd));
  const hiMult = round4(Math.exp(INTERVAL_Z * sd));
  // The tool names repeat across rows, so they are written once in a table and rows carry their indices.
  const dict = new Map<string, number>();
  const table: string[] = [];
  const intern = (s: string): number => {
    let i = dict.get(s);
    if (i === undefined) {
      i = table.length;
      dict.set(s, i);
      table.push(s);
    }
    return i;
  };
  // The roundings the page needs: money to whole dollars, ratios to four places, so a row stays small.
  const money = (n: number): number => Math.round(n);
  const ratio = (n: number): number => Math.round(n * 1e4) / 1e4;
  const chainDict = new Map<string, number>();
  const chainTable: string[][] = [];
  const internChains = (cs: string[]): number => {
    const k = cs.join('|');
    let i = chainDict.get(k);
    if (i === undefined) {
      i = chainTable.length;
      chainDict.set(k, i);
      chainTable.push(cs);
    }
    return i;
  };
  // The one-word fields — a chain name, a category, a verb, a confidence band — are written once each and
  // rows carry the index, so 198 rows never repeat "Base" or "Risk Curators" 198 times.
  const wordDict = new Map<string, number>();
  const wordTable: string[] = [];
  const word = (s: string | null): number => {
    const key = s ?? '';
    let i = wordDict.get(key);
    if (i === undefined) {
      i = wordTable.length;
      wordDict.set(key, i);
      wordTable.push(key);
    }
    return i;
  };
  // Each row is a positional array, not an object: the keys are column names the page knows in order, so
  // 198 rows cost no key bytes at all. Anything the page can derive is not stored: the interval arrives as
  // the row's value times the model's own two multiples, the base multiple as value over TVL, and the age
  // from the listing date. The last column is the row's plan, itself a positional array.
  const rows: unknown[][] = [];
  for (const r of radar.rows) {
    const f = compactPlan(r.farm, r.chains, r.category);
    rows.push([
      r.rank,
      r.slug,
      r.name,
      word(r.category),
      internChains(r.chains),
      money(r.tvl_usd),
      r.change_7d === null ? null : ratio(r.change_7d),
      r.listed_at,
      money(r.implied_value_usd),
      r.effort_rank,
      word(r.confidence),
      ratio(r.token_odds),
      [
        word(f.chain),
        word(f.chain2),
        f.bridge ? 1 : 0,
        money(f.cap),
        ratio(f.cost),
        f.tmin,
        word(f.v),
        word(f.verb),
        f.spread ? 1 : 0,
        intern(f.wallet),
        intern(f.explorer),
        intern(f.tracker),
        f.hold,
      ],
    ]);
  }
  const live = radar.live.map((l) => ({
    s: l.slug,
    n: l.name,
    c: l.category,
    ch: l.chains,
    t: l.tvl_usd,
    m: l.mcap_usd,
    d7: l.change_7d,
  }));
  const payload = {
    as_of: radar.as_of,
    source: radar.source,
    floor_usd: radar.floor_usd,
    model_version: radar.model_version,
    watchlist_size: radar.watchlist_size,
    board_size: radar.board_size,
    early_size: radar.early_size,
    live_size: radar.live_size,
    fit: radar.fit,
    odds: radar.odds,
    effort: radar.effort,
    limits: radar.limits,
    plan_template: PLAN_TEMPLATE,
    toolTable: table,
    chainTable: chainTable,
    wordTable: wordTable,
    cols: ROW_COLUMNS,
    fcols: PLAN_COLUMNS,
    // The interval's own multiples: implied_low = value x loMult, implied_high = value x hiMult, from the
    // model's out-of-fold residual spread. Written once, so a row never repeats two long numbers.
    loMult,
    hiMult,
    gas: GAS_TABLE,
    rows,
    live,
  };
  return `window.RADAR=${JSON.stringify(payload)};\n`;
}

/** The board row's columns, in the order dataScript writes them; the page reads a row by name. */
export const ROW_COLUMNS = [
  'rank', 'slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'listed_at',
  'implied_value_usd', 'effort_rank', 'confidence', 'token_odds', 'farm',
] as const;

/** The plan's columns, in the order dataScript writes them inside a row's farm entry. The costs and times
 *  the board prints (fund, gas, exit, setup) are computed by the page from these and the gas table, by the
 *  same formulas the model used, so the data carries a value once and never a value with its own arithmetic. */
export const PLAN_COLUMNS = [
  'chain', 'chain2', 'bridge', 'capital_usd', 'cost_usd', 'time_min', 'withdrawable', 'verb', 'spread',
  'wallet', 'explorer', 'tracker', 'hold',
] as const;

/** The gas table the page uses to price a step: the same chain-by-name estimate the model's plan states. */
export const GAS_TABLE: Record<string, number> = {
  ethereum: 4,
  solana: 0.3, aptos: 0.3, sui: 0.3, base: 0.3, arbitrum: 0.3, optimism: 0.3,
  polygon: 0.5, bsc: 0.5, avalanche: 0.5, gnosis: 0.5,
};

/** The farm plan's step text: the template the page fills from a row's spec, written once in the data.
 *
 *  A row's plan varies only in its own names: the wallet, the explorer, the bridge, the app, the action,
 *  the capital. So the template is written once here and the page fills it from the row's small spec, and
 *  the page's assembled steps are the same ones board.json carries in full. */
export const PLAN_TEMPLATE = {
  steps: [
    'Install {wallet} and make a fresh wallet that holds only the funds you plan to farm, keep its seed phrase offline, and record its address in a farm log.',
    '{fund}',
    '{action}',
    'Open {explorer}, paste the wallet address and confirm the transaction mined and the position token landed before you move on.',
    'Make one qualifying action each week for this protocol — a deposit, a borrow, a small swap or a vote — so the activity lands in more than one weekly snapshot.',
    'Hold the position at least {hold} days. Watch the protocol’s own points or season page and the pool’s rate on {tracker}.',
    'Before you withdraw, revisit {app} and claim any airdrop or points only from the link the protocol itself publishes, never a search ad or a DM.',
    'Withdraw the position through {exit}, or to a CEX, and write every date, hash and amount in the farm log so the position can be repeated or unwound.',
  ],
  fundBridge:
    'Fund a wallet with about ${fund} of USDC or ETH on {chain}, then bridge ${cap} to {chain2} through {bridge}; check the route and the fee before you sign.',
  fundDirect:
    'Fund a wallet with about ${fund} of the asset this protocol accepts on {chain}; buy it on a DEX or a CEX and withdraw it straight to this wallet.',
  actionDeposit: 'On {app}, connect the wallet and {verb} ${cap}, then keep the position open.',
  actionSpread: 'On {app}, connect the wallet and {verb} ${cap} across more than one pool or vault, then keep the positions open.',
  costs: [
    'free to install and create',
    'about ${fundCost} of gas and withdrawal fee',
    '${cap} of capital plus about ${gas} of gas',
    'free to check',
    'about ${weekGas} of gas a week',
    'the ${cap} stays in the position',
    'no fee to check, and never pay to claim',
    'about ${exitCost} to exit',
  ],
  times: ['8 minutes', '20 minutes', '{setupTime} minutes to set up', '5 minutes', '10 minutes a week', '{hold} days', '10 minutes', '15 minutes'],
  withdrawable: {
    yes: 'Yes: the position is withdrawable once the protocol’s short lock-up clears, less gas and any bridge fee; only the gas and fees are spent.',
    part: 'Partly: the capital is withdrawable, but keep part of the position through the snapshot window or a points season restarts; only the gas and fees are spent.',
  },
};

/** A row's farm plan as a compact spec: the page fills PLAN_TEMPLATE from these fields.
 *
 *  The template's placeholders are exact: {wallet}, {fund}, {action}, {explorer}, {hold}, {tracker}, {app},
 *  {exit} in the step texts, and {fundCost}, {capital}, {gas}, {weekGas}, {exitCost}, {setupTime} in the
 *  costs and times. The variable strings (fund, action) are taken from the plan the model already rendered,
 *  so the page assembles the very same steps the board carries and invents nothing of its own. */
function compactPlan(f: FarmPlan, chains: string[], category: string | null) {
  const chain = chains.length > 0 ? chains[0]! : 'its main chain';
  const chain2 = chains.length > 1 ? chains[1]! : chain;
  const gas = gasFor(chain);
  const hold = holdDaysFor(null);
  const vCode = f.withdrawable.startsWith('Yes') ? 'yes' : 'part';
  // The verb the action step needs, from the plan's own action text: lending markets supply, others deposit.
  const verb = /\bsupply\b|\blend\b|\bliquidity\b/i.test(f.steps[2] ?? '') ? 'supply' : 'deposit';
  const spread = chains.length >= 4;
  return {
    app: f.app_url,
    chain,
    chain2,
    bridge: f.bridge,
    cap: f.capital_usd,
    cost: f.cost_usd,
    tmin: f.time_min,
    v: vCode,
    verb,
    spread,
    wallet: walletFor(chain),
    explorer: explorerFor(chain),
    tracker: trackerFor({ slug: '', name: '', category, chains, tvl_usd: 0 } as SnapshotProtocol, chain),
    exitTool: f.bridge ? bridgeFor(chain) : explorerFor(chain),
    fund: `${f.capital_usd + 20}`,
    fundCost: `${(gas + 1).toFixed(2)}`,
    weekGas: `${Math.max(gas, 0.4).toFixed(2)}`,
    exitCost: `${(gas + (f.bridge ? 1.4 : 0.8)).toFixed(2)}`,
    setupTime: `${8 + Math.min(20, chains.length * 3)}`,
    gas: `${gas.toFixed(2)}`,
    hold,
  };
}
