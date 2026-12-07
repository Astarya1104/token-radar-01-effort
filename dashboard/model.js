/* model.js — the page's read of data.js.
 *
 * data.js carries the dataset as positional rows and shared tables; this file is the one place that knows
 * the column order and turns a row into the record the views render. It holds no model of its own: every
 * number it shows is one data.js already carries, or one the record itself implies (an interval from the
 * value and the fitted multiples, an age from the listing date, a multiple from value over TVL). Nothing
 * here fetches: the page renders from window.RADAR alone.
 */
'use strict';

const D = window.RADAR;

/* The board row's columns, in the order data.js writes them. Kept in step with ROW_COLUMNS in lib/model.ts. */
const COLS = D.cols;

/* One decoded board row: the positional array turned into a named record. */
function decodeRow(raw) {
  const at = {};
  for (let i = 0; i < COLS.length; i++) at[COLS[i]] = raw[i];
  const chains = D.chainTable[at.chains] || [];
  const v = at.implied_value_usd;
  const lo = Math.round(v * D.loMult);
  const hi = Math.round(v * D.hiMult);
  const tvl = at.tvl_usd;
  const rec = {
    rank: at.rank,
    slug: at.slug,
    name: at.name,
    category: D.wordTable[at.category] || null,
    chains: chains,
    chain_count: chains.length,
    tvl_usd: tvl,
    change_7d: at.change_7d,
    listed_at: at.listed_at,
    age_days: ageDays(at.listed_at),
    implied_value_usd: v,
    implied_low_usd: lo,
    implied_high_usd: hi,
    base_multiple: tvl > 0 ? v / tvl : null,
    effort_rank: at.effort_rank,
    confidence: D.wordTable[at.confidence] || 'medium',
    token_odds: at.token_odds,
    farm: null,
  };
  rec.app_url = appUrl(at.slug);
  rec.farm = decodePlan(at.farm, chains, tvl, rec.app_url);
  /* The interval's one-sided width, in multiples, so a row can say "$40M to $310M (2.6x either way)":
   *  the high over the point, which is the same factor the low is under it, in log space. */
  rec.interval_mult = v > 0 ? Math.round((hi / v) * 10) / 10 : null;
  return rec;
}

/* A plan row: the toolbox is stored as indices into data.js's tables, and the costs and times are rebuilt
 * here from the chain's gas — the same chain-by-name rule lib/model.ts priced the board with. */
function decodePlan(f, chains, tvl, appUrl) {
  if (!f) return null;
  const chain = D.wordTable[f[0]] || chains[0] || 'its main chain';
  const chain2 = D.wordTable[f[1]] || chain;
  const gas = gasFor(chain);
  const cap = f[3];
  const bridge = f[2] === 1;
  const fund = cap + 20;
  return {
    app_url: appUrl,
    chain: chain,
    chain2: chain2,
    bridge: bridge,
    capital_usd: cap,
    cost_usd: f[4],
    time_min: f[5],
    withdrawable_code: D.wordTable[f[6]] || 'yes',
    withdrawable: (D.plan_template.withdrawable || {})[D.wordTable[f[6]]] || '',
    verb: D.wordTable[f[7]] || 'deposit',
    spread: f[8] === 1,
    wallet: D.toolTable[f[9]] || '',
    explorer: D.toolTable[f[10]] || '',
    tracker: D.toolTable[f[11]] || '',
    exit: bridge ? bridgeFor(chain) : (D.toolTable[f[10]] || 'the chain\u2019s explorer'),
    hold: f[12],
    gas: gas,
    fund_usd: fund,
    fund_cost: round2(gas + 1),
    week_gas: round2(Math.max(gas, 0.4)),
    exit_cost: round2(gas + (bridge ? 1.4 : 0.8)),
    setup_min: 8 + Math.min(20, chains.length * 3),
  };
}

/* The eight steps a plan renders to, filled from the template in data.js and the plan's own names. */
function renderSteps(plan, row) {
  var t = D.plan_template;
  var fund = plan.bridge ? t.fundBridge : t.fundDirect;
  var action = plan.spread ? t.actionSpread : t.actionDeposit;
  var fill = function (s) {
    return s
      .replace(/\{wallet\}/g, plan.wallet)
      .replace(/\{explorer\}/g, plan.explorer)
      .replace(/\{tracker\}/g, plan.tracker)
      .replace(/\{bridge\}/g, bridgeFor(plan.chain))
      .replace(/\{exit\}/g, plan.exit)
      .replace(/\{app\}/g, row ? row.app_url : plan.app_url)
      .replace(/\{chain\}/g, plan.chain)
      .replace(/\{chain2\}/g, plan.chain2)
      .replace(/\{verb\}/g, plan.verb)
      .replace(/\{hold\}/g, plan.hold)
      .replace(/\{fund\}/g, plan.fund_usd)
      .replace(/\{cap\}/g, plan.capital_usd)
      .replace(/\{setupTime\}/g, plan.setup_min)
      .replace(/\{fundCost\}/g, plan.fund_cost.toFixed(2))
      .replace(/\{gas\}/g, plan.gas.toFixed(2))
      .replace(/\{weekGas\}/g, plan.week_gas.toFixed(2))
      .replace(/\{exitCost\}/g, plan.exit_cost.toFixed(2));
  };
  return t.steps.map(function (s, i) {
    return { text: fill(s === '{fund}' ? fund : s === '{action}' ? action : s), cost: fill(t.costs[i] || ''), time: fill(t.times[i] || '') };
  });
}

/** The protocol's page to open, keyed by its slug: the snapshot's own source, DefiLlama. The snapshot has
 *  no app URL, so the plan points at a page that exists for every slug rather than an invented domain. */
function appUrl(slug) {
  return 'https://defillama.com/protocol/' + String(slug).replace(/[^a-z0-9-]/gi, '').toLowerCase();
}

/* Chain gas in USD for one transaction, by the chain's own name: the rule the board was priced with. */
function gasFor(chain) {
  const c = String(chain).toLowerCase();
  for (const k in D.gas) if (c.indexOf(k) >= 0) return D.gas[k];
  if (c.indexOf('ethereum') >= 0) return 4;
  return 1;
}

/* A bridge for a chain, named where it is the tool a farmer actually opens. */
function bridgeFor(chain) {
  const c = String(chain).toLowerCase();
  if (c.indexOf('base') >= 0 || c.indexOf('optimism') >= 0 || c.indexOf('op ') >= 0) return 'the official OP Stack bridge, else Across (across.to)';
  if (c.indexOf('arbitrum') >= 0) return 'the Arbitrum bridge (bridge.arbitrum.io), else Across (across.to)';
  if (c.indexOf('solana') >= 0) return 'the Wormhole Portal bridge (portalbridge.com)';
  if (c.indexOf('polygon') >= 0) return 'the Polygon Portal (portal.polygon.technology)';
  if (c.indexOf('ethereum') >= 0) return 'the native rollup bridge, else Across or Stargate (stargate.finance)';
  return 'Stargate (stargate.finance) or Across (across.to)';
}

function ageDays(listed) {
  if (!listed) return null;
  const t = Date.parse(listed);
  if (isNaN(t)) return null;
  const asOf = Date.parse(D.as_of);
  const from = isNaN(asOf) ? Date.now() : asOf;
  return Math.max(0, Math.round((from - t) / 86400000));
}

function round2(n) { return Math.round(n * 100) / 100; }

/* The board, decoded once and kept in rank order; the views filter and re-sort copies of it. */
const ROWS = D.rows.map(decodeRow);

/* The live-token comparables the model learned a multiple from, for the detail view's own table. */
const LIVE = (D.live || []).map(function (l) {
  return { slug: l.s, name: l.n, category: l.c, chains: l.ch, tvl_usd: l.t, mcap_usd: l.m, change_7d: l.d7, multiple: l.t > 0 ? l.m / l.t : null };
});

/* A row's comparables: the live protocols nearest it in TVL, which is the model's own nearest-comparable
 * rule, recomputed here so the detail view can show the real numbers behind a row without fetching them. */
function comparablesFor(row, k) {
  k = k || 6;
  return LIVE.slice()
    .sort(function (a, b) { return Math.abs(log10(a.tvl_usd) - log10(row.tvl_usd)) - Math.abs(log10(b.tvl_usd) - log10(row.tvl_usd)); })
    .slice(0, k);
}
function log10(n) { return Math.log(Math.max(1, n)) / Math.LN10; }

window.RADAR_MODEL = { D: D, ROWS: ROWS, LIVE: LIVE, decodeRow: decodeRow, renderSteps: renderSteps, comparablesFor: comparablesFor, appUrl: appUrl, gasFor: gasFor, bridgeFor: bridgeFor };
