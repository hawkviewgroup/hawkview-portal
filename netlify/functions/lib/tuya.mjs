// Tuya Cloud (OpenAPI) client for the WT-DMX-M Wi-Fi DMX512 controllers.
// Needs env vars: TUYA_CLIENT_ID, TUYA_CLIENT_SECRET, TUYA_REGION (us | eu | cn | in | ueaz | weaz or a full URL)
import crypto from "node:crypto";
import { getDemo, setDemo, getPixelState, setPixelState } from "./store.mjs";

const HOSTS = {
  us: "https://openapi.tuyaus.com",
  ueaz: "https://openapi-ueaz.tuyaus.com",
  eu: "https://openapi.tuyaeu.com",
  weaz: "https://openapi-weaz.tuyaeu.com",
  cn: "https://openapi.tuyacn.com",
  in: "https://openapi.tuyain.com",
};

export const tuyaLive = () => !!(process.env.TUYA_CLIENT_ID && process.env.TUYA_CLIENT_SECRET);
const host = () => { const r = (process.env.TUYA_REGION || "us").trim(); return HOSTS[r.toLowerCase()] || r; };
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const hmac = (s) => crypto.createHmac("sha256", process.env.TUYA_CLIENT_SECRET).update(s).digest("hex").toUpperCase();

let cachedToken = null;

async function rawCall(method, path, body, accessToken) {
  const t = Date.now().toString();
  const nonce = crypto.randomUUID();
  const bodyStr = body ? JSON.stringify(body) : "";
  const stringToSign = [method, sha256(bodyStr), "", path].join("\n");
  const clientId = process.env.TUYA_CLIENT_ID;
  const headers = {
    client_id: clientId,
    t, nonce,
    sign_method: "HMAC-SHA256",
    sign: hmac(clientId + (accessToken || "") + t + nonce + stringToSign),
    "Content-Type": "application/json",
  };
  if (accessToken) headers.access_token = accessToken;
  const res = await fetch(host() + path, { method, headers, body: bodyStr || undefined });
  return res.json();
}

async function token() {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.value;
  const j = await rawCall("GET", "/v1.0/token?grant_type=1");
  if (!j.success) throw new Error(`Tuya login failed (${j.code}): ${j.msg}`);
  cachedToken = { value: j.result.access_token, exp: Date.now() + j.result.expire_time * 1000 };
  return cachedToken.value;
}

export async function tuya(method, path, body) {
  let j = await rawCall(method, path, body, await token());
  if (!j.success && (j.code === 1010 || j.code === 1011)) { // token expired / invalid
    cachedToken = null;
    j = await rawCall(method, path, body, await token());
  }
  if (!j.success) throw new Error(`Tuya error ${j.code}: ${j.msg}`);
  return j.result;
}

// ---------- Light helpers (work in demo mode too) ----------

const toMap = (list) => Object.fromEntries((list || []).map((x) => [x.code, x.value]));

// Read a controller and return a simple state object.
export async function readLight(deviceId, zone = {}) {
  if (!tuyaLive()) return { ...(await getDemo(deviceId)), online: true, demo: true };
  if (zone.mode === "pixel") return readPixel(deviceId);
  const [status, info] = await Promise.all([
    tuya("GET", `/v1.0/devices/${deviceId}/status`),
    tuya("GET", `/v1.0/devices/${deviceId}`).catch(() => ({})),
  ]);
  const m = toMap(status);
  const v2 = "colour_data_v2" in m || "bright_value_v2" in m;
  const max = v2 ? 1000 : 255;
  let colour = m.colour_data_v2 ?? m.colour_data ?? { h: 0, s: max, v: max };
  if (typeof colour === "string") { try { colour = JSON.parse(colour); } catch { colour = { h: 0, s: max, v: max }; } }
  const bright = m.bright_value_v2 ?? m.bright_value ?? max;
  return {
    online: info.online !== false,
    on: !!(m.switch_led ?? m.switch),
    mode: m.work_mode || "colour",
    h: colour.h, s: Math.round((colour.s / max) * 1000), v: Math.round((colour.v / max) * 1000),
    brightness: Math.round((bright / max) * 1000),
  };
}

// Apply an action. action: {type:"power",on} | {type:"colour",h,s,v} | {type:"white",brightness} | {type:"brightness",value}
export async function applyLight(deviceId, action, zone = {}) {
  if (tuyaLive() && zone.mode === "pixel") return applyPixel(deviceId, action, zone);
  if (!tuyaLive()) {
    const st = await getDemo(deviceId);
    if (action.type === "power") st.on = !!action.on;
    if (action.type === "colour") Object.assign(st, { on: true, mode: "colour", h: action.h, s: action.s, v: action.v });
    if (action.type === "white") Object.assign(st, { on: true, mode: "white", brightness: action.brightness });
    if (action.type === "brightness") { if (st.mode === "white") st.brightness = action.value; else st.v = action.value; }
    await setDemo(deviceId, st);
    return;
  }
  const m = toMap(await tuya("GET", `/v1.0/devices/${deviceId}/status`));
  const v2 = "colour_data_v2" in m || "bright_value_v2" in m;
  const max = v2 ? 1000 : 255;
  const sc = (x) => Math.max(v2 ? 10 : 0, Math.round((Math.max(0, Math.min(1000, x)) / 1000) * max));
  const sw = "switch_led" in m ? "switch_led" : "switch";
  const colourCode = v2 ? "colour_data_v2" : "colour_data";
  const brightCode = v2 ? "bright_value_v2" : "bright_value";
  let cmds = [];
  if (action.type === "power") cmds = [{ code: sw, value: !!action.on }];
  if (action.type === "colour") cmds = [{ code: sw, value: true }, { code: "work_mode", value: "colour" },
    { code: colourCode, value: { h: Math.round(action.h) % 361, s: sc(action.s), v: sc(action.v) } }];
  if (action.type === "white") cmds = [{ code: sw, value: true }, { code: "work_mode", value: "white" }, { code: brightCode, value: sc(action.brightness) }];
  if (action.type === "brightness") {
    if ((m.work_mode || "colour") === "white") cmds = [{ code: brightCode, value: sc(action.value) }];
    else {
      let c = m[colourCode] ?? { h: 0, s: max };
      if (typeof c === "string") c = JSON.parse(c);
      cmds = [{ code: colourCode, value: { h: c.h, s: c.s, v: sc(action.value) } }];
    }
  }
  if (!cmds.length) throw new Error("Unknown action");
  await tuya("POST", `/v1.0/devices/${deviceId}/commands`, { commands: cmds });
}

// ---------- Pixel mode ----------
// For floods whose DMX layout starts with a dimmer channel (e.g. the current RGBW floods on d002).
// The WT-DMX-M treats every 4 DMX channels as one "pixel" (block in Smart Life's paint screen).
// We keep the dimmer block(s) painted a fixed colour (green by default) so the flood's dimmer
// stays at full, and paint the colour block(s) with the colour the client picks.
//
// paint_colour_data (DP 61, raw), worked out from captures of the Smart Life app:
//   00 02 00 14 01 | H(2) S(2) V(2) | 0x80+N | block numbers (1-based)
//   byte 3 = 0x14 (20 blocks on the app's strip), byte 4 = 01 pencil (00 = fill whole strip)
const PAINT_BLOCKS = 20;

export function paintPayload(h, s, v, blocks) {
  const list = [...new Set(blocks)].filter((b) => b >= 1 && b <= PAINT_BLOCKS).slice(0, 20);
  const w16 = (x) => [(x >> 8) & 255, x & 255];
  const bytes = [0x00, 0x02, 0x00, PAINT_BLOCKS, 0x01,
    ...w16(Math.round(h) % 361), ...w16(Math.round(s)), ...w16(Math.round(v)),
    0x80 | list.length, ...list];
  return Buffer.from(bytes).toString("base64");
}

// Fill the whole strip with one colour (paint bucket): 00 02 01 14 00 | H S V
export function fillPayload(h, s, v) {
  const w16 = (x) => [(x >> 8) & 255, x & 255];
  return Buffer.from([0x00, 0x02, 0x01, PAINT_BLOCKS, 0x00,
    ...w16(Math.round(h) % 361), ...w16(Math.round(s)), ...w16(Math.round(v))]).toString("base64");
}

const parseBlocks = (x, dflt) => {
  const list = String(x ?? "").split(/[^0-9]+/).map(Number).filter((n) => n >= 1 && n <= PAINT_BLOCKS);
  return list.length ? list : dflt;
};

const sendProps = (deviceId, props) => tuya("POST", `/v2.0/cloud/thing/${deviceId}/shadow/properties/issue`,
  { properties: JSON.stringify(props) });

async function readPixel(deviceId) {
  const [status, info] = await Promise.all([
    tuya("GET", `/v1.0/devices/${deviceId}/status`),
    tuya("GET", `/v1.0/devices/${deviceId}`).catch(() => ({})),
  ]);
  const m = toMap(status);
  const st = await getPixelState(deviceId);
  return { ...st, online: info.online !== false, on: !!(m.switch_led ?? m.switch) };
}

async function applyPixel(deviceId, action, zone) {
  const st = await getPixelState(deviceId);
  if (action.type === "power") {
    await tuya("POST", `/v1.0/devices/${deviceId}/commands`, { commands: [{ code: "switch_led", value: !!action.on }] });
    st.on = !!action.on;
    await setPixelState(deviceId, st);
    return;
  }
  if (action.type === "colour") Object.assign(st, { mode: "colour", h: action.h, s: action.s, v: action.v });
  else if (action.type === "white") Object.assign(st, { mode: "white", brightness: action.brightness });
  else if (action.type === "brightness") { if (st.mode === "white") st.brightness = action.value; else st.v = action.value; }
  else throw new Error("Unknown action");
  st.on = true;

  // White = equal R, G and B (saturation 0) on the colour block
  const [h, s, v] = st.mode === "white" ? [0, 0, st.brightness] : [st.h, st.s, st.v];
  const dimmerBlocks = parseBlocks(zone.dimmerBlocks, [1]);
  // "all" (or blank) = fill the whole strip with the colour, then paint the dimmer blocks.
  // This is exactly what worked by hand in Smart Life, and leaves no old colours on other blocks.
  const fillAll = !zone.colourBlocks || /^\s*all\s*$/i.test(zone.colourBlocks);
  const colourBlocks = parseBlocks(zone.colourBlocks, [2]);
  const dimmerHue = Number.isFinite(+zone.dimmerHue) ? +zone.dimmerHue : 120;

  await tuya("POST", `/v1.0/devices/${deviceId}/commands`, { commands: [
    { code: "switch_led", value: true }, { code: "work_mode", value: "colour" }] });
  if (fillAll) {
    await sendProps(deviceId, { paint_colour_data: fillPayload(h, s, Math.max(10, v)) });
    await new Promise((r) => setTimeout(r, 400));
    await sendProps(deviceId, { paint_colour_data: paintPayload(dimmerHue, 1000, 1000, dimmerBlocks) });
  } else {
    await sendProps(deviceId, { paint_colour_data: paintPayload(dimmerHue, 1000, 1000, dimmerBlocks) });
    await sendProps(deviceId, { paint_colour_data: paintPayload(h, s, Math.max(10, v), colourBlocks) });
  }
  await setPixelState(deviceId, st);
}
