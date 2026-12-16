// Hawkview Digital client portal API.  All routes live under /api/*
import crypto from "node:crypto";
import { getData, saveData } from "./lib/store.mjs";
import { makeToken, readToken, hashPassword, checkPassword, checkAdmin } from "./lib/auth.mjs";
import { readLight, applyLight, tuya, tuyaLive } from "./lib/tuya.mjs";
import { GROUPS, DEFAULT_TZ, cleanTimer, resetTimer } from "./lib/timers.mjs";

export const config = { path: "/api/*" };

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const fail = (msg, status = 400) => json({ error: msg }, status);
const newId = () => crypto.randomBytes(6).toString("hex");
const clean = (s, n = 120) => String(s ?? "").trim().slice(0, n);
const num = (x, lo, hi) => Math.max(lo, Math.min(hi, Number(x) || 0));

const artworkEmail = () => process.env.HV_ARTWORK_EMAIL || "info@hawkviewgroup.com.au";
const PX_PER_M = 96;

// Remove secrets before sending a client record to the browser
const publicClient = (c) => ({ id: c.id, name: c.name, username: c.username, active: c.active, craneIds: c.craneIds || [] });

async function whoAmI(req, data) {
  const t = readToken((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
  if (!t) return null;
  if (t.role === "admin") return { role: "admin", name: "Hawkview Admin" };
  const c = data.clients.find((x) => x.id === t.cid);
  if (!c || !c.active) return null; // revoked access takes effect immediately
  if ((c.tokenVersion || 0) !== (t.v || 0)) return null; // password changed
  return { role: "client", client: c, name: c.name };
}

const cranesFor = (me, data) => me.role === "admin" ? data.cranes : data.cranes.filter((k) => (me.client.craneIds || []).includes(k.id));

const readGroup = (list) => Promise.all((list || []).map(async (z, i) => {
  try { return { index: i, name: z.name, state: await readLight(z.deviceId, z) }; }
  catch (e) { return { index: i, name: z.name, state: { online: false }, error: e.message }; }
}));

const ZONE_TZS = ["Australia/Sydney", "Australia/Brisbane", "Australia/Melbourne", "Australia/Adelaide", "Australia/Darwin", "Australia/Perth", "Australia/Hobart"];

async function craneView(crane) {
  const [zones, letters] = await Promise.all([readGroup(crane.zones), readGroup(crane.letters)]);
  const timers = Object.fromEntries(GROUPS.map((g) => [g, cleanTimer(crane.timers?.[g] || {})]));
  const signs = (crane.signs || []).map((s) => ({
    name: s.name, widthM: s.widthM, heightM: s.heightM,
    widthPx: Math.round(s.widthM * PX_PER_M), heightPx: Math.round(s.heightM * PX_PER_M),
    manageUrl: s.manageUrl || "",
  }));
  return { id: crane.id, name: crane.name, site: crane.site, tz: crane.tz || DEFAULT_TZ, zones, letters, signs, timers };
}

// A list of Tuya controllers (jib lights or block letters)
const devList = (arr, dflt) => (Array.isArray(arr) ? arr : []).slice(0, 8)
  .map((z) => ({
    name: clean(z.name, 40) || dflt, deviceId: clean(z.deviceId, 64),
    mode: z.mode === "pixel" ? "pixel" : "standard",
    dimmerBlocks: clean(z.dimmerBlocks, 40) || "1",
    colourBlocks: clean(z.colourBlocks, 40) || "all",
    dimmerHue: num(z.dimmerHue ?? 120, 0, 360),
  }))
  .filter((z) => z.deviceId);

function sanitiseCrane(b, existing = {}) {
  return {
    id: existing.id || newId(),
    name: clean(b.name) || "Unnamed crane",
    site: clean(b.site),
    tz: ZONE_TZS.includes(b.tz) ? b.tz : DEFAULT_TZ,
    zones: devList(b.zones, "Jib lights"),
    letters: devList(b.letters, "Block letters"),
    timers: existing.timers || {},
    signs: (Array.isArray(b.signs) ? b.signs : []).slice(0, 8).map((s) => ({
      name: clean(s.name, 40) || "Sign",
      widthM: num(s.widthM, 1, 20), heightM: num(s.heightM, 1, 10),
      manageUrl: /^https:\/\//.test(s.manageUrl || "") ? clean(s.manageUrl, 300) : "",
    })),
  };
}

export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api/, "").replace(/\/$/, "");
  const method = req.method;
  const body = method === "GET" ? {} : await req.json().catch(() => ({}));

  try {
    const data = await getData();

    // ---------- Login ----------
    if (path === "/login" && method === "POST") {
      const u = clean(body.username).toLowerCase();
      const c = data.clients.find((x) => x.username === u);
      if (!c || !c.active || !checkPassword(body.password, c.passHash)) {
        await new Promise((r) => setTimeout(r, 600));
        return fail("Wrong username or password", 401);
      }
      return json({ token: makeToken({ role: "client", cid: c.id, v: c.tokenVersion || 0 }), name: c.name });
    }
    if (path === "/admin/login" && method === "POST") {
      if (!process.env.ADMIN_PASSWORD) return fail("ADMIN_PASSWORD is not set in Netlify yet", 500);
      if (!checkAdmin(body.password)) { await new Promise((r) => setTimeout(r, 800)); return fail("Wrong password", 401); }
      return json({ token: makeToken({ role: "admin" }), name: "Hawkview Admin" });
    }

    const me = await whoAmI(req, data);
    if (!me) return fail("Please log in", 401);

    // ---------- Client + admin: view and control ----------
    if (path === "/me" && method === "GET") {
      const cranes = await Promise.all(cranesFor(me, data).map(craneView));
      return json({ name: me.name, role: me.role, demo: !tuyaLive(), digitalLive: false, artworkEmail: artworkEmail(), cranes });
    }

    let m = path.match(/^\/cranes\/([\w-]+)\/lights$/);
    if (m && method === "POST") {
      const crane = cranesFor(me, data).find((k) => k.id === m[1]);
      if (!crane) return fail("Crane not found", 404);
      const zones = (body.group === "letters" ? crane.letters : crane.zones) || [];
      const a = body.action || {};
      const jobs = [];
      if (a.type === "alternate") {
        // Two-colour: zone 1, 3, 5... get colour A; zone 2, 4, 6... get colour B
        zones.forEach((z, i) => {
          const c = i % 2 === 0 ? a.a : a.b;
          jobs.push(applyLight(z.deviceId, { type: "colour", h: num(c?.h, 0, 360), s: num(c?.s, 0, 1000), v: num(c?.v ?? 1000, 0, 1000) }, z));
        });
      } else {
        const targets = body.zone === "all" || body.zone == null ? zones : [zones[Number(body.zone)]].filter(Boolean);
        if (!targets.length) return fail("Nothing set up on this crane yet");
        const act = { type: a.type };
        if (a.type === "power") act.on = !!a.on;
        else if (a.type === "colour") Object.assign(act, { h: num(a.h, 0, 360), s: num(a.s, 0, 1000), v: num(a.v ?? 1000, 0, 1000) });
        else if (a.type === "white") act.brightness = num(a.brightness ?? 1000, 0, 1000);
        else if (a.type === "brightness") act.value = num(a.value, 0, 1000);
        else return fail("Unknown action");
        targets.forEach((z) => jobs.push(applyLight(z.deviceId, act, z)));
      }
      const results = await Promise.allSettled(jobs);
      const errors = results.filter((r) => r.status === "rejected").map((r) => r.reason.message);
      if (errors.length === results.length && errors.length) return fail(errors[0], 502);
      return json({ ok: true, crane: await craneView(crane), warnings: errors });
    }

    m = path.match(/^\/cranes\/([\w-]+)\/timers$/);
    if (m && method === "POST") {
      if (!cranesFor(me, data).some((k) => k.id === m[1])) return fail("Crane not found", 404);
      if (!GROUPS.includes(body.group)) return fail("Unknown timer");
      const crane = data.cranes.find((k) => k.id === m[1]);
      crane.timers = { ...(crane.timers || {}), [body.group]: cleanTimer(body) };
      await saveData(data);
      await resetTimer(crane.id, body.group); // applies within 5 minutes
      return json({ ok: true, timer: crane.timers[body.group] });
    }

    // ---------- Admin only ----------
    if (me.role !== "admin") return fail("Not allowed", 403);

    if (path === "/admin/data" && method === "GET") {
      // Which settings the app can see (true/false only, never the values)
      const env = {
        TUYA_CLIENT_ID: !!process.env.TUYA_CLIENT_ID, TUYA_CLIENT_SECRET: !!process.env.TUYA_CLIENT_SECRET,
        TUYA_REGION: process.env.TUYA_REGION ? "set" : "missing",
        TUYA_ACCESS_ID_wrong_name: !!process.env.TUYA_ACCESS_ID, TUYA_ACCESS_SECRET_wrong_name: !!process.env.TUYA_ACCESS_SECRET,
      };
      return json({ demo: !tuyaLive(), env, cranes: data.cranes, clients: data.clients.map(publicClient) });
    }

    if (path === "/admin/cranes" && method === "POST") {
      const existing = body.id ? data.cranes.find((k) => k.id === body.id) : null;
      if (body.id && !existing) return fail("Crane not found", 404);
      const crane = sanitiseCrane(body, existing || {});
      if (existing) data.cranes[data.cranes.indexOf(existing)] = crane; else data.cranes.push(crane);
      await saveData(data);
      return json({ ok: true, crane });
    }
    m = path.match(/^\/admin\/cranes\/([\w-]+)$/);
    if (m && method === "DELETE") {
      data.cranes = data.cranes.filter((k) => k.id !== m[1]);
      data.clients.forEach((c) => { c.craneIds = (c.craneIds || []).filter((id) => id !== m[1]); });
      await saveData(data);
      return json({ ok: true });
    }

    if (path === "/admin/clients" && method === "POST") {
      const username = clean(body.username, 40).toLowerCase().replace(/[^a-z0-9._@-]/g, "");
      if (!username) return fail("Username is required");
      const clash = data.clients.find((c) => c.username === username && c.id !== body.id);
      if (clash) return fail("That username is already used");
      let c = body.id ? data.clients.find((x) => x.id === body.id) : null;
      if (body.id && !c) return fail("Client not found", 404);
      if (!c) {
        if (!body.password || String(body.password).length < 6) return fail("Password must be at least 6 characters");
        c = { id: newId(), tokenVersion: 0 };
        data.clients.push(c);
      }
      c.name = clean(body.name) || username;
      c.username = username;
      c.active = body.active !== false;
      c.craneIds = (Array.isArray(body.craneIds) ? body.craneIds : []).filter((id) => data.cranes.some((k) => k.id === id));
      if (body.password) {
        if (String(body.password).length < 6) return fail("Password must be at least 6 characters");
        c.passHash = hashPassword(String(body.password));
        c.tokenVersion = (c.tokenVersion || 0) + 1; // logs out old sessions
      }
      await saveData(data);
      return json({ ok: true, client: publicClient(c) });
    }
    m = path.match(/^\/admin\/clients\/([\w-]+)$/);
    if (m && method === "DELETE") {
      data.clients = data.clients.filter((c) => c.id !== m[1]);
      await saveData(data);
      return json({ ok: true });
    }

    // Device check: shows what the controller reports (for setting up a new crane)
    m = path.match(/^\/admin\/device\/([\w-]+)$/);
    if (m && method === "GET") {
      if (!tuyaLive()) return json({ demo: true, state: await readLight(m[1]) });
      const [info, status] = await Promise.all([
        tuya("GET", `/v1.0/devices/${m[1]}`),
        tuya("GET", `/v1.0/devices/${m[1]}/status`),
      ]);
      return json({ name: info.name, online: info.online, product: info.product_name, status });
    }

    return fail("Not found", 404);
  } catch (e) {
    console.error(e);
    return fail(e.message || "Server error", 500);
  }
};
