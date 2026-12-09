// Token Radar's dashboard: ranked board, detail view, model sandbox. Data comes from
// data.js (window.RADAR), the same board the gate reads. The model lives here too, in
// impliedOf, reading its constants from DATA.model. State lives in the URL hash.

(function () {
  var DATA = window.RADAR;
  if (!DATA || !DATA.rows) {
    document.getElementById('board').textContent = 'No radar data: data.js did not load.';
    return;
  }

  // ---- the model, as the dashboard states it -----------------------------------------
  // The constants come from data.js (DATA.model): the same ones the build scored with.
  var MODEL = DATA.model;
  // One muted colour per category family, for the dot in the table. Calm tones only.
  var CAT_COLORS = [
    ['risk curator', '#c9a227'], ['capital allocator', '#c9a227'], ['curator', '#c9a227'],
    ['dex', '#34c98e'], ['perpetual', '#d67ba0'], ['derivative', '#d67ba0'],
    ['lend', '#6ea8d8'], ['cdp', '#6ea8d8'], ['collateral', '#6ea8d8'],
    ['rwa', '#a78bda'], ['yield', '#d99a55'], ['leveraged farm', '#d99a55'],
    ['staking', '#7fb3c0'], ['restak', '#7fb3c0'], ['bridge', '#a8a8a8']
  ];
  function catColor(c) {
    var s = (c || '').toLowerCase();
    for (var i = 0; i < CAT_COLORS.length; i++) if (s.indexOf(CAT_COLORS[i][0]) !== -1) return CAT_COLORS[i][1];
    return '#a2b7aa';
  }
  function ageDays(asOf, listedAt) {
    if (!listedAt) return null;
    var a = Date.parse(asOf + 'T00:00:00Z'), b = Date.parse(listedAt + 'T00:00:00Z');
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.max(0, Math.floor((a - b) / 86400000));
  }
  // One protocol's implied value: size curve x token odds x growth x maturity x chains.
  function impliedOf(row, model) {
    var age = row.age_days;
    var logTvl = Math.log10(Math.max(row.tvl_usd, 1));
    var curveBase = Math.pow(10, model.curve_intercept + model.curve_slope * logTvl) * model.curve_scale;
    var ageForOdds = age === null ? model.odds_null_age_days : age;
    var logit = model.odds_intercept
      + model.odds_tvl * ((logTvl - model.odds_tvl_mean) / model.odds_tvl_sd)
      + model.odds_age * ((ageForOdds - model.odds_age_mean) / model.odds_age_sd)
      + model.odds_chains * ((Math.log1p(Math.max((row.chains || []).length, 0)) - model.odds_chains_mean) / model.odds_chains_sd)
      + model.odds_null_age * (age === null ? 1 : 0);
    var oddsRaw = 1 / (1 + Math.exp(-logit));
    var odds = model.odds_blend * oddsRaw + (1 - model.odds_blend) * model.odds_plateau;
    var growth = row.change_7d === null ? 0 : Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var ageForModel = age === null ? model.unknown_age_days : age;
    var maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var chainMult = 1 + Math.min(Math.max((row.chains || []).length - 1, 0), model.chain_max_steps) * model.chain_step;
    var implied = Math.max(1, Math.round(curveBase * odds * growthMult * maturityMult * chainMult));
    return {
      curveBase: curveBase, oddsRaw: oddsRaw, odds: odds, growthPct: growth, growthMult: growthMult,
      maturityMult: maturityMult, chainMult: chainMult, age: age, implied: implied,
      p25: Math.round(implied * model.band_lo), p75: Math.round(implied * model.band_hi)
    };
  }

  // One farm position, costed like the build; recomputed live so the sandbox moves it.
  function farmOf(v, r) {
    var cap = r.tvl_usd >= 5e9 ? 250 : r.tvl_usd >= 1e9 ? 150 : r.tvl_usd >= 1e8 ? 100 : 50;
    var hold = r.age_days === null ? 30 : r.age_days < 180 ? 60 : r.age_days < 365 ? 45 : 30;
    var exp = v.implied * v.odds * MODEL.farm_drop_share;
    var cost = (cap >= 150 ? 8 : 4) + 2 * hold / 7;
    var hours = hold * 24 + 1;
    var net = exp - cost;
    var perHour = net / hours;
    return { expected: exp, cost: cost, hours: hours, net: net, perHour: perHour, verdict: perHour >= MODEL.farm_hurdle ? 'FARM' : 'SKIP' };
  }
  function fmtHour(n) { return '$' + (Math.abs(n) >= 100 ? Math.round(n) : n.toFixed(2)) + '/h'; }

  // export: the visible board as a file, no network
  function download(name, text, type) {
    var a = el('a', { href: URL.createObjectURL(new Blob([text], { type: type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function csvCell(s) { s = String(s == null ? '' : s); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function exportCSV() {
    var lines = sortedRows(visibleRows()).map(function (x, i) {
      var r = x.row, v = x.live;
      return [isSandboxed() ? i + 1 : r.rank, csvCell(r.name), csvCell(r.category || ''), csvCell((r.chains || []).join(';')), r.tvl_usd, v.implied, v.p25, v.p75, v.odds.toFixed(4), r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days].join(',');
    });
    download('token-radar-board.csv', 'rank,name,category,chains,tvl_usd,implied_value_usd,implied_p25_usd,implied_p75_usd,token_odds,change_7d,age_days\n' + lines.join('\n'), 'text/csv');
  }
  function exportJSON() {
    var rows = sortedRows(visibleRows()).map(function (x, i) {
      var r = x.row, v = x.live;
      return { rank: isSandboxed() ? i + 1 : r.rank, name: r.name, category: r.category, chains: r.chains, tvl_usd: r.tvl_usd, implied_value_usd: v.implied, implied_p25_usd: v.p25, implied_p75_usd: v.p75, token_odds: +v.odds.toFixed(4), change_7d: r.change_7d, age_days: r.age_days };
    });
    download('token-radar-board.json', JSON.stringify(rows, null, 2), 'application/json');
  }

  // formatting
  function chainSummary(chains) {
    var list = chains || [];
    if (list.length === 0) return 'its main chain';
    if (list.length <= 3) return list.join(', ');
    return list.slice(0, 3).join(', ') + ' and ' + (list.length - 3) + ' more';
  }
  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days < 30) return days + 'd';
    if (days < 365) return Math.round(days / 30) + 'mo';
    return (days / 365).toFixed(1) + 'y';
  }
  function fmtMult(n) { return '×' + n.toFixed(2); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // tiny DOM helper
  function el(tag, attrs) {
    var node = document.createElement(tag);
    var children = Array.prototype.slice.call(arguments, 2);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else if (k === 'class') node.className = v;
      else node.setAttribute(k, v === true ? '' : v);
    });
    children.forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) c.forEach(function (x) {
        if (!x) return;
        node.appendChild(typeof x === 'string' ? document.createTextNode(x) : x);
      });
      else if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else node.appendChild(c);
    });
    return node;
  }

  // state
  var state = {
    q: '', category: 'all', chain: 'all', watchlistOnly: false,
    tab: 'pre-token', sort: 'implied', dir: -1, selected: null, liveSelected: null,
    growthWeight: MODEL.growth_weight, curveScale: MODEL.curve_scale
  };
  // The watchlist, embedded in the data so the page can tag its rows exactly as the board does.
  var watchSet = {};
  (DATA.watchlist || []).forEach(function (s) { watchSet[s] = true; });

  function readHash() {
    var h = location.hash.replace(/^#/, '');
    var out = {};
    h.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      if (kv[0]) out[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
    });
    state.q = out.q || '';
    state.category = out.category || 'all';
    state.chain = out.chain || 'all';
    state.watchlistOnly = out.watchlist === '1';
    state.tab = out.tab === 'live' ? 'live' : 'pre-token';
    state.sort = out.sort || 'implied';
    state.dir = out.dir === '1' ? 1 : -1;
    state.selected = out.detail || null;
    state.liveSelected = out.live || null;
    if (out.gw) state.growthWeight = parseFloat(out.gw) || MODEL.growth_weight;
    if (out.ms) state.curveScale = parseFloat(out.ms) || MODEL.curve_scale;
  }
  function writeHash() {
    var parts = [];
    if (state.selected) parts.push('detail=' + encodeURIComponent(state.selected));
    if (state.liveSelected) parts.push('live=' + encodeURIComponent(state.liveSelected));
    if (state.tab === 'live') parts.push('tab=live');
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.category !== 'all') parts.push('category=' + encodeURIComponent(state.category));
    if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.watchlistOnly) parts.push('watchlist=1');
    if (state.sort !== 'implied' || state.dir !== -1) { parts.push('sort=' + state.sort); parts.push('dir=' + (state.dir === 1 ? '1' : '-1')); }
    if (state.growthWeight !== MODEL.growth_weight) parts.push('gw=' + state.growthWeight);
    if (state.curveScale !== MODEL.curve_scale) parts.push('ms=' + state.curveScale);
    var next = parts.length ? '#' + parts.join('&') : '#';
    // Sandboxed embeds (chat previews) can refuse history edits: never let that block the render.
    try { if (location.hash !== next) history.replaceState(null, '', next); } catch (e) { /* hash stays; the view still renders */ }
  }

  function liveModel() {
    return Object.assign({}, MODEL, { growth_weight: state.growthWeight, curve_scale: state.curveScale });
  }
  function isSandboxed() {
    return state.growthWeight !== MODEL.growth_weight || state.curveScale !== MODEL.curve_scale;
  }
  function visibleRows() {
    var model = liveModel();
    var q = state.q.trim().toLowerCase();
    return DATA.rows
      .map(function (r) { return { row: r, live: impliedOf(r, model) }; })
      .filter(function (x) {
        var r = x.row;
        if (state.watchlistOnly && !watchSet[r.slug]) return false;
        if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
        if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) === -1) return false;
        if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
  }
  // The live table filters with the same rules as the ranked board.
  function visibleLive() {
    var q = state.q.trim().toLowerCase();
    return DATA.live.filter(function (p) {
      if (state.watchlistOnly && !watchSet[p.slug]) return false;
      if (state.category !== 'all' && (p.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (p.chains || []).indexOf(state.chain) === -1) return false;
      if (q && (p.name + ' ' + p.slug + ' ' + (p.category || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }
  function sortedRows(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var x = a.row, y = b.row;
      var va, vb;
      if (key === 'implied') { va = a.live.implied; vb = b.live.implied; }
      else if (key === 'tvl') { va = x.tvl_usd; vb = y.tvl_usd; }
      else if (key === 'growth') { va = x.change_7d === null ? -Infinity : x.change_7d; vb = y.change_7d === null ? -Infinity : y.change_7d; }
      else if (key === 'age') { va = x.age_days === null ? -1 : x.age_days; vb = y.age_days === null ? -1 : y.age_days; }
      else { va = x.name.toLowerCase(); vb = y.name.toLowerCase(); }
      if (va < vb) return -dir;
      if (va > vb) return dir;
      return x.slug < y.slug ? -1 : 1;
    });
  }

  // views
  // The scope strip sits below the hero, so the first screen flows question, answer, scope.
  function stats() {
    return el('div', { class: 'stats' }, [
      el('div', { class: 'stat' }, el('b', { class: 'num', text: String(DATA.rows.length) }), el('span', { text: 'protocols ranked' })),
      el('div', { class: 'stat' }, el('b', { class: 'num', text: String(DATA.watchlist_size) }), el('span', { text: 'on the watchlist' })),
      el('div', { class: 'stat' }, el('b', { class: 'num', text: String(DATA.early_size) }), el('span', { text: 'early finds below the floor' })),
      el('div', { class: 'stat' }, el('b', { class: 'num', text: String(DATA.live_size) }), el('span', { text: 'live tokens set aside' }))
    ]);
  }
  function header() {
    return el('header', null,
      el('p', { class: 'eyebrow', text: 'Token launch radar, snapshot ' + DATA.as_of }),
      el('h1', { text: 'Which protocol\u2019s token would be worth the most?' }),
      el('p', { class: 'lede' }, [
        'The board ranks every protocol in the snapshot that ',
        el('strong', { text: 'records no token yet' }),
        ' by what its launch would be worth — a size curve fitted on the tokens that already trade, the odds it ever launches, growth, age and chains. ',
        el('strong', { text: 'The implied value is this entry\u2019s own claim' }),
        ', never a prediction that a token will launch.'
      ])
    );
  }

  function modelPanel() {
    var gw = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(state.growthWeight), 'aria-label': 'Growth weight' });
    var cs = el('input', { type: 'range', min: '0.5', max: '2', step: '0.05', value: String(state.curveScale), 'aria-label': 'Size curve scale' });
    var gwOut = el('output', { text: state.growthWeight.toFixed(2) });
    var csOut = el('output', { text: '×' + state.curveScale.toFixed(2) });
    var formula = el('p', { class: 'formula', text: 'implied = curve(TVL) × odds × (1 + growth × ' + state.growthWeight.toFixed(2) + ') × maturity × chains' });
    var curve = el('p', { class: 'formula', text: 'curve = 10^(2.81 + 0.55 × log10 TVL) · odds = logistic(TVL, age, chains), blended 50/50 with the 0.272 long-run rate' });
    var valid = el('p', { class: 'note', text: 'Held out (70/30, seed 42): the size curve misses by ×1.19; 38% of live values fall in the P25–P75 band; token-odds Brier 0.1565, AUC 0.6966. The odds model is the weaker part — AUC 0.70, below the top entries\u2019 0.80–0.84 — and the range is wide because the curve\u2019s residual spread is about 10×.' });
    var note = el('p', { class: 'note', text: isSandboxed()
      ? 'Sandbox on: the board below is re-ranked with your settings. Submitted: growth 0.50, curve ×1.00.'
      : 'Submitted board: growth 0.50, curve ×1.00.' });
    // Keeps the sandbox readouts in step while a slider is dragged; only the board
    // section is re-ranked, so the drag survives.
    function syncSandbox() {
      gwOut.textContent = state.growthWeight.toFixed(2);
      csOut.textContent = '×' + state.curveScale.toFixed(2);
      formula.textContent = 'implied = curve(TVL) × odds × (1 + growth × ' + state.growthWeight.toFixed(2) + ') × maturity × chains';
      note.textContent = isSandboxed()
        ? 'Sandbox on: the board below is re-ranked with your settings. Submitted: growth 0.50, curve ×1.00.'
        : 'Submitted board: growth 0.50, curve ×1.00.';
    }
    gw.addEventListener('input', function () { state.growthWeight = parseFloat(gw.value); syncSandbox(); writeHash(); refreshBoard(); });
    cs.addEventListener('input', function () { state.curveScale = parseFloat(cs.value); syncSandbox(); writeHash(); refreshBoard(); });
    var reset = el('button', {
      type: 'button', class: 'button', text: 'Reset to the submitted model',
      onclick: function () { state.growthWeight = MODEL.growth_weight; state.curveScale = MODEL.curve_scale; writeHash(); render(); }
    });
    // The sandbox sits under the formulas, before the validation that grades them.
    var sandbox = el('div', { class: 'sandbox' }, [
      el('p', { class: 'sandbox-title', text: 'Try the model' }),
      el('div', null, el('label', null, ['Growth weight ', gwOut]), gw),
      el('div', null, el('label', null, ['Size curve ', csOut]), cs),
      el('div', null, el('label', { text: ' ' }), reset)
    ]);
    return el('section', { class: 'panel', 'aria-label': 'How the value is worked out' },
      el('h2', { text: 'How the value is worked out' }),
      el('p', { class: 'sub', text: 'Every number on this page comes from the snapshot alone. The curve and the odds are fitted on the protocols that already trade; the 50/50 blend is the forward-looking adjustment. No name is ever special-cased, and the sandbox re-runs it live.' }),
      formula,
      curve,
      sandbox,
      valid,
      note
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', placeholder: 'Search a protocol…', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); refreshBoard(); });
    var cat = customSelect('Filter by category',
      [{ value: 'all', label: 'All categories' }].concat(categories.map(function (c) { return { value: c, label: c }; })),
      function () { return state.category; },
      function (v) { state.category = v; writeHash(); refreshBoard(); });
    var ch = customSelect('Filter by chain',
      [{ value: 'all', label: 'All chains' }].concat(chains.map(function (c) { return { value: c, label: c }; })),
      function () { return state.chain; },
      function (v) { state.chain = v; writeHash(); refreshBoard(); });
    var wl = el('input', { type: 'checkbox', checked: state.watchlistOnly ? 'checked' : null, 'aria-label': 'Watchlist only' });
    wl.addEventListener('change', function () { state.watchlistOnly = wl.checked; writeHash(); refreshBoard(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    return el('div', { class: 'controls' }, [
      search, cat, ch,
      el('label', { class: 'check' }, [wl, ' Watchlist only']),
      el('div', { class: 'tabs', role: 'group', 'aria-label': 'Board or live tokens' }, [el('span', { class: 'pill', 'aria-hidden': 'true' }), pre, live]),
      el('div', { class: 'export', role: 'group', 'aria-label': 'Download the visible board' }, [
        el('button', { type: 'button', class: 'button', text: 'CSV', onclick: exportCSV }),
        el('button', { type: 'button', class: 'button', text: 'JSON', onclick: exportJSON })
      ])
    ]);
  }

  // The top-8 strip: the submitted ranking's own leaders, scrolling slowly.
  function ticker() {
    var top = DATA.rows.slice().sort(function (a, b) { return a.rank - b.rank; }).slice(0, 8);
    var items = top.map(function (r) {
      var v = impliedOf(r, MODEL);
      var cls = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      return el('span', { class: 'tick' }, [
        el('b', { text: r.name }), ' ',
        el('span', { class: 'num', text: fmtUsd(v.implied) }), ' ',
        el('span', { class: 'num ' + cls, text: fmtPct(r.change_7d) })
      ]);
    });
    var track = el('div', { class: 'ticker-track' }, items);
    items.forEach(function (it) { track.appendChild(it.cloneNode(true)); });
    return el('div', { class: 'ticker', 'aria-label': 'Top 8 protocols by implied value' }, track);
  }

  // The one spotlight: the current #1 of whatever the board shows (filters and sandbox apply).
  function heroCard() {
    var list = sortedRows(visibleRows());
    if (!list.length) return null;
    var x = list[0];
    var r = x.row;
    var m = liveModel();
    var v = impliedOf(r, m);
    // The top 5 by implied value as small bars, so the hero shows the race, not just the leader.
    var top5 = list.slice().sort(function (a, b) { return impliedOf(b.row, m).implied - impliedOf(a.row, m).implied; }).slice(0, 5);
    var topImplied = top5.length ? impliedOf(top5[0].row, m).implied : 1;
    return el('section', {
      class: 'hero', tabindex: '0', role: 'button',
      'aria-label': 'Top pick: ' + r.name + ', implied value ' + fmtUsd(v.implied) + '. Open the detail view.',
      onclick: function () { state.selected = r.slug; writeHash(); render(); },
      onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); state.selected = r.slug; writeHash(); render(); } }
    }, [
      el('div', { class: 'hero-main' }, [
        el('p', { class: 'hero-tag', text: 'Top pick · Rank 1' + (watchSet[r.slug] ? ' · Watchlist' : '') }),
        el('h2', { text: r.name }),
        el('p', { class: 'hero-sub', text: (r.category || 'A protocol') + ' · ' + chainSummary(r.chains) + ' · ' + fmtAge(r.age_days) + ' with no token' }),
        el('div', { class: 'hero-value' }, [el('b', { class: 'num', text: fmtUsd(v.implied) }), el('span', { text: 'implied value' })]),
        el('p', { class: 'hero-meta', text: 'P25–P75 ' + fmtUsd(v.p25) + '–' + fmtUsd(v.p75) + ' · token odds ' + Math.round(v.odds * 100) + '%' }),
        el('p', { class: 'hero-meta', text: 'TVL ' + fmtUsd(r.tvl_usd) + ' · 7d ' + fmtPct(r.change_7d) + ' · click for the breakdown and the farm plan' })
      ]),
      el('div', { class: 'mini', 'aria-hidden': 'true' }, [
        el('p', { class: 'mini-label', text: 'Strongest signals' })
      ].concat(top5.map(function (y, i) {
        var iv = impliedOf(y.row, m).implied;
        return el('div', { class: 'mini-row' + (i === 0 ? ' top' : '') }, [
          el('span', { class: 'mini-name', text: y.row.name }),
          el('span', { class: 'mini-bar' }, [el('i', { style: 'width: ' + (iv / topImplied * 100).toFixed(1) + '%' })]),
          el('span', { class: 'mini-val num', text: fmtUsd(iv) })
        ]);
      })))
    ]);
  }

  // custom dropdown: the native <select> list is the OS's, not the page's
  var openSelect = null;
  function closeSelect() { if (openSelect) { openSelect.close(); openSelect = null; } }
  function customSelect(label, options, getCurrent, onPick) {
    var root = el('div', { class: 'select' });
    var labelSpan = el('span', { text: '' });
    var btn = el('button', { type: 'button', class: 'select-btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': label },
      [labelSpan, el('span', { class: 'chev', 'aria-hidden': 'true' })]);
    var list = el('div', { class: 'select-list', role: 'listbox', 'aria-label': label });
    list.hidden = true;
    var optionBtns = options.map(function (opt) {
      var b = el('button', { type: 'button', class: 'select-opt', role: 'option', 'aria-selected': 'false', text: opt.label });
      b.addEventListener('click', function () { pick(opt.value); });
      b.addEventListener('keydown', function (e) {
        var idx = optionBtns.indexOf(b);
        if (e.key === 'ArrowDown') { e.preventDefault(); focusOpt(Math.min(optionBtns.length - 1, idx + 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); focusOpt(Math.max(0, idx - 1)); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(opt.value); }
        else if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus(); }
      });
      list.appendChild(b);
      return b;
    });
    function focusOpt(i) { optionBtns[i].focus(); }
    function sync() {
      var cur = getCurrent();
      var found = null;
      options.forEach(function (o) { if (o.value === cur) found = o; });
      labelSpan.textContent = (found || options[0]).label;
      optionBtns.forEach(function (b, i) { b.setAttribute('aria-selected', options[i].value === cur ? 'true' : 'false'); });
    }
    function open() {
      closeSelect();
      list.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      root.classList.add('open');
      openSelect = { root: root, close: close };
    }
    function close() {
      list.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      root.classList.remove('open');
      if (openSelect && openSelect.root === root) openSelect = null;
    }
    function pick(value) { close(); onPick(value); sync(); }
    btn.addEventListener('click', function () { if (list.hidden) open(); else close(); });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); focusOpt(0); }
      else if (e.key === 'Escape') { close(); }
    });
    sync();
    root.appendChild(btn);
    root.appendChild(list);
    return root;
  }

  function sortHeader(key, label) {
    return el('th', state.sort === key ? { 'aria-sort': state.dir < 0 ? 'descending' : 'ascending' } : null, el('button', {
      type: 'button', class: 'sort',
      onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } writeHash(); refreshBoard(); }
    }, label, state.sort === key ? el('span', { class: state.dir < 0 ? 'caret desc' : 'caret asc', 'aria-hidden': 'true' }) : null));
  }

  function boardTable() {
    var list = sortedRows(visibleRows());
    var shown = list.slice(0, 60);
    var maxImplied = 0;
    list.forEach(function (x) { if (x.live.implied > maxImplied) maxImplied = x.live.implied; });
    var rows = shown.map(function (x, i) {
      var r = x.row;
      var growthCls = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      var f = farmOf(x.live, r);
      return el('tr', {
        class: i === 0 ? 'top' : null,
        style: 'animation-delay: ' + Math.min(i, 14) * 14 + 'ms',
        onclick: function () { state.selected = r.slug; writeHash(); render(); },
        tabindex: '0', onkeydown: function (e) { if (e.key === 'Enter') { state.selected = r.slug; writeHash(); render(); } }
      },
        el('td', { class: 'rank num', text: String(isSandboxed() ? i + 1 : r.rank) }),
        el('td', null, [
          el('span', { class: 'name', text: r.name }),
          watchSet[r.slug] ? el('span', { class: 'tag', text: 'Watchlist' }) : null,
          el('div', { class: 'sub', text: r.slug })
        ]),
        el('td', null, [el('span', { class: 'cat-dot', style: 'background:' + catColor(r.category) }), ' ' + (r.category || '—')]),
        el('td', { text: (r.chains || []).slice(0, 2).join(', ') + ((r.chains || []).length > 2 ? ' +' + ((r.chains || []).length - 2) : '') }),
        el('td', { class: 'tvl num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'growth num ' + growthCls, text: fmtPct(r.change_7d) }),
        el('td', { class: 'age num', text: fmtAge(r.age_days) }),
        el('td', { class: 'value num' }, [
          el('span', { text: fmtUsd(x.live.implied) }),
          el('span', { class: 'vbar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + (maxImplied ? Math.round(x.live.implied / maxImplied * 100) : 0) + '%' })),
          el('div', { class: 'sub', text: 'P25–P75 ' + fmtUsd(x.live.p25) + '–' + fmtUsd(x.live.p75) + ' · odds ' + Math.round(x.live.odds * 100) + '%' }),
          el('span', { class: 'tag ' + (f.verdict === 'FARM' ? 'farm' : 'skip'), text: f.verdict + ' ' + fmtHour(f.perHour) })
        ]));
    });
    var table = el('table', { class: 'board' },
      el('thead', null, el('tr', null, [
        sortHeader('implied', '#'),
        sortHeader('name', 'Protocol'),
        el('th', { text: 'Category' }),
        el('th', { text: 'Chains' }),
        sortHeader('tvl', 'TVL'),
        sortHeader('growth', '7d'),
        sortHeader('age', 'Age'),
        sortHeader('implied', 'Implied value')
      ])),
      el('tbody', null, rows));
    var wrap = el('div', null, table);
    if (list.length === 0) {
      wrap = el('div', { class: 'empty' }, [
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Try a different search or clear the filters.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; writeHash(); render(); } })
      ]);
    }
    var farmN = 0;
    DATA.rows.forEach(function (rr) { if (farmOf(impliedOf(rr, liveModel()), rr).verdict === 'FARM') farmN++; });
    var count = el('p', { class: 'count', text: list.length + ' of ' + DATA.rows.length + ' pre-token protocols · ' + farmN + ' of ' + DATA.rows.length + ' worth farming' + (list.length > 60 ? ' — showing the first 60, narrow the filters to see more' : '') + (isSandboxed() ? ' — sandbox ranking' : '') });
    return el('div', null, [wrap, count]);
  }

  function liveTable() {
    var list = visibleLive();
    var maxMcap = 0;
    list.forEach(function (p) { if (p.mcap_usd > maxMcap) maxMcap = p.mcap_usd; });
    var rows = list.map(function (p, i) {
      var growthCls = p.change_7d === null ? '' : (p.change_7d >= 0 ? 'pos' : 'neg');
      return el('tr', {
        style: 'animation-delay: ' + Math.min(i, 14) * 14 + 'ms',
        onclick: function () { state.liveSelected = p.slug; writeHash(); render(); },
        tabindex: '0', onkeydown: function (e) { if (e.key === 'Enter') { state.liveSelected = p.slug; writeHash(); render(); } }
      },
        el('td', { class: 'name', text: p.name }),
        el('td', null, [el('span', { class: 'cat-dot', style: 'background:' + catColor(p.category) }), ' ' + (p.category || '—')]),
        el('td', { text: (p.chains || []).slice(0, 2).join(', ') }),
        el('td', { class: 'tvl num', text: fmtUsd(p.tvl_usd) }),
        el('td', { class: 'growth num ' + growthCls, text: fmtPct(p.change_7d) }),
        el('td', { class: 'value num' }, [
          el('span', { text: fmtUsd(p.mcap_usd) }),
          el('span', { class: 'vbar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + (maxMcap ? Math.round(p.mcap_usd / maxMcap * 100) : 0) + '%' }))
        ]));
    });
    var table = el('table', { class: 'board live' },
      el('thead', null, el('tr', null, [
        el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'Chains' }),
        el('th', { text: 'TVL' }), el('th', { text: '7d' }), el('th', { text: 'Market cap' })
      ])),
      el('tbody', null, rows));
    var wrap = el('div', null, table);
    if (list.length === 0) {
      wrap = el('div', { class: 'empty' }, [
        el('h2', { text: 'No live token matches that filter' }),
        el('p', { text: 'Try a different search or clear the filters.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; writeHash(); render(); } })
      ]);
    }
    var count = el('p', { class: 'count', text: list.length + ' of ' + DATA.live.length + ' live tokens' });
    return el('div', null, [
      el('p', { class: 'sub', text: 'These protocols already have a token that trades, so the board shows the market\u2019s own value — never a model\u2019s guess — and keeps them out of the ranking.' }),
      wrap, count
    ]);
  }

  // A live protocol has a market price already, so there is no implied value to work out.
  function liveDetailView() {
    var p = null;
    DATA.live.forEach(function (x) { if (x.slug === state.liveSelected) p = x; });
    if (!p) {
      return el('div', { class: 'empty' }, [
        el('h2', { text: 'That protocol is not on this board' }),
        el('button', { class: 'button primary', type: 'button', text: 'Back to the board', onclick: function () { state.liveSelected = null; writeHash(); render(); } })
      ]);
    }
    var growthCls = p.change_7d === null ? '' : (p.change_7d >= 0 ? 'pos' : 'neg');
    return el('div', null, [
      el('button', { class: 'back', type: 'button', text: 'Back to the board', onclick: function () { state.liveSelected = null; writeHash(); render(); } }),
      el('div', { class: 'detail-head' }, [
        el('div', null, [
          el('p', { class: 'eyebrow', text: 'Live token · set aside from the ranking' }),
          el('h1', { text: p.name }),
          el('p', { class: 'lede', text: (p.category || 'A protocol') + ' on ' + chainSummary(p.chains) + '. It already has a token that trades, so the market has priced it — that price is the market\u2019s own value.' })
        ]),
        el('div', { class: 'stat' }, [el('b', { class: 'num', text: fmtUsd(p.mcap_usd) }), el('span', { text: 'market cap' })])
      ]),
      el('div', { class: 'facts' }, [
        el('div', { class: 'fact' }, [el('span', { text: 'Market cap' }), el('b', { class: 'num', text: fmtUsd(p.mcap_usd) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Total value locked' }), el('b', { class: 'num', text: fmtUsd(p.tvl_usd) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'TVL change, 7 days' }), el('b', { class: 'num ' + growthCls, text: fmtPct(p.change_7d) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Market cap per $1 of TVL' }), el('b', { text: p.tvl_usd ? '$' + (p.mcap_usd / p.tvl_usd).toFixed(2) : '—' })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Category' }), el('b', { text: p.category || '—' })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Chains' }), el('b', { text: String((p.chains || []).length) })])
      ]),
      el('section', { class: 'panel', 'aria-label': 'Why this protocol is set aside' }, [
        el('h2', { text: 'Why it is set aside' }),
        el('p', { class: 'sub', text: 'The board ranks only protocols that record no token yet. ' + p.name + ' already has one; its market cap of ' + fmtUsd(p.mcap_usd) + ' is what traders pay today, so there is nothing for the model to imply. It stays as a reference for the ranking.' })
      ])
    ]);
  }

  function detailView() {
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === state.selected) r = x; });
    if (!r) {
      return el('div', { class: 'empty' }, [
        el('h2', { text: 'That protocol is not on this board' }),
        el('button', { class: 'button primary', type: 'button', text: 'Back to the board', onclick: function () { state.selected = null; writeHash(); render(); } })
      ]);
    }
    var v = impliedOf(r, liveModel());
    var f = farmOf(v, r);
    var maxCurve = 0;
    DATA.rows.forEach(function (rr) { if (rr.curve_base_usd > maxCurve) maxCurve = rr.curve_base_usd; });
    function breakRow(label, value, barFrac, note) {
      return el('div', { class: 'break-row' }, [
        el('span', null, [label, el('div', { class: 'sub', text: note })]),
        el('div', { class: 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.min(100, Math.round(barFrac * 100))) + '%' })),
        el('span', { class: 'val', text: value })
      ]);
    }
    var steps = r.farm_steps.map(function (s) {
      var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.$/);
      if (m) return el('li', null, [el('p', { text: m[1] }), el('p', { class: 'meta', text: 'Cost: ' + m[2] + ' · Time: ' + m[3] })]);
      return el('li', null, el('p', { text: s }));
    });
    return el('div', null, [
      el('button', { class: 'back', type: 'button', text: 'Back to the board', onclick: function () { state.selected = null; writeHash(); render(); } }),
      el('div', { class: 'detail-head' }, [
        el('div', null, [
          el('p', { class: 'eyebrow', text: 'Rank ' + r.rank + ' of ' + DATA.rows.length + (watchSet[r.slug] ? ', on the watchlist' : '') }),
          el('h1', { text: r.name }),
          el('p', { class: 'lede', text: (r.category || 'A protocol') + ' on ' + chainSummary(r.chains) + '. It records no token, so its launch — if one ever comes — is still to be priced.' })
        ]),
        el('div', { class: 'stat' }, [el('b', { class: 'num', text: fmtUsd(v.implied) }), el('span', { text: 'implied value · P25–P75 ' + fmtUsd(v.p25) + '–' + fmtUsd(v.p75) + ' · token odds ' + Math.round(v.odds * 100) + '%' })])
      ]),
      el('div', { class: 'facts' }, [
        el('div', { class: 'fact' }, [el('span', { text: 'Total value locked' }), el('b', { class: 'num', text: fmtUsd(r.tvl_usd) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'TVL change, 7 days' }), el('b', { class: 'num ' + (r.change_7d === null ? '' : (r.change_7d >= 0 ? 'pos' : 'neg')), text: fmtPct(r.change_7d) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Tracked since' }), el('b', { text: r.listed_at || 'unknown' })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Age without a token' }), el('b', { text: fmtAge(r.age_days) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Chains' }), el('b', { text: String((r.chains || []).length) })]),
        el('div', { class: 'fact' }, [el('span', { text: 'Category' }), el('b', { text: r.category || '—' })])
      ]),
      el('section', { class: 'panel', 'aria-label': 'How the implied value is built' }, [
        el('h2', { text: 'How the ' + fmtUsd(v.implied) + ' is built' }),
        el('p', { class: 'sub', text: 'Each factor comes from this protocol\u2019s own record. The implied value is this entry\u2019s own claim, not a prediction a token will launch.' }),
        el('div', { class: 'breakdown' }, [
          breakRow('Size curve', fmtUsd(Math.round(v.curveBase)), Math.min(1, v.curveBase / maxCurve), 'TVL ' + fmtUsd(r.tvl_usd) + ' fitted on the tokens that already trade'),
          breakRow('Token odds', Math.round(v.odds * 100) + '%', v.odds, 'logistic on TVL, age and chains, blended 50/50 with the 0.272 long-run rate'),
          breakRow('Growth', fmtMult(v.growthMult), (v.growthMult - 0.7) / 0.9, '7-day change ' + fmtPct(v.growthPct) + ', weight 0.50'),
          breakRow('Maturity', fmtMult(v.maturityMult), (v.maturityMult - 0.6) / 0.4, fmtAge(r.age_days) + ' running with no token'),
          breakRow('Chains', fmtMult(v.chainMult), ((r.chains || []).length - 1) / 4, (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's'))
        ])
      ]),
      el('section', { class: 'panel', 'aria-label': 'How to farm it' }, [
        el('h2', { text: 'How to farm it' }),
        el('p', { class: 'sub', text: 'Six steps with what each costs and how long it takes. Never pay to claim; claim only from the protocol\u2019s own page.' }),
        el('p', { class: 'sub' }, [
          el('span', { class: 'tag ' + (f.verdict === 'FARM' ? 'farm' : 'skip'), text: f.verdict }), ' ',
          'Expected airdrop $' + Math.round(f.expected).toLocaleString('en-US') + ' − $' + f.cost.toFixed(2) + ' costs = $' + Math.round(f.net).toLocaleString('en-US') + ' net over ' + f.hours + 'h → ' + fmtHour(f.perHour) + '. Assumes 5% of the implied value reaches farmers; the hurdle is $25/h.'
        ]),
        el('ol', { class: 'steps' }, steps)
      ])
    ]);
  }

  function footer() {
    return el('footer', null, [
      el('p', { text: 'Source: DefiLlama\u2019s public protocol list, fetched ' + DATA.as_of + '. The snapshot is frozen: every run of this radar reads the same bytes.' }),
      el('p', { text: 'An implied value is the entry\u2019s own claim about what a token would be worth if the protocol\u2019s record stayed as it is. It is not a prediction that a token will be issued, or when.' }),
      el('p', { text: 'Model radar-3 · ' + DATA.rows.length + ' ranked rows · ' + DATA.watchlist_size + ' watchlist protocols covered.' })
    ]);
  }

  // Re-ranks only the board section, leaving controls and sandbox untouched: a full
  // render would destroy a slider mid-drag or a search box mid-type.
  function refreshBoard() {
    var section = document.getElementById('boardSection');
    if (section) {
      while (section.firstChild) section.removeChild(section.firstChild);
      section.appendChild(state.tab === 'live' ? liveTable() : boardTable());
    }
    // The hero spotlights the current #1, so it moves when a drag re-ranks the board.
    var hero = document.getElementById('heroSlot');
    if (hero) {
      while (hero.firstChild) hero.removeChild(hero.firstChild);
      var h = heroCard();
      if (h) hero.appendChild(h);
    }
  }

  var lastView = null;
  function render() {
    var root = document.getElementById('board');
    root.setAttribute('aria-busy', 'false');
    while (root.firstChild) root.removeChild(root.firstChild);
    // Entrance motion plays only when the view itself changes (tab / detail / first load).
    var viewKey = (state.selected || '') + '|' + (state.liveSelected || '') + '|' + state.tab;
    var viewChanged = viewKey !== lastView;
    lastView = viewKey;
    var shell = el('div', { class: viewChanged ? 'shell view-change' : 'shell' });
    shell.appendChild(header());
    if (state.selected) {
      shell.appendChild(detailView());
    } else if (state.liveSelected) {
      shell.appendChild(liveDetailView());
    } else {
      shell.appendChild(ticker());
      shell.appendChild(el('div', { id: 'heroSlot' }, heroCard()));
      shell.appendChild(stats());
      shell.appendChild(modelPanel());
      shell.appendChild(controls());
      shell.appendChild(el('div', { id: 'boardSection' }, state.tab === 'live' ? liveTable() : boardTable()));
    }
    shell.appendChild(footer());
    root.appendChild(shell);
    positionPill(viewChanged);
  }

  // Slides the tab pill under the active tab, animated only on a view change.
  function positionPill(animate) {
    var tabs = document.querySelector('.tabs');
    if (!tabs) return;
    var active = tabs.querySelector('button[aria-pressed="true"]');
    var pill = tabs.querySelector('.pill');
    if (!active || !pill) return;
    var place = function () {
      pill.style.width = active.offsetWidth + 'px';
      pill.style.transform = 'translateX(' + active.offsetLeft + 'px)';
    };
    if (animate) requestAnimationFrame(place);
    else place();
  }

  window.addEventListener('hashchange', function () { readHash(); render(); });
  window.addEventListener('resize', function () { positionPill(false); });
  document.addEventListener('click', function (e) {
    if (openSelect && !openSelect.root.contains(e.target)) closeSelect();
  });

  // Click ripple: a ring spreads from the exact point of the tap. Skipped when
  // reduced motion is on. The follow-the-mouse glow is gone on purpose: the radial
  // light read as a smudge on the white panels.
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.addEventListener('pointerdown', function (e) {
    if (reduceMotion) return;
    var t = e.target.closest ? e.target.closest('button, a, .board tbody tr, .hero, .select-opt, input') : null;
    if (!t) return;
    var rip = document.createElement('span');
    rip.className = 'ripple';
    rip.style.left = e.clientX + 'px';
    rip.style.top = e.clientY + 'px';
    document.body.appendChild(rip);
    setTimeout(function () { rip.remove(); }, 600);
  });

  readHash();
  render();
  // The model, exposed so the page's own numbers can be checked against the board.
  window.TokenRadarModel = { impliedOf: impliedOf };
})();
