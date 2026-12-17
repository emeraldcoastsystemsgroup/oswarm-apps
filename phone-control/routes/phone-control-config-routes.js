
'use strict';

const path = require('node:path');

let createRouter;
try {
  createRouter = require('express').Router;
} catch {
  createRouter = require('../lib/router.js').createRouter;
}

/**
 * @description Serve the Connect a device screen (the same page, opened on its configuration view).
 * @param {object} ctx The package context with appPackageDir.
 * @returns {object} The router.
 */
function createPhoneControlConfigRoutes(ctx) {
  const router = createRouter();
  const page = path.join(ctx?.appPackageDir || path.resolve(__dirname, '..'), 'tools', 'phone-control.html');
  router.get('/ui', (req, res) => res.sendFile(page));
  return router;
}

module.exports = { createPhoneControlConfigRoutes };
