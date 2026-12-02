/**
 * CHANGE LOG
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Use the canonical filename in the native URL and browser link.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Use the guarded native attachment with the exact displayed blade settings.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Hand the exact client-generated blade file to a same-origin standalone download view.
 */
(function (global) {
  'use strict';

  var inputs = ['tipRadiusM', 'hubFrac', 'bladeCount', 'rootChordM', 'tipChordM', 'rootTwistDeg',
    'tipTwistDeg', 'twistLaw', 'pitchDeg', 'naca', 'rootThickness'];
  var pending;

  function reset() {
    if (pending) pending.abort();
    pending = null;
    var link = document.getElementById('blade-download-tab');
    link.hidden = true;
    link.removeAttribute('href');
    link.removeAttribute('download');
    document.getElementById('blade-export-status').textContent = '';
    document.getElementById('export-go').disabled = false;
  }

  function prepare(format, model) {
    reset();
    var query = new URLSearchParams({ format: format });
    inputs.forEach(function (key) { query.set(key, model.state[key]); });
    if (format === 'scad') query.set('designCp', Number(model.rotor.cp.toFixed(4)));
    var name = model.name + (format === 'dxf' ? '-stations' : '') + '.' + format;
    var url = '/api/ocean-lab/blade-studio/download/' + encodeURIComponent(name) + '?' + query;
    var status = document.getElementById('blade-export-status');
    var button = document.getElementById('export-go');
    var controller = new AbortController();
    pending = controller;
    button.disabled = true;
    status.textContent = 'Checking the blade file…';
    return fetch(url, { method: 'HEAD', credentials: 'same-origin', redirect: 'error', signal: controller.signal })
      .then(function (response) {
        if (!response.ok || response.headers.get('Content-Type') !== 'application/octet-stream') {
          throw new Error('attachment unavailable');
        }
        if (controller.signal.aborted) return;
        var link = document.getElementById('blade-download-tab');
        link.href = url;
        link.download = name;
        link.textContent = 'Download ' + name;
        link.hidden = false;
        status.textContent = 'The blade file is ready.';
      }).catch(function () {
        if (!controller.signal.aborted) status.textContent = 'The blade file is unavailable. Try Export again.';
      }).finally(function () {
        if (pending !== controller) return;
        pending = null;
        button.disabled = false;
      });
  }

  global.BladeStudioDownload = { prepare: prepare, reset: reset };
}(window));
