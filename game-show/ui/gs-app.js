
/* global window, document */
(function () {
  'use strict';
  var GS = window.GS;

  // One bad frame must never kill the show — surface it and keep polling.
  window.addEventListener('error', function () {
    if (document.getElementById('gs-recover')) return;
    var bar = GS.el('div', { id: 'gs-recover', class: 'gs-float', style: 'left:50%;top:14px;transform:translateX(-50%);background:rgba(127,29,29,.9);padding:8px 14px;border-radius:10px' },
      'Something hiccuped — tap to refresh.');
    bar.style.pointerEvents = 'auto'; bar.style.cursor = 'pointer'; bar.style.animation = 'none';
    bar.addEventListener('click', function () { location.reload(); });
    document.body.appendChild(bar);
    setTimeout(function () { bar.remove(); }, 8000);
  });

  /** @description Load a room's full state, start syncing, and render — or fall back to the lobby. */
  GS.boot = function (roomId) {
    return GS.loadState(roomId).then(function (r) {
      if (r && r.body && r.body.ok === false) { GS.roomId = null; if (GS.render) GS.render(); return; }
      GS.startSync();
      if (GS.render) GS.render();
    }).catch(function () { GS.roomId = null; if (GS.render) GS.render(); });
  };

  /** @description Decide which room to open on load, then boot or show the lobby. */
  function start() {
    // Under the Home shell's audience view the kit paints the family card instead (stage.html head); the game never starts.
    if (window.AppView && window.AppView.active()) return;
    // Load the show catalog so the lobby picker lists whatever the server registers.
    GS.api.get('/shows').then(function (r) {
      if (r.body && r.body.shows) { GS.shows = r.body.shows; if (!GS.roomId && GS.render) GS.render(); }
    }).catch(function () {});
    if (GS.roomId) {
      GS.boot(GS.roomId).then(function () { if (GS.wantSolo && GS.startSolo) GS.startSolo(); });
      return;
    }
    if (GS.joinCode) {
      // The QR/link IS the join gesture — finish it. A failure (bad code, ended
      // room) falls back to the lobby with the code prefilled, exactly as before.
      GS.api.post('/join', { code: GS.joinCode }).then(function (r) {
        if (r.body && r.body.ok) { GS.joinCode = ''; GS.boot(r.body.roomId); }
        else if (GS.render) GS.render();
      }).catch(function () { if (GS.render) GS.render(); });
      return;
    }
    if (GS.wantLobby) { if (GS.render) GS.render(); return; }  // explicit lobby: pick a show / resume from the list
    GS.api.get('/rooms').then(function (r) {
      var rooms = ((r.body && r.body.rooms) || []).filter(function (room) { return !(room.isOwner && (room.phase || 'lobby') === 'lobby'); });
      if (rooms.length) GS.boot(rooms[0].roomId);
      else if (GS.render) GS.render();
    }).catch(function () { if (GS.render) GS.render(); });
  }

  if (document.readyState !== 'loading') start();
  else document.addEventListener('DOMContentLoaded', start);
})();
