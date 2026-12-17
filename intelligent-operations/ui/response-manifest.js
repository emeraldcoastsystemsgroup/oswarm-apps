(function (root) {
  'use strict';
  const source = typeof require === 'function' ? require('./response-artifacts.js') : (root.OperationsResponseManifest || root.OperationsResponseArtifacts || null);
  if (!source) return;
  const api = {
    AUTHORIZATION_NOTICE: source.AUTHORIZATION_NOTICE,
    MAX_DIFF_LINES: source.MAX_DIFF_LINES,
    sha256Hex: source.sha256Hex,
    bundleDigest: source.bundleDigest,
    buildManifest: source.buildManifest,
    unifiedDiff: source.unifiedDiff,
    comparePlans: source.comparePlans,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OperationsResponseManifest = api;
})(typeof window === 'object' ? window : globalThis);
