/* method.js — the method view and the limits view.
 *
 * What the radar is allowed to claim, in the page itself: the fitted coefficients, the out-of-fold rank
 * correlation with its interval, the rule that turns size and activity into an odds of a token, the effort
 * formula written out in words, and the three things the radar cannot know.
 */
'use strict';

(function () {
  const M = window.RADAR_MODEL;
  const D = M.D;
  const fit = D.fit;

  const pct = (n) => (n == null ? 'n/a' : (n * 100).toFixed(1) + '%');
  const f3 = (n) => (n == null ? 'n/a' : Number(n).toFixed(3));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function methodHtml() {
    const coefs = fit.names.map((n, i) => ({ name: n, beta: fit.beta[i] }))
      .sort((a, b) => Math.abs(b.beta) - Math.abs(a.beta));
    return (
      '<div class="lede"><div>' +
      '<h1>How the radar is built, and how far it can be trusted</h1>' +
      '<p id="lede-text">The model fits a log-linear regression on the snapshot\u2019s comparables — protocols that ' +
      'already trade a token, so their market cap over their TVL is a real multiple — with a ridge penalty chosen ' +
      'by cross-validation. Its honest score is the out-of-fold rank correlation, and every row carries an interval ' +
      'from the fit\u2019s own residual spread, because a single number would invite a precision the data does not ' +
      'support. The effort rank is a second, separate claim: the same reward divided by what a week of farming ' +
      'actually costs.</p></div>' +
      '<div class="facts">' +
      facts([['Comparables fitted on', String(fit.n_comparables)], ['Penalty, by CV', 'lambda = ' + fit.lambda],
        ['In-sample rho (not the claim)', f3(fit.in_sample_rho)], ['Out-of-fold rho, 5-fold', f3(fit.oof_rho)],
        ['Its interval', f3(fit.oof_rho_low) + ' to ' + f3(fit.oof_rho_high)], ['Residual spread, log space', f3(fit.resid_sd)]]) +
      '</div></div>' +

      sec('The interval is the honesty', [
        para('A point estimate hides how little one day of data says. Each row\u2019s implied value is a point, but the ' +
          'page publishes the range as well: the point times e<sup>\u2212z\u00b7sd</sup> and e<sup>+z\u00b7sd</sup>, with sd the ' +
          'out-of-fold residual standard deviation (' + f3(fit.resid_sd) + ' in log space) and z = ' + f3(D.fit.interval_z) + ' ' +
          '(the 80% interval). The result is a band of about ' + D.loMult.toFixed(2) + 'x to ' + D.hiMult.toFixed(2) + 'x around ' +
          'every point. That is wide, and it is meant to be: the comparables themselves spread over a factor of thirty.'),
        para('The board shows the range rather than the point wherever a reader would otherwise read a single number as a fact.'),
      ]) +

      sec('What moves a row: the fitted coefficients', [
        para('These are the ridge coefficients on log(market cap), from log TVL, log age, the seven-day change, the ' +
          'log chain count and the category indicators. A coefficient is the change in log implied value for a one-unit ' +
          'change in the term, with the others held still.'),
        '<table class="mini"><thead><tr><th>Term</th><th>Coefficient</th></tr></thead><tbody>' +
        coefs.map((c) => '<tr><td class="mono">' + esc(c.name) + '</td><td class="num">' + (c.beta >= 0 ? '+' : '') + f3(c.beta) + '</td></tr>').join('') +
        '</tbody></table>',
        para('The penalty was chosen over a grid by five-fold cross-validation; the fold mean is reported, not the ' +
          'single best seed. The in-sample figure is printed only so it can be ignored: it is inflated by the fit ' +
          'seeing the data, and the out-of-fold figure is the one this radar stands behind.'),
      ]) +

      sec('The odds of a token, and the effort formula in words', [
        para('The odds are a stated rule, not a fitted probability. A logistic fit of "does this protocol have a token" ' +
          'scored barely above chance out of fold, so the radar does not use one. Instead the odds rise with size ' +
          '(a protocol above the comparables\u2019 own TVL floor almost certainly has a token coming), with age (a ' +
          'protocol that has traded for years and still has none moves the other way), and with category (RWA, ' +
          'DeFi infrastructure and restaking have raised tokens at the highest rates). The rule is printed here so a ' +
          'reader can disagree with it and still read the board.'),
        '<div class="formula">odds = clamp(0.05, 0.95, base(category) + 0.30\u00b7log10(TVL / 1e6)/3 + 0.20\u00b7(mature ? \u22120.15 : 0.15))</div>',
        para('Effort rank asks a different question and gets its own answer. It is the reward potential \u2014 the ' +
          'implied value weighted by the odds a token arrives \u2014 divided by a cost proxy that is the gas of the ' +
          'protocol\u2019s own chain, times a step factor for how many moves the plan needs, times a bridge factor ' +
          'when the plan crosses chains, times a category factor for how much of a week the protocol\u2019s own ' +
          'mechanics take. Two protocols with the same implied value but very different effort are not the same ' +
          'recommendation, and this second rank is where that difference shows.'),
        '<div class="formula">effort = implied_value \u00b7 (0.35 + odds) \u00f7 (chain_gas \u00b7 step_factor \u00b7 bridge_factor \u00b7 category_factor)</div>',
      ]) +

      sec('The comparables', [
        para('Every row\u2019s multiple is inherited from live protocols nearest it in TVL: their market cap over their ' +
          'TVL. The detail view prints those comparables with their real numbers, so a reader can see exactly which ' +
          'protocols a row is priced against and decide whether they are the right ones.'),
      ])
    );
  }

  function limitsHtml() {
    return (
      '<div class="lede"><div>' +
      '<h1>What this radar cannot know</h1>' +
      '<p id="lede-text">A dashboard that claims no limits is not more reliable, it is just less careful. These are ' +
      'the three things this one is built not to hide. They are on the page because a reader deciding where to spend ' +
      'a week needs to know what the numbers are not.</p></div></div>' +
      sec('1. The snapshot is one day', [
        para('The whole radar is fitted on a single day of the snapshot\u2019s data. A protocol\u2019s TVL, its chain count ' +
          'and its seven-day change are one reading each. A week from now the board would reorder, and not only because ' +
          'the model changed: the inputs did. Nothing here is a time series, and no row carries a trend.'),
      ]) +
      sec('2. It cannot see a team\u2019s intent', [
        para('The model reads size, age, activity and category. It cannot read a roadmap, a Discord, a foundation, or a ' +
          'founder\u2019s decision to launch a token next month or never. A protocol can score high here and have no ' +
          'intention of ever issuing a token; a low-scoring one can announce tomorrow. The odds column is a base rate ' +
          'over comparables, not a prediction about any team.'),
      ]) +
      sec('3. A high score is not a recommendation to deposit', [
        para('The implied value is what the model thinks a protocol could be worth if a token existed, fitted from other ' +
          'protocols. The effort rank is a cost-to-reward ratio, not a return. Neither accounts for smart-contract risk, ' +
          'the chance a plan simply does not work, or the chance the snapshot is wrong. Do not put money into a protocol ' +
          'because it sits at the top of this list; use the list to decide what to read next.'),
      ]) +
      sec('What the radar does claim', [
        para('It claims an honest out-of-fold rank correlation of ' + f3(fit.oof_rho) + ' (interval ' +
          f3(fit.oof_rho_low) + ' to ' + f3(fit.oof_rho_high) + ') between what it ranks and what a protocol later turned ' +
          'out to be worth, on the same kind of protocols the comparables come from. That is a weak but real signal, and ' +
          'the interval says exactly how weak. The effort rank is a stated formula, not a fitted one, and its inputs are ' +
          'all printed on the row it scores.'),
      ])
    );
  }

  function facts(pairs) { return pairs.map((p) => '<div class="fact"><b>' + esc(p[1]) + '</b><span>' + esc(p[0]) + '</span></div>').join(''); }
  function sec(title, body) { return '<div class="detail-section"><h2>' + title + '</h2>' + body.join('') + '</div>'; }
  function para(t) { return '<p class="cost">' + t + '</p>'; }
  function tableHtml(cols, rows) {
    return '<table class="mini"><thead><tr>' + cols.map((c) => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((r) => '<tr>' + r.map((c, i) => '<td' + (i ? ' class="num"' : '') + '>' + esc(c) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table>';
  }

  window.RADAR_METHOD = { methodHtml: methodHtml, limitsHtml: limitsHtml, tableHtml: tableHtml };
})();
