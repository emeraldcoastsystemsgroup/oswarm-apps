"use strict";
const path = require("node:path");
process.env.NODE_PATH = [
  process.env.NODE_PATH,
  path.join(process.env.OSHAL_CORE_ROOT || path.resolve(__dirname, "../../../oshal"), "node_modules"),
].filter(Boolean).join(path.delimiter);
require("node:module").Module._initPaths();
const test = require("node:test");
const assert = require("node:assert/strict");
const { createLinkedInContentQueueRoutes } = require("../routes/linkedin-content-queue.js");
const fs = require("node:fs");
const yaml = require("js-yaml");

const MANIFEST = yaml.load(fs.readFileSync(path.join(__dirname, "..", "oshal-app.yaml"), "utf8"));

function invoke(router, method, path, body, sub) {
  const layer = router.stack.find((entry) => entry.route?.path === path && entry.route.methods[method.toLowerCase()]);
  assert.ok(layer, `route ${method} ${path} exists`);
  const req = { method, path, body, oidc: sub ? { user: { sub } } : undefined };
  const result = { statusCode: 200, body: undefined };
  const res = {
    set() {},
    status(code) { result.statusCode = code; return this; },
    json(value) { result.body = value; return this; },
  };
  return Promise.resolve(layer.handle(req, res, () => {})).then(() => result);
}


test("unauthenticated intake never touches the store or the ticket service", async () => {
  const router = createLinkedInContentQueueRoutes({});
  const response = await invoke(router, "POST", "/", { topic: "not admitted" });
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.error, "not_authenticated");
});

test("verified intake rejects unsafe citation URLs and over-limit briefs before creating a ticket", async () => {
  const authorization = { registerResource() {}, currentActor: () => ({ isActive: true, issuer: "native-fixture", sub: "member" }) };
  const router = createLinkedInContentQueueRoutes({ authorization });
  for (const body of [
    { topic: "A topic", sourceCitations: ["javascript:alert(1)"] },
    { topic: "A topic", sourceCitations: Array(9).fill("https://example.invalid/source") },
    { topic: "A topic", sourceUrl: "https://name:password@example.invalid/source" },
    { topic: "x".repeat(501) },
  ]) {
    const response = await invoke(router, "POST", "/", body, "member");
    assert.equal(response.statusCode, 400);
    assert.match(response.body.error, /invalid_citation|invalid_brief/);
  }
  const foreign = await invoke(router, "POST", "/", { topic: "Foreign request" }, "different");
  assert.equal(foreign.statusCode, 401);
});

test("the manifest keeps the canonical workflow and points the tile to the registered queue panel", () => {
  assert.equal(MANIFEST.ticketType, "linkedin-content-post");
  assert.equal(MANIFEST.workflow.pipeline, "manifest-worker");
  assert.equal(MANIFEST.workflow.workerBot, "social-writer");
  const panel = MANIFEST.ui.static.find(item => item.toolName === "linkedin-assistant");
  assert.equal(panel.iframeUrl, "/api/social/linkedin-content-queue/panel");
});
