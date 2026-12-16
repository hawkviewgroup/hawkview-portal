// Data storage. On Netlify this uses Netlify Blobs (built in, no setup).
// For local testing set HV_LOCAL_STORE=/path/to/file.json
import fs from "node:fs";

const EMPTY = () => ({ clients: [], cranes: [] });
let blobStore = null;

async function netlifyStore() {
  if (!blobStore) {
    const { getStore } = await import("@netlify/blobs");
    blobStore = getStore({ name: "hawkview-portal", consistency: "strong" });
  }
  return blobStore;
}

function localRead() {
  try { return JSON.parse(fs.readFileSync(process.env.HV_LOCAL_STORE, "utf8")); } catch { return {}; }
}
function localWrite(obj) { fs.writeFileSync(process.env.HV_LOCAL_STORE, JSON.stringify(obj, null, 2)); }

export async function getKey(key) {
  if (process.env.HV_LOCAL_STORE) return localRead()[key] ?? null;
  return (await netlifyStore()).get(key, { type: "json" });
}
export async function setKey(key, value) {
  if (process.env.HV_LOCAL_STORE) { const all = localRead(); all[key] = value; localWrite(all); return; }
  await (await netlifyStore()).setJSON(key, value);
}

export async function getData() {
  const d = (await getKey("data")) || EMPTY();
  d.clients ||= []; d.cranes ||= [];
  return d;
}
export const saveData = (d) => setKey("data", d);

// Demo-mode light state (used until Tuya keys are added)
export const getDemo = async (deviceId) => (await getKey("demo:" + deviceId)) || { on: false, mode: "colour", h: 0, s: 1000, v: 1000, brightness: 1000 };
export const setDemo = (deviceId, st) => setKey("demo:" + deviceId, st);

// Last colour sent to a pixel-mode controller (its paint data can't be read back as a simple colour)
export const getPixelState = async (deviceId) => (await getKey("px:" + deviceId)) || { on: true, mode: "colour", h: 0, s: 1000, v: 1000, brightness: 1000 };
export const setPixelState = (deviceId, st) => setKey("px:" + deviceId, st);
