/* app.js — the page's wiring: the header, the three views, the filters, and the detail drawer.
 *
 * Nothing here fetches. The whole page is window.RADAR in data.js, decoded by model.js, rendered by board.js
 * and method.js. This file switches between the board and the two written views, keeps the filters and the
 * URL hash in step, and opens a protocol's detail from any row.
 */
'use strict';

(function () {
  const M = window.RADAR_MODEL;
  const B = window.RADAR_BOARD;
  const D = M.D;
  const $ = (id) => document.getElementById(id);

  /* The views: the board, the method, and the limits. Reachable from the header and from the URL hash. */
  const VIEWS = {
    board: () => null,
    method: () => window.RADAR_METHOD.methodHtml(),
    limits: () => window.RADAR_METHOD.limitsHtml(),
  };

  function show(view, slug) {
    view = VIEWS[view] ? view : 'board';
    for (const name of Object.keys(VIEWS)) {
      const el = $('view-' + name);
      if (!el) continue;
      const hidden = name !== view;
      el.hidden = hidden;
      if (!hidden && name !== 'board') el.innerHTML = VIEWS[name]();
    }
    if (view === 'board') renderBoard();
    for (const b of document.querySelectorAll('.views button')) {
      b.setAttribute('aria-pressed', String(b.dataset.view === view));
    }
    if (slug) openDetail(slug); else closeDetail();
    location.hash = view === 'board' ? '#board' : '#' + view;
  }

  /* ---- the board ----------------------------------------------------------------------------------- */

  function renderBoard() {
    B.renderHead($('head'), (key) => {
      const s = { rank: 'rank', effort_rank: 'effort_rank', implied_value_usd: 'value', token_odds: 'odds', tvl_usd: 'tvl' }[key];
      B.state.sort = s;
      $('sort').value = s === 'implied_value_usd' ? 'value' : s;
      renderBoard();
    });
    const rows = B.visible();
    const tbody = $('rows');
    tbody.innerHTML = rows.map((r) => '<tr data-slug="' + r.slug + '" tabindex="0">' + B.rowHtml(r) + '</tr>').join('');
    $('count').textContent = rows.length + ' of ' + M.ROWS.length + ' protocols';
    $('empty').hidden = rows.length > 0;
    for (const tr of tbody.querySelectorAll('tr')) {
      tr.addEventListener('click', () => openDetail(tr.dataset.slug));
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') openDetail(tr.dataset.slug); });
    }
  }

  /* ---- the header and the facts -------------------------------------------------------------------- */

  function renderMeta() {
    $('meta-snapshot').textContent = 'snapshot ' + D.as_of;
    $('meta-source').textContent = (D.source || 'the snapshot') + ' \u00b7 ' + M.ROWS.length + ' pre-token protocols';
    const top = M.ROWS.slice().sort((a, b) => a.effort_rank - b.effort_rank)[0];
    $('facts').innerHTML = [
      ['Rows on the board', String(M.ROWS.length)],
      ['Watchlist covered', String(D.watchlist_size)],
      ['Live comparables', String(M.LIVE.length)],
      ['Out-of-fold rho', D.fit.oof_rho.toFixed(3)],
      ['Best week by effort', top ? '#' + top.effort_rank + ' ' + top.name : '\u2014'],
    ].map((p) => '<div class="fact"><b>' + B.esc(p[1]) + '</b><span>' + B.esc(p[0]) + '</span></div>').join('');
  }

  /* ---- the detail drawer --------------------------------------------------------------------------- */

  function openDetail(slug) {
    const r = M.ROWS.find((x) => x.slug === slug);
    if (!r) return;
    $('detail-eyebrow').textContent = 'rank #' + r.rank + ' \u00b7 effort #' + r.effort_rank;
    $('detail-name').textContent = r.name;
    $('detail-sub').innerHTML = B.esc(r.category || 'category not stated') + ' \u00b7 ' + r.chain_count + ' chain' + (r.chain_count === 1 ? '' : 's') + ' \u00b7 TVL ' + B.usd(r.tvl_usd);
    $('detail-body').innerHTML = B.detailHtml(r);
    $('detail').hidden = false;
    $('detail').setAttribute('data-slug', slug);
    for (const tr of $('rows').querySelectorAll('tr')) tr.setAttribute('data-selected', String(tr.dataset.slug === slug));
  }
  function closeDetail() { $('detail').hidden = true; }

  /* ---- filters ------------------------------------------------------------------------------------- */

  function fillCategories() {
    const cats = Array.from(new Set(M.ROWS.map((r) => r.category).filter(Boolean))).sort();
    $('cat').innerHTML = '<option value="">All categories</option>' + cats.map((c) => '<option value="' + B.esc(c) + '">' + B.esc(c) + '</option>').join('');
  }

  function wire() {
    for (const b of document.querySelectorAll('.views button')) {
      b.addEventListener('click', () => show(b.dataset.view));
    }
    $('detail-close').addEventListener('click', () => { closeDetail(); history.replaceState(null, '', '#board'); });
    $('reset').addEventListener('click', () => {
      for (const id of ['q', 'cat', 'chains', 'band', 'conf']) { $(id).value = ''; B.state[id === 'q' ? 'q' : id] = ''; }
      renderBoard();
    });
    $('sort').addEventListener('change', (e) => { B.state.sort = e.target.value; renderBoard(); });
    $('q').addEventListener('input', (e) => { B.state.q = e.target.value; renderBoard(); });
    for (const id of ['cat', 'chains', 'band', 'conf']) {
      $(id).addEventListener('change', (e) => { B.state[id] = e.target.value; renderBoard(); });
    }
  }

  /* ---- start --------------------------------------------------------------------------------------- */

  function start() {
    renderMeta();
    fillCategories();
    wire();
    const m = /^#(?:protocol\/)?([\w-]+)$/.exec(location.hash || '');
    const h = (location.hash || '').replace('#', '');
    if (VIEWS[h]) show(h);
    else if (m) { show('board', m[1]); }
    else show('board');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
