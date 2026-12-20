(function () {
  'use strict';

  var API = '/api/sports-edge';

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function buildSlateExportUrl(kind, league, edgeOnly, q) {
    var params = new URLSearchParams();
    if (league && league !== 'all') params.set('league', league);
    if (edgeOnly) params.set('edgeOnly', 'true');
    if (q) params.set('q', q);
    var qs = params.toString();
    return API + '/games/export.' + kind + (qs ? '?' + qs : '');
  }

  function buildScorecardJsonUrl(league) {
    return API + '/scorecard.json' + (league && league !== 'all' ? '?league=' + encodeURIComponent(league) : '');
  }

  function applyEdgeFilterAndSummary(edgeSel, summaryEl, csvLink, jsonLink) {
    var leagueSel = document.getElementById('gamesLeagueFilter');
    var searchEl = document.getElementById('gamesSearch');
    var listEl = document.getElementById('gamelist');
    var league = leagueSel ? leagueSel.value : 'all';
    var q = searchEl ? searchEl.value.trim() : '';
    var edgeOnly = edgeSel.value === 'true';

    csvLink.setAttribute('href', buildSlateExportUrl('csv', league, edgeOnly, q));
    jsonLink.setAttribute('href', buildSlateExportUrl('json', league, edgeOnly, q));
    if (!listEl) return;

    var rows = Array.prototype.slice.call(listEl.querySelectorAll('.gamerow'));
    var shown = 0, withEdge = 0;
    rows.forEach(function (row) {
      var hasEdge = Boolean(row.querySelector('.pill.proven'));
      if (hasEdge) withEdge += 1;
      var visible = !edgeOnly || hasEdge;
      row.hidden = !visible;
      if (visible) shown += 1;
    });

    summaryEl.replaceChildren(
      el('span', { class: 'pill' }, shown + (shown === 1 ? ' matchup' : ' matchups')),
      el('span', { class: withEdge ? 'pill proven' : 'pill muted' }, withEdge + ' with edge')
    );
  }

  function mountGamesSlateTools() {
    var tools = document.getElementById('gamesTools');
    var listEl = document.getElementById('gamelist');
    if (!tools || document.getElementById('gamesEdgeOnly')) return;

    var edgeSel = el('select', { id: 'gamesEdgeOnly', 'aria-label': 'Filter upcoming games by model edge' });
    edgeSel.append(el('option', { value: 'false' }, 'All matchups'), el('option', { value: 'true' }, 'With model edge'));
    var summaryEl = el('span', { id: 'gamesSummaryChips', class: 'slate-summary-chips', role: 'status' });
    var csvLink = el('a', { id: 'gamesExportCsv', class: 'chip link-chip', href: API + '/games/export.csv' }, 'Slate CSV');
    var jsonLink = el('a', { id: 'gamesExportJson', class: 'chip link-chip', href: API + '/games/export.json' }, 'Slate JSON');
    tools.append(edgeSel, summaryEl, csvLink, jsonLink);

    var sync = function () { applyEdgeFilterAndSummary(edgeSel, summaryEl, csvLink, jsonLink); };
    edgeSel.addEventListener('change', sync);
    var leagueSel = document.getElementById('gamesLeagueFilter');
    var searchEl = document.getElementById('gamesSearch');
    if (leagueSel) leagueSel.addEventListener('change', sync);
    if (searchEl) searchEl.addEventListener('input', sync);
    if (listEl && typeof MutationObserver === 'function') {
      new MutationObserver(sync).observe(listEl, { childList: true });
    }
    sync();
  }

  function wireScorecardJsonLink() {
    var bar = document.getElementById('scorecardLeagues');
    var jsonLink = document.getElementById('scorecardJsonLink');
    if (!bar || !jsonLink) return;
    bar.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-sc-league]') : null;
      if (!btn) return;
      jsonLink.setAttribute('href', buildScorecardJsonUrl(btn.getAttribute('data-sc-league') || 'all'));
    });
  }

  function init() {
    mountGamesSlateTools();
    wireScorecardJsonLink();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
