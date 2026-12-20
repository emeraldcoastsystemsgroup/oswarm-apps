import Module, { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let hooksInstalled = false;
let shimActive = false;

/** @description Normalize an HTTP path by stripping query/hash and collapsing slashes. */
export function normalizeHttpPath(raw) {
  if (!raw) return '/';
  let s = String(raw).split('#')[0].split('?')[0].trim();
  if (!s.startsWith('/')) s = `/${s}`;
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1);
  return s.replace(/\/+/g, '/');
}

/** @description Join a mount path and a relative route path cleanly. */
export function joinMountPath(mount, sub) {
  const m = normalizeHttpPath(mount);
  const s = normalizeHttpPath(sub);
  if (s === '/') return m;
  if (m === '/') return s;
  return normalizeHttpPath(`${m}${s}`);
}

/** @description Exact native oshald segment matcher (crates/sdk/src/authorization_bindings.rs). */
export function matchesBindingPath(pattern, actual) {
  const expected = String(pattern || '').split('/');
  const concrete = String(actual || '').split('/');
  if (expected.length !== concrete.length) return false;
  return expected.every((part, idx) => {
    const val = concrete[idx];
    return (part === val && !val.includes('%')) || (part.startsWith(':') && val.length > 0);
  });
}

/** @description Exact native oshald HTTP binding overlap check (crates/packages/src/authorization_validation.rs). */
export function bindingsOverlap(a, b) {
  if (!a || !b || a.method !== b.method) return false;
  const pa = String(a.path || '').split('/');
  const pb = String(b.path || '').split('/');
  if (pa.length !== pb.length) return false;
  return pa.every((seg, idx) => seg === pb[idx] || seg.startsWith(':') || pb[idx].startsWith(':'));
}

/** @description Extract normalized permission list from one authorization binding entry. */
export function bindingPermissions(binding) {
  if (!binding || typeof binding !== 'object') return [];
  if (Array.isArray(binding.allOf)) return binding.allOf.map(String);
  if (typeof binding.permission === 'string') return [binding.permission];
  return [];
}

/** @description Resolve an HTTP call against catalog bindings.http using exact native candidate rules. */
export function httpPermissions(catalog, mountPaths, method, fullPath) {
  const normalized = normalizeHttpPath(fullPath);
  const candidates = [normalized];
  for (const mount of mountPaths || []) {
    const m = normalizeHttpPath(mount);
    if (normalized === m) candidates.push('/');
    else if (normalized.startsWith(`${m}/`)) candidates.push(normalized.slice(m.length));
  }
  const bindings = Array.isArray(catalog?.bindings?.http) ? catalog.bindings.http : [];
  const matched = bindings.filter((binding) => {
    if (binding?.method !== method || typeof binding?.path !== 'string') return false;
    return candidates.some((cand) => {
      const concrete = cand.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, 'paramVal');
      return matchesBindingPath(binding.path, concrete);
    });
  });
  if (matched.length === 0) return { status: 'unbound', matched: [] };
  if (matched.length > 1) return { status: 'ambiguous', matched: matched.map((m) => `${m.id}:${m.path}`) };
  return { status: 'ok', binding: matched[0], allOf: bindingPermissions(matched[0]) };
}

/** @description Create a read-only deep Proxy shim for kernel @/ imports during offline route discovery. */
function makeShimProxy(express, label = 'shim') {
  const fn = function shimFn() { return makeShimProxy(express, label); };
  return new Proxy(fn, {
    get(_target, prop) {
      if (prop === '__esModule') return true;
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      if (prop === 'Router') return express.Router;
      if (prop === 'createLogger' || prop === 'createChildLogger' || prop === 'logger' || prop === 'getLogger') {
        const log = { info() {}, warn() {}, error() {}, debug() {}, child() { return log; } };
        return prop === 'logger' ? log : () => log;
      }
      return makeShimProxy(express, `${label}.${String(prop)}`);
    },
    construct() { return makeShimProxy(express, `new ${label}`); },
  });
}

/** @description Tag exact mount prefixes on Express Router.use and MiniRouter.use once per process. */
function installRouteHooks(express) {
  if (hooksInstalled) return;
  hooksInstalled = true;
  const routerProto = express.Router?.prototype;
  if (routerProto && typeof routerProto.use === 'function') {
    const origUse = routerProto.use;
    routerProto.use = function taggedUse(...args) {
      const before = Array.isArray(this.stack) ? this.stack.length : 0;
      const result = origUse.apply(this, args);
      const prefix = typeof args[0] === 'string'
        ? args[0]
        : (Array.isArray(args[0]) && typeof args[0][0] === 'string' ? args[0][0] : '');
      if (prefix && Array.isArray(this.stack)) {
        for (let i = before; i < this.stack.length; i += 1) this.stack[i]._parityMountPrefix = prefix;
      }
      return result;
    };
  }
  const origLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (shimActive && typeof request === 'string' && request.startsWith('@/')) {
      return makeShimProxy(express, request);
    }
    const loaded = origLoad.apply(this, arguments);
    if (shimActive && loaded?.MiniRouter?.prototype && !loaded.MiniRouter.prototype._parityPatched) {
      patchMiniRouter(loaded.MiniRouter.prototype);
    }
    return loaded;
  };
}

/** @description Record sub-router objects passed to custom MiniRouter.use(prefix, sub). */
function patchMiniRouter(proto) {
  const origMiniUse = proto.use;
  proto.use = function taggedMiniUse(...args) {
    const before = Array.isArray(this.routes) ? this.routes.length : 0;
    const result = origMiniUse.apply(this, args);
    if (args.length >= 2 && typeof args[0] === 'string' && args[1] && Array.isArray(this.routes)) {
      for (let i = before; i < this.routes.length; i += 1) this.routes[i]._paritySub = args[1];
    }
    return result;
  };
  proto._parityPatched = true;
}

/** @description Decode an Express 4 or 5 sub-router layer mount prefix. */
function layerMountPrefix(layer) {
  if (typeof layer._parityMountPrefix === 'string' && layer._parityMountPrefix) return layer._parityMountPrefix;
  if (typeof layer.path === 'string' && layer.path) return layer.path;
  if (layer.regexp?.fast_slash || !layer.regexp?.source) return '';
  let decoded = layer.regexp.source
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\//g, '/');
  let keyIdx = 0;
  const keys = Array.isArray(layer.keys) ? layer.keys : [];
  decoded = decoded.replace(/\(\?:\(\[\^\/\]\+\?\)\)/g, () => `:${keys[keyIdx++]?.name || 'param'}`);
  return /[\\^$*+?()[\]{}|]/.test(decoded) ? '' : decoded;
}

/** @description Walk an Express router stack recursively into concrete method/path records. */
function extractExpressStack(stack, prefix, out) {
  for (const layer of stack || []) {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.keys(layer.route.methods || {}).filter((k) => layer.route.methods[k]);
      for (const routePath of paths) {
        if (typeof routePath !== 'string') continue;
        for (const method of methods) {
          out.push({ method: method.toUpperCase(), path: joinMountPath(prefix, routePath) });
        }
      }
    } else if (Array.isArray(layer.handle?.stack)) {
      extractExpressStack(layer.handle.stack, joinMountPath(prefix, layerMountPrefix(layer)), out);
    }
  }
}

/** @description Walk a MiniRouter route list recursively into method/path records. */
function extractMiniRouter(routes, prefix, out) {
  for (const entry of routes || []) {
    if (entry?.method && typeof entry.pathStr === 'string') {
      out.push({ method: String(entry.method).toUpperCase(), path: joinMountPath(prefix, entry.pathStr) });
    } else if (entry?._paritySub) {
      const nextPrefix = joinMountPath(prefix, entry.prefix || '');
      if (Array.isArray(entry._paritySub.routes)) extractMiniRouter(entry._paritySub.routes, nextPrefix, out);
      else if (Array.isArray(entry._paritySub.stack)) extractExpressStack(entry._paritySub.stack, nextPrefix, out);
    }
  }
}

/** @description Build a sandboxed read-only package context for route-factory registration discovery. */
function makeStubContext(appName, pkgDir, express, toolsPort) {
  const noop = () => {};
  const asyncEmpty = async () => ({ rows: [], rowCount: 0 });
  const pool = {
    storageModel: 'kernel-scoped-documents',
    query: asyncEmpty,
    connect: async () => ({ query: asyncEmpty, release: noop }),
  };
  return {
    package: appName,
    appPackageDir: pkgDir,
    packageDir: pkgDir,
    pool,
    db: pool,
    store: { query: async () => [], put: async () => {}, get: async () => null, del: async () => {} },
    intent: async () => ({}),
    authorization: {
      storageModel: 'kernel-scoped-documents',
      registerResource: noop,
      currentActor: () => ({ isActive: true, principalId: 'p1', issuer: 'test', sub: 'test', tenantIds: ['t1'] }),
      authorize: async () => ({ allowed: true }),
      canAll: async () => true,
    },
    tools: toolsPort,
    packageTools: toolsPort,
    specialistContext: { register: noop },
    http: makeShimProxy(express, 'http'),
    logger: { info: noop, warn: noop, error: noop, debug: noop, child() { return this; } },
    config: {},
    express,
  };
}

/** @description Load one package route factory and extract all mounted Express/MiniRouter HTTP routes. */
export async function discoverDynamicRoutes(appName, pkgDir, routeDecl, toolchain, toolsPort) {
  const { express } = toolchain;
  installRouteHooks(express);
  const fullPath = join(pkgDir, routeDecl.module);
  const prevNodePath = process.env.NODE_PATH;
  const tcModules = join(toolchain.dir, 'node_modules');
  if (!String(prevNodePath || '').split(':').includes(tcModules)) {
    process.env.NODE_PATH = prevNodePath ? `${tcModules}:${prevNodePath}` : tcModules;
    Module._initPaths();
  }
  const routes = [];
  shimActive = true;
  try {
    const mod = routeDecl.module.endsWith('.mjs')
      ? await import(pathToFileURL(fullPath).href)
      : createRequire(fullPath)(fullPath);
    const factoryName = routeDecl.factory || 'default';
    const factory = factoryName === 'default'
      ? (typeof mod === 'function' ? mod : mod?.default)
      : (typeof mod?.[factoryName] === 'function' ? mod[factoryName] : mod?.default?.[factoryName]);
    if (typeof factory !== 'function') {
      return { ok: false, routes, error: `factory ${factoryName} is not a function in ${routeDecl.module}` };
    }
    const ctx = makeStubContext(appName, pkgDir, express, toolsPort);
    const created = await Promise.resolve(factory(ctx));
    if (Array.isArray(created?.stack)) extractExpressStack(created.stack, routeDecl.mountPath, routes);
    else if (Array.isArray(created?.routes)) extractMiniRouter(created.routes, routeDecl.mountPath, routes);
    return { ok: true, routes, error: null };
  } catch (error) {
    return { ok: false, routes, error: error instanceof Error ? error.message : String(error) };
  } finally {
    shimActive = false;
  }
}
