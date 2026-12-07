/* board.js — the board view and the detail view.
 *
 * The board is one table over window.RADAR_MODEL.ROWS: sortable by either rank (or by the raw value, odds
 * or TVL), filterable by category, chain count, TVL band and confidence, and searchable. Every row opens a
 * detail view that shows the protocol's terms, its interval, the comparables behind it with their real
 * numbers, and its farm plan step by step with the named tools and the cost each step carries.
 */
'use strict';

(function () {
  const M = window.RADAR_MODEL;
  const ROWS = M.ROWS;

  const HEAD = [
    { key: 'rank', label: 'Value rank', num: true },
    { key: 'effort_rank', label: 'Effort rank', num: true },
    { key: 'name', label: 'Protocol' },
    { key: 'category', label: 'Category' },
    { key: 'tvl_usd', label: 'TVL', num: true },
    { key: 'chains', label: 'Chains', num: true },
    { key: 'implied_value_usd', label: 'Implied value, and the range', num: true },
    { key: 'token_odds', label: 'Odds of a token', num: true },
    { key: 'confidence', label: 'Confidence' },
  ];

  const state = { sort: 'rank', q: '', cat: '', chains: '', band: '', conf: '' };

  /* ---- formatting --------------------------------------------------------------------------------- */

  function usd(n) {
    if (n == null) return 'n/a';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  const pct = (n) => (n == null ? 'n/a' : Math.round(n * 100) + '%');
  const signed = (n) => (n == null ? 'n/a' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%');

  /* ---- filtering and sorting ---------------------------------------------------------------------- */

  function inBand(tvl) {
    if (!state.band) return true;
    const [lo, hi] = state.band.split('-').map(Number);
    return tvl >= lo * 1e6 && tvl < hi * 1e6;
  }
  function inChains(n) {
    if (!state.chains) return true;
    if (state.chains === '1') return n === 1;
    if (state.chains === '2-3') return n >= 2 && n <= 3;
    if (state.chains === '4-6') return n >= 4 && n <= 6;
    return n >= 7;
  }
  function matches(r) {
    if (state.cat && r.category !== state.cat) return false;
    if (state.conf && r.confidence !== state.conf) return false;
    if (!inBand(r.tvl_usd) || !inChains(r.chain_count)) return false;
    if (state.q) {
      const hay = (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase();
      if (hay.indexOf(state.q.toLowerCase()) < 0) return false;
    }
    return true;
  }
  function visible() {
    const out = ROWS.filter(matches);
    const s = state.sort;
    const dir = s === 'rank' || s === 'effort_rank' ? 1 : -1;
    const key = { value: 'implied_value_usd', odds: 'token_odds', tvl: 'tvl_usd' }[s] || s;
    out.sort((a, b) => {
      const x = a[key], y = b[key];
      if (typeof x === 'string' || typeof y === 'string') return dir * String(x).localeCompare(String(y));
      return dir * (x - y) || a.rank - b.rank;
    });
    return out;
  }

  /* ---- the board table ----------------------------------------------------------------------------- */

  function renderHead(el, onSort) {
    el.innerHTML = '';
    for (const h of HEAD) {
      const th = document.createElement('th');
      const b = document.createElement('button');
      b.textContent = h.label + (state.sort === h.key || state.sort === mapSort(h.key) ? ' \u25BE' : '');
      b.addEventListener('click', () => onSort(h.key));
      th.appendChild(b);
      el.appendChild(th);
    }
    const th = document.createElement('th');
    th.textContent = 'A week of farm effort';
    el.appendChild(th);
  }
  function mapSort(key) {
    return key === 'implied_value_usd' ? 'value' : key;
  }

  function rowHtml(r) {
    const chg = r.change_7d == null ? 'n/a' : (r.change_7d >= 0 ? ' pos' : ' neg');
    const chgTxt = r.change_7d == null ? '' : ' <span class="' + chg + '">' + signed(r.change_7d) + '</span>';
    const lo = usd(r.implied_low_usd), hi = usd(r.implied_high_usd);
    return (
      '<td class="num">' + r.rank + '</td>' +
      '<td class="num">' + r.effort_rank + '</td>' +
      '<td><div class="name"><b>' + esc(r.name) + '</b><span class="sub">' + esc(r.slug) + ' &middot; listed ' + esc(r.listed_at || 'n/a') + chgTxt + '</span></div></td>' +
      '<td>' + esc(r.category || '\u2014') + '</td>' +
      '<td class="num">' + usd(r.tvl_usd) + '</td>' +
      '<td class="num" title="' + esc(r.chains.join(', ')) + '">' + r.chain_count + '</td>' +
      '<td><div class="implied"><span class="num">' + usd(r.implied_value_usd) + '</span>' +
        '<span class="bar" title="between ' + lo + ' and ' + hi + '"><i style="width:' + barWidth(r) + '%"></i></span></div>' +
        '<span class="cost">' + lo + ' to ' + hi + '</span></td>' +
      '<td class="num">' + pct(r.token_odds) + '</td>' +
      '<td><span class="pill ' + r.confidence + '">' + r.confidence + '</span></td>' +
      '<td><div class="effort"><span class="num">#' + r.effort_rank + '</span><span class="cost">' + usd(r.farm ? r.farm.cost_usd : 0) + ' &middot; ' + (r.farm ? r.farm.time_min : 0) + ' min</span></div></td>'
    );
  }
  /* The bar shows how wide the interval is: a narrow interval is a confident row, within its band. */
  function barWidth(r) {
    const m = r.implied_low_usd > 0 ? r.implied_high_usd / r.implied_low_usd : 40;
    return Math.max(8, Math.min(100, Math.round(100 / Math.sqrt(m)))); 
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ---- the detail view ----------------------------------------------------------------------------- */

  function detailHtml(r) {
    const p = r.farm || {};
    const steps = p.app_url ? M.renderSteps(p, r) : [];
    const comps = M.comparablesFor(r, 6);
    const why_here = effortReason(r);
    return (
      '<div class="detail-section"><h3>The terms</h3>' +
      '<div class="equation">' +
        eq('App', '<a href="' + esc(r.app_url) + '" rel="noopener">' + esc(r.app_url) + '</a>') +
        eq('Category', esc(r.category || 'not stated')) +
        eq('Chains', esc(r.chains.join(', ')) + ' (' + r.chain_count + ')') +
        eq('TVL', usd(r.tvl_usd)) +
        eq('Listed', esc(r.listed_at || 'n/a') + (r.age_days != null ? ' &middot; ' + r.age_days + ' days' : '')) +
        eq('7-day change', signed(r.change_7d)) +
        eq('Base multiple (value / TVL)', r.base_multiple == null ? 'n/a' : r.base_multiple.toFixed(2) + 'x') +
      '</div></div>' +

      '<div class="detail-section"><h3>What it might be worth, and how little we know</h3>' +
      '<p class="cost">Value rank #' + r.rank + ' &middot; effort rank #' + r.effort_rank + ' &middot; confidence <b>' + r.confidence + '</b></p>' +
      '<div class="equation">' +
        eq('Implied value', '<b>' + usd(r.implied_value_usd) + '</b>') +
        eq('The interval', usd(r.implied_low_usd) + ' to ' + usd(r.implied_high_usd)) +
        eq('How wide', (r.interval_mult ? r.interval_mult + 'x either way' : 'n/a') + ' &middot; ' + pct(r.token_odds) + ' odds of a token') +
        eq('This row, in words', '<span class="cost">' + esc(confidenceWhy(r)) + '</span>') +
      '</div></div>' +

      '<div class="detail-section"><h3>Why effort rank ' + r.effort_rank + ', and not the row below</h3>' +
      '<p class="cost">' + esc(why_here) + '</p></div>' +

      '<div class="detail-section"><h3>The comparables behind it, with the real numbers</h3>' +
      '<p class="cost">The model learns a multiple from protocols that already trade. These are the ones ' +
      'nearest this one in TVL; their market cap over their TVL is the multiple the row inherits.</p>' +
      '<table class="mini"><thead><tr><th>Live protocol</th><th>TVL</th><th>Market cap</th><th>Multiple</th></tr></thead><tbody>' +
      comps.map((c) => '<tr><td>' + esc(c.name) + '</td><td class="num">' + usd(c.tvl_usd) + '</td><td class="num">' + usd(c.mcap_usd) + '</td><td class="num">' + (c.multiple == null ? 'n/a' : c.multiple.toFixed(2) + 'x') + '</td></tr>').join('') +
      '</tbody></table></div>' +

      '<div class="detail-section"><h3>The farm plan, step by step</h3>' +
      '<p class="cost">' + esc(planPreamble(p, r)) + '</p>' +
      '<ol class="steps">' +
      steps.map((s, i) => '<li><b>Step ' + (i + 1) + '</b>' + esc(s.text) + '<span class="cost">' + esc(s.cost) + ' &middot; ' + esc(s.time) + '</span></li>').join('') +
      '</ol>' +
      '<p class="cost">' + esc(planMoney(p)) + '</p></div>'
    );
  }
  function eq(k, v) { return '<div><span>' + k + '</span><span>' + v + '</span></div>'; }

  function confidenceWhy(r) {
    if (r.confidence === 'high') return 'Its TVL sits inside the range the live comparables covered, so the model is reading it where it was trained, and its nearest neighbours cluster tightly.';
    if (r.confidence === 'medium') return 'Its TVL is inside the training range but its nearest comparables spread out, so the multiple could move by a category-step.';
    return 'Its TVL sits outside the range the live comparables covered, so the model is extrapolating: the real multiple could be far from the fitted one, in either direction.';
  }

  /* Why this row's effort rank differs from its value rank: what the cost proxy charged it. */
  function effortReason(r) {
    const p = r.farm || {};
    const step = r.rank - r.effort_rank;
    const dir = step > 0 ? 'rises' : step < 0 ? 'falls' : 'holds';
    const bits = [];
    bits.push('Value rank #' + r.rank + ', effort rank #' + r.effort_rank + ': the row ' + dir + ' by ' + Math.abs(step) + ' places once the week\u2019s cost is divided out.');
    bits.push('It carries ' + r.chain_count + ' chain' + (r.chain_count === 1 ? '' : 's') + (p.bridge ? ' and needs a bridge' : ' and needs no bridge') + ', so a week costs about ' + usd(p.cost_usd || 0) + ' and ' + (p.time_min || 0) + ' minutes of gas-and-signing time across ' + (p.setup_min || 8) + ' minutes of setup.');
    bits.push('The reward it is divided into is its implied value of ' + usd(r.implied_value_usd) + ' weighted by a ' + pct(r.token_odds) + ' chance a token arrives at all.');
    /* The reader's own question: why this row, and not the one just below it in effort. Name that row and
     * the concrete difference — reward, cost, or chains — that decides between the two. */
    const next = ROWS.slice().sort((a, b) => a.effort_rank - b.effort_rank).find((x) => x.effort_rank === r.effort_rank + 1);
    if (next) {
      const np = next.farm || {};
      const myReward = r.implied_value_usd * r.token_odds;
      const itsReward = next.implied_value_usd * next.token_odds;
      const rewardRatio = itsReward > 0 ? myReward / itsReward : null;
      const bits2 = [];
      bits2.push('Against #' + next.effort_rank + ' ' + next.name + ' directly below it:');
      bits2.push('that row\u2019s reward potential is ' + usd(itsReward) + ' against this row\u2019s ' + usd(myReward) + (rewardRatio ? ' (this row ' + rewardRatio.toFixed(2) + 'x its weight)' : '') + ',');
      bits2.push('against ' + next.chain_count + ' chain' + (next.chain_count === 1 ? '' : 's') + ' and about ' + usd(np.cost_usd || 0) + ' a week there, versus ' + r.chain_count + ' chain' + (r.chain_count === 1 ? '' : 's') + ' and ' + usd(p.cost_usd || 0) + ' here.');
      bits2.push(myReward >= itsReward && (np.cost_usd || 0) >= (p.cost_usd || 0)
        ? 'So this row wins on both sides, and the place above is its own, not a tie broken by a rounding.'
        : myReward >= itsReward
        ? 'So it earns its higher place on reward: more potential per week, even though it is the dearer row to run.'
        : 'So it earns its higher place on cost, not on reward: it is the cheaper week, and the row below is the richer one to run if the week is free.');
      return bits.concat(bits2.join(' ')).join(' ');
    }
    return bits.join(' ');
  }

  function planPreamble(p, r) {
    return 'Capital at risk: ' + usd(p.fund_usd || 0) + ' on ' + p.chain + ', of which the protocol takes ' +
      usd(p.capital_usd || 0) + ' to use and about ' + usd(p.fund_cost || 0) + ' goes to gas.';
  }
  function planMoney(p) {
    if (p.withdrawable === 'yes') return 'Every step here can be withdrawn: the deposit is a supply, a stake or a liquidity position you can exit, not a fee. A week costs you roughly ' + usd(p.week_gas || 0) + ' of gas; exiting costs about ' + usd(p.exit_cost || 0) + '.';
    if (p.withdrawable === 'part') return 'The capital is withdrawable, but part of the position should stay through the snapshot window or a points season restarts; gas for a week is about ' + usd(p.week_gas || 0) + ' and exiting about ' + usd(p.exit_cost || 0) + '.';
    return 'This plan can need money that is not withdrawable on the day you decide to leave, or a step that pays a fee. Read the deposit step before funding it; gas for a week is about ' + usd(p.week_gas || 0) + '.';
  }

  window.RADAR_BOARD = { state: state, visible: visible, renderHead: renderHead, rowHtml: rowHtml, detailHtml: detailHtml, esc: esc, usd: usd };
})();
