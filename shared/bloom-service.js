/**
 * Bloom service runtime, contract v2. Node 22.13 or newer, no dependencies.
 * Turns a function's pure rules into an HTTP service with SQLite storage.
 * Source of truth: bloom-infrastructure/docs/shared/bloom-service.js
 */
import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { dirname, extname, join, sep } from "node:path";
import { promisify } from "node:util";
import { gzip as gzipCallback } from "node:zlib";
import {
  API, BloomError, isInstrument, parseBatch, parseManifest, parseTime, recordKey, stableStringify, toBloomError,
} from "./bloom-core.js";

const gzip = promisify(gzipCallback);
export const MAX_BODY = 4 * 1024 * 1024;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2",
};
export const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";

const sha = (text) => createHash("sha256").update(String(text)).digest();
export const sameSecret = (a, b) => timingSafeEqual(sha(a), sha(b));
export const bearer = (req) => /^Bearer ([\x21-\x7e]{1,512})$/.exec(req.headers.authorization ?? "")?.[1] ?? null;

/* -------------------------------------------------------------- small http */

async function readBody(req) {
  if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) throw new BloomError("INVALID_INPUT", "Send JSON with Content-Type: application/json");
  const tooLarge = () => new BloomError("TOO_LARGE", "The request is larger than 4 MiB");
  // Read past the limit without keeping it. Closing mid-upload would reset the connection and lose the reply.
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * MAX_BODY) throw tooLarge();
    if (size <= MAX_BODY) chunks.push(chunk);
    else chunks.length = 0;
  }
  if (size > MAX_BODY) throw tooLarge();
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); } catch { throw new BloomError("INVALID_INPUT", "The request is not valid JSON"); }
}

async function send(req, res, status, body, headers = {}) {
  let data = Buffer.isBuffer(body) ? body : Buffer.from(body ?? "");
  const type = headers["Content-Type"] ?? "";
  if (data.length > 1400 && /text|json|javascript|svg/.test(type)) {
    headers.Vary = "Accept-Encoding";
    if (/\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
      data = await gzip(data, { level: 5 });
      headers["Content-Encoding"] = "gzip";
    }
  }
  if (res.destroyed) return;
  res.writeHead(status, { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store", ...headers, "Content-Length": data.length });
  res.end(req.method === "HEAD" ? undefined : data);
}
export const reply = (body, { status = 200, headers = {} } = {}) => ({ status, body, headers });
/** Returned by a handler that has written the response itself. */
export const HANDLED = Symbol("handled");

/**
 * routes: [["GET", "/v2/view", handler]]. A path part such as :id becomes ctx.params.id.
 * A handler returns plain data (sent as JSON), reply(...), or HANDLED.
 */
export function createApp(routes, { log = () => {} } = {}) {
  const table = routes.map(([method, path, handler]) => ({
    method, handler,
    re: new RegExp("^" + path.replace(/[.]/g, "\\.").replace(/:(\w+)/g, "(?<$1>[^/]+)").replace(/\*$/, "(?<rest>.*)") + "$"),
  }));
  return createServer({ requestTimeout: 60000 }, async (req, res) => {
    try {
      let url;
      try { url = new URL(req.url, "http://local"); } catch { throw new BloomError("INVALID_INPUT", "Invalid address"); }
      const matches = table.map((r) => [r, r.re.exec(url.pathname)]).filter(([, m]) => m);
      const wanted = req.method === "HEAD" ? "GET" : req.method;
      const hit = matches.find(([r]) => r.method === wanted);
      if (!hit) throw new BloomError("NOT_FOUND", "There is nothing at this address");
      const params = {};
      for (const [k, v] of Object.entries(hit[1].groups ?? {})) {
        try { params[k] = decodeURIComponent(v); } catch { throw new BloomError("INVALID_INPUT", "Invalid address"); }
      }
      const ctx = { req, res, url, params, query: url.searchParams, ip: req.socket.remoteAddress ?? "", json: () => readBody(req) };
      const out = await hit[0].handler(ctx);
      if (out === HANDLED) return;
      const shaped = out && typeof out === "object" && "status" in out && "headers" in out && "body" in out ? out : reply(out);
      const raw = typeof shaped.body === "string" || Buffer.isBuffer(shaped.body);
      await send(req, res, shaped.status, raw ? shaped.body : JSON.stringify(shaped.body), { "Content-Type": TYPES[".json"], ...shaped.headers });
    } catch (err) {
      const e = toBloomError(err);
      if (e !== err) log(err);
      if (res.headersSent) return res.destroy();
      const headers = { "Content-Type": TYPES[".json"] };
      if (e.code === "TOO_LARGE") headers.Connection = "close";
      if (e.code === "RATE_LIMITED") headers["Retry-After"] = "60";
      await send(req, res, e.status, JSON.stringify(e), headers).catch(() => res.destroy());
    }
  });
}

/** Serve files below root. allow decides which relative paths are public. */
export function staticFiles(root, allow, extra = {}) {
  const base = realpath(root);
  return async ({ req, url }) => {
    let rel;
    try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html"; } catch { rel = ""; }
    const missing = () => new BloomError("NOT_FOUND", "There is nothing at this address");
    const type = TYPES[extname(rel)];
    if (!type || rel.includes("\0") || rel.includes("\\") || rel.split("/").some((p) => p === "" || p.startsWith(".")) || !allow(rel)) throw missing();
    let data;
    try {
      const file = await realpath(join(await base, rel));
      if (!file.startsWith((await base) + sep)) throw missing();
      data = await readFile(file);
    } catch { throw missing(); }
    const tag = `"${sha(data).toString("base64url").slice(0, 22)}"`;
    const headers = { "Content-Type": type, ETag: tag, "Cache-Control": "no-cache", ...(type.startsWith("text/html") ? { "Content-Security-Policy": PAGE_CSP } : {}), ...extra };
    if (req.headers["if-none-match"] === tag) return reply("", { status: 304, headers });
    return reply(data, { headers });
  };
}

/* ----------------------------------------------------------------- storage */

/** Loads node:sqlite without its "experimental" notice, which means nothing to the person running Bloom. */
export async function openDatabase(path) {
  const emit = process.emitWarning;
  process.emitWarning = (w, ...rest) => (/SQLite/.test(String(w?.message ?? w)) ? undefined : emit.call(process, w, ...rest));
  let DatabaseSync;
  try { ({ DatabaseSync } = await import("node:sqlite")); } catch {
    throw new Error("Bloom needs Node 22.13 or newer. Install the current version from nodejs.org.");
  } finally { process.emitWarning = emit; }
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;");
  return db;
}
export function transaction(db, work) {
  db.exec("BEGIN IMMEDIATE");
  try { const out = work(); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
}

/** Where a page of a view ended, so the next one can start there without counting past earlier records. */
const cursorOf = (r) => Buffer.from(JSON.stringify([r.ts, r.uid, r.subject])).toString("base64url");
function readCursor(text) {
  try {
    const [ts, uid, subject, ...rest] = JSON.parse(Buffer.from(text, "base64url").toString());
    if (Number.isSafeInteger(ts) && typeof uid === "string" && typeof subject === "string" && !rest.length) return [ts, uid, subject];
  } catch { /* refused below */ }
  throw new BloomError("INVALID_INPUT", "Use the next value of the page before", { field: "after" });
}
const whole = (value, fallback, min, max, name) => {
  if (value === null) return fallback;
  const n = /^\d{1,9}$/.test(value) ? Number(value) : NaN;
  if (!(n >= min && n <= max)) throw new BloomError("INVALID_INPUT", `${name} must be a whole number from ${min} to ${max}`, { field: name });
  return n;
};

/* ----------------------------------------------------------------- service */

/**
 * rules: the module at src/index.js.
 *   data:     { record, summarize, beforeWrite?(record, has) }   has(subject, uid) checks stored records
 *   analysis: { run }
 */
export async function createService({ manifest: raw, rules, sample = [], root, key, mode = "sample", dbPath = ":memory:", log }) {
  const manifest = parseManifest(raw);
  if (!["sample", "live"].includes(mode)) throw new Error("MODE must be sample or live");
  if (typeof key !== "string" || !/^[\x21-\x7e]{32,512}$/.test(key)) throw new Error("SERVICE_KEY needs at least 32 characters without spaces");
  const about = { api: API, id: manifest.id, version: manifest.version, mode };
  const guard = (handler) => (ctx) => {
    const token = bearer(ctx.req);
    if (!token || !sameSecret(token, key)) throw new BloomError("UNAUTHENTICATED", "The service key is missing or wrong");
    return handler(ctx);
  };
  const routes = [["GET", "/healthz", () => about], ["GET", "/bloom.json", () => reply(raw, { headers: { "Access-Control-Allow-Origin": "*" } })]];
  let db = null;
  const streams = new Set();

  if (manifest.kind === "analysis") {
    if (typeof rules.run !== "function") throw new Error("An analysis function must export run(input)");
    routes.push(["POST", "/v2/run", guard(async ({ json }) => {
      const input = await json();
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new BloomError("INVALID_INPUT", "Send the input as an object");
      return { ...about, ...(await rules.run(input)) };
    })]);
  } else {
    const { record, summarize, beforeWrite } = rules;
    if (!record?.parse || typeof summarize !== "function") throw new Error("A data function must export record and summarize(records)");
    db = await openDatabase(dbPath);
    db.exec(`CREATE TABLE IF NOT EXISTS owner(id TEXT PRIMARY KEY, mode TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS records(subject TEXT NOT NULL, uid TEXT NOT NULL, ts INTEGER NOT NULL, body TEXT NOT NULL,
        collected TEXT NOT NULL, PRIMARY KEY(subject, uid)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS by_time ON records(ts DESC, uid DESC);
      CREATE INDEX IF NOT EXISTS by_subject ON records(subject, ts DESC, uid DESC);`);
    const owner = db.prepare("SELECT id, mode FROM owner").get();
    if (owner && (owner.id !== manifest.id || owner.mode !== mode)) { db.close(); throw new Error("This database belongs to another function or mode. Use a separate file."); }
    if (!owner) db.prepare("INSERT INTO owner VALUES(?,?)").run(manifest.id, mode);

    const find = db.prepare("SELECT body FROM records WHERE subject=? AND uid=?");
    const put = db.prepare(`INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(subject,uid) DO UPDATE
      SET ts=excluded.ts, body=excluded.body, collected=excluded.collected`);
    const has = (subject, uid) => find.get(subject, uid) !== undefined;
    const boot = randomBytes(6).toString("hex");
    let revision = 0;
    const cache = new Map();

    const ingest = (rows) => {
      const items = parseBatch(record, rows);
      const wrong = items.find((r) => (r.quality === "sample") !== (mode === "sample"));
      if (wrong) throw new BloomError("INVALID_INPUT", mode === "sample" ? "This is a sample workspace. It accepts sample records only" : "Sample records cannot be added to a live workspace", { field: "quality" });
      const now = new Date().toISOString();
      const touched = new Set();
      let changed = 0;
      transaction(db, () => {
        // Oldest first, so a reply can follow its parent in one batch.
        for (const r of items.toReversed()) {
          const subject = r.instrument ?? r.country, body = stableStringify(r), old = find.get(subject, r.uid);
          if (old?.body === body) continue;
          if (old && manifest.immutable) throw new BloomError("CONFLICT", "Saved records cannot be changed here", { uid: r.uid });
          beforeWrite?.(r, has);
          put.run(subject, r.uid, Date.parse(r.at), body, now);
          touched.add(subject);
          changed++;
        }
      });
      if (changed) {
        revision++;
        cache.clear();
        const event = `event: change\ndata: ${JSON.stringify({ changed, subjects: [...touched].slice(0, 200) })}\n\n`;
        for (const s of streams) if (!s.subject || touched.has(s.subject)) s.res.write(event);
      }
      return { received: rows.length, changed };
    };
    if (mode === "sample" && sample.length && !db.prepare("SELECT 1 FROM records LIMIT 1").get()) ingest(sample);

    const subjectOf = (query) => {
      const field = manifest.subject, value = query.get(field);
      if (query.has(field === "country" ? "instrument" : "country")) throw new BloomError("INVALID_INPUT", `Filter this function by ${field}`);
      if (value !== null && !(field === "country" ? /^[A-Z]{2}$/.test(value) : isInstrument(value))) throw new BloomError("INVALID_INPUT", `Invalid ${field}`, { field });
      return value;
    };
    const view = ({ req, query }) => {
      const subject = subjectOf(query), after = query.has("after") ? readCursor(query.get("after")) : null;
      const limit = whole(query.get("limit"), 2000, 1, after ? 20000 : 5000, "limit"), offset = whole(query.get("offset"), 0, 0, 1e9, "offset");
      const from = query.has("from") ? parseTime(query.get("from")) : null, to = query.has("to") ? parseTime(query.get("to")) : null;
      const id = JSON.stringify([subject, limit, offset, from, to, after]);
      const etag = `W/"${sha(boot + revision + id).toString("base64url").slice(0, 20)}"`;
      if (req.headers["if-none-match"] === etag) return reply("", { status: 304, headers: { ETag: etag } });
      let body = cache.get(id);
      if (!body) {
        const clauses = [], args = [];
        if (subject !== null) { clauses.push("subject=?"); args.push(subject); }
        if (from !== null) { clauses.push("ts>=?"); args.push(from); }
        if (to !== null) { clauses.push("ts<=?"); args.push(to); }
        const filter = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
        const { total } = db.prepare("SELECT count(*) AS total FROM records" + filter).get(...args);
        if (after) { clauses.push("ts<=?", "(ts<? OR uid<? OR (uid=? AND subject>?))"); args.push(after[0], after[0], after[1], after[1], after[2]); }
        const where = clauses.length ? " WHERE " + clauses.join(" AND ") : "";
        // One more than asked for shows whether anything follows.
        const rows = db.prepare(`SELECT body, collected, ts, uid, subject FROM records${where} ORDER BY ts DESC, uid DESC, subject LIMIT ? OFFSET ?`).all(...args, limit + 1, offset), more = rows.length > limit;
        if (more) rows.pop();
        const records = rows.map((r) => JSON.parse(r.body));
        body = JSON.stringify({
          ...about, total, offset, limit, more, ...(more ? { next: cursorOf(rows.at(-1)) } : {}),
          collectedAt: rows.reduce((m, r) => (m === null || r.collected > m ? r.collected : m), null),
          records, ...(after ? {} : { summary: summarize(records) }),
        });
        if (after) return reply(body);
        if (cache.size > 50) cache.delete(cache.keys().next().value);
        cache.set(id, body);
      }
      return reply(body, { headers: { ETag: etag } });
    };
    const stream = ({ req, res, query }) => {
      const subject = subjectOf(query);
      if (streams.size >= 200) throw new BloomError("UNAVAILABLE", "Too many live connections");
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff" });
      res.write("retry: 3000\n\n");
      if (req.method === "HEAD") { res.end(); return HANDLED; }
      const entry = { subject, res };
      streams.add(entry);
      res.on("close", () => streams.delete(entry));
      return HANDLED;
    };
    routes.push(
      ["GET", "/v2/schema", guard(() => record.schema)],
      ["GET", "/v2/view", guard(view)],
      ["GET", "/v2/stream", guard(stream)],
      ["POST", "/v2/ingest", guard(async ({ json }) => ingest(await json()))],
    );
  }
  if (root) routes.push(["GET", "/*", staticFiles(root, (p) => /^(src|shared)\//.test(p) || /^[A-Za-z0-9_-]+\.(html|webmanifest|svg|png|ico)$/.test(p) || p === "sw.js", { "Access-Control-Allow-Origin": "*" })]);

  const server = createApp(routes, { log });
  const beat = setInterval(() => { for (const s of streams) s.res.write(": keep\n\n"); }, 25000);
  beat.unref();
  server.on("close", () => { clearInterval(beat); db?.close(); });
  const stop = () => new Promise((done) => {
    for (const s of streams) s.res.end();
    server.close(done);
    server.closeIdleConnections();
    setTimeout(() => server.closeAllConnections(), 2000).unref();
  });
  return { server, stop, manifest };
}

export function listen(server, port, host = "127.0.0.1") {
  return new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, host, () => { server.off("error", fail); done(server.address().port); });
  });
}

/**
 * server.js of a function:
 *   import { serve } from "./shared/bloom-service.js";
 *   import * as rules from "./src/index.js";
 *   await serve({ root: import.meta.dirname, rules });
 * Settings: PORT, BIND, SERVICE_KEY, MODE (sample or live), DB.
 */
export async function serve({ root, rules, env = process.env }) {
  const read = (name) => JSON.parse(readFileSync(join(root, name), "utf8"));
  const manifest = read("bloom.json");
  const mode = env.MODE || "sample", host = env.BIND || "127.0.0.1";
  let sample = [];
  if (mode === "sample" && manifest.kind === "data") sample = read("src/sample.json");
  const made = !env.SERVICE_KEY;
  if (made && !["127.0.0.1", "::1", "localhost"].includes(host)) throw new Error("Set SERVICE_KEY before opening this service to a network");
  const key = env.SERVICE_KEY || randomBytes(32).toString("base64url");
  const service = await createService({
    manifest, rules, sample, root, key, mode, dbPath: env.DB || join(root, ".data", `${mode}.db`), log: (e) => console.error(e),
  });
  const port = await listen(service.server, Number(env.PORT || 8300 + Number(manifest.id)), host);
  console.log(`${manifest.name} (${mode}) is at http://${host === "0.0.0.0" ? "localhost" : host.includes(":") ? `[${host}]` : host}:${port}/`);
  if (made) console.log(`Service key for this run: ${key}`);
  const end = () => service.stop().then(() => process.exit(0));
  process.once("SIGINT", end);
  process.once("SIGTERM", end);
  return service;
}
