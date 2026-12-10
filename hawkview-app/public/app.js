// Hawkview client portal
const $ = (id) => document.getElementById(id);

const PRESETS = [
  { name: "Hawkview", h: 349, s: 870 },
  { name: "Red", h: 0, s: 1000 },
  { name: "Orange", h: 25, s: 1000 },
  { name: "Yellow", h: 52, s: 1000 },
  { name: "Green", h: 120, s: 1000 },
  { name: "Aqua", h: 180, s: 1000 },
  { name: "Blue", h: 225, s: 1000 },
  { name: "Purple", h: 275, s: 1000 },
  { name: "Pink", h: 320, s: 800 },
  { name: "White", white: true },
];

// ---------- token storage ----------
let memToken = null;
const store = {
  get() { try { return localStorage.getItem("hv_token") || memToken; } catch { return memToken; } },
  set(t) { memToken = t; try { t ? localStorage.setItem("hv_token", t) : localStorage.removeItem("hv_token"); } catch {} },
};

async function api(path, opts = {}) {
  const res = await fetch("/api" + path, {
    method: opts.method || "GET",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (store.get() || "") },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== "/login") { store.set(null); showLogin(); throw new Error("Please log in again"); }
  if (!res.ok) throw new Error(data.error || "Something went wrong");
  return data;
}

let toastTimer;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

const hsl = (h, s, v = 1000) => {
  // HSV (0-360, 0-1000, 0-1000) -> CSS colour
  const S = s / 1000, V = Math.max(0.35, v / 1000);
  const L = V * (1 - S / 2);
  const SL = L === 0 || L === 1 ? 0 : (V - L) / Math.min(L, 1 - L);
  return `hsl(${h} ${Math.round(SL * 100)}% ${Math.round(L * 100)}%)`;
};
const stateColour = (st) => !st || !st.on ? "#333" : st.mode === "white" ? "#fff6dc" : hsl(st.h, st.s, st.v);

// ---------- state ----------
let me = null, crane = null, zone = "all", tab = "lights";

// ---------- views ----------
function showLogin() {
  $("appView").classList.add("hide");
  $("loginView").classList.remove("hide");
}

async function load() {
  if (!store.get()) return showLogin();
  try { me = await api("/me"); } catch { return; }
  $("loginView").classList.add("hide");
  $("appView").classList.remove("hide");
  $("demoBanner").classList.toggle("hide", !me.demo);
  $("hello").textContent = me.role === "admin" ? "All cranes" : `Hi ${me.name}`;
  renderList();
  const keep = crane && me.cranes.find((c) => c.id === crane.id);
  if (keep) openCrane(keep.id);
  else if (me.cranes.length === 1) openCrane(me.cranes[0].id);
  else showList();
}

function showList() {
  crane = null;
  $("craneView").classList.add("hide");
  $("listView").classList.remove("hide");
  $("backBtn").style.visibility = "hidden";
}

function renderList() {
  const list = $("craneList"); list.innerHTML = "";
  if (!me.cranes.length) { list.innerHTML = '<div class="card">No cranes are linked to your login yet. Contact Hawkview.</div>'; return; }
  me.cranes.forEach((c) => {
    const el = document.createElement("div");
    el.className = "card crane-item";
    const dots = c.zones.map((z) => `<span class="dot" style="background:${stateColour(z.state)}"></span>`).join("");
    const what = [c.zones.length ? "Lights" : "", c.signs.length ? `${c.signs.length} sign${c.signs.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
    el.innerHTML = `<div><div class="nm" style="font-weight:600"></div><div class="site"></div><div style="display:flex;gap:5px;margin-top:8px">${dots}</div></div><div class="chev">›</div>`;
    el.querySelector(".nm").textContent = c.name;
    el.querySelector(".site").textContent = [c.site, what].filter(Boolean).join(" · ");
    el.onclick = () => openCrane(c.id);
    list.appendChild(el);
  });
}

function openCrane(id) {
  crane = me.cranes.find((c) => c.id === id);
  if (!crane) return showList();
  $("listView").classList.add("hide");
  $("craneView").classList.remove("hide");
  $("backBtn").style.visibility = me.cranes.length > 1 ? "visible" : "hidden";
  $("craneName").textContent = crane.name;
  $("craneSite").textContent = crane.site || "";
  if (zone !== "all" && !crane.zones[zone]) zone = "all";
  setTab(tab);
  renderLights();
  renderSigns();
}

function setTab(t) {
  tab = t;
  $("tabLights").classList.toggle("on", t === "lights");
  $("tabSigns").classList.toggle("on", t === "signs");
  $("lightsPane").classList.toggle("hide", t !== "lights");
  $("signsPane").classList.toggle("hide", t !== "signs");
}

// ---------- lights ----------
function renderLights() {
  const has = crane.zones.length > 0;
  $("noLights").classList.toggle("hide", has);
  $("lightsCtl").classList.toggle("hide", !has);
  if (!has) return;

  const zs = $("zones"); zs.innerHTML = "";
  const mk = (label, key, st, offline) => {
    const b = document.createElement("button");
    b.className = "chip" + (zone === key ? " on" : "");
    b.innerHTML = `<span class="dot"></span><span></span>${offline ? ' <span class="offline">offline</span>' : ""}`;
    b.querySelector(".dot").style.background = st ? stateColour(st) : "linear-gradient(90deg," + crane.zones.map((z) => stateColour(z.state)).join(",") + ")";
    b.querySelector("span:nth-child(2)").textContent = label;
    b.onclick = () => { zone = key; renderLights(); };
    zs.appendChild(b);
  };
  if (crane.zones.length > 1) mk("All lights", "all", null, false);
  crane.zones.forEach((z, i) => mk(z.name, i, z.state, z.state.online === false));

  // Reflect current state in sliders
  const ref = zone === "all" ? crane.zones[0].state : crane.zones[zone].state;
  if (ref) {
    if (ref.mode !== "white") { $("hue").value = ref.h ?? 0; $("sat").value = ref.s ?? 1000; }
    $("bri").value = ref.mode === "white" ? ref.brightness ?? 1000 : ref.v ?? 1000;
  }
  updateLabels();
  $("twoWrap").classList.toggle("hide", crane.zones.length < 2);
}

function updateLabels() {
  $("hueVal").innerHTML = `<span class="dot" style="display:inline-block;vertical-align:middle;background:${hsl(+$("hue").value, +$("sat").value)}"></span>`;
  $("satVal").textContent = Math.round($("sat").value / 10) + "%";
  $("briVal").textContent = Math.round($("bri").value / 10) + "%";
  $("sat").style.background = `linear-gradient(90deg,#fff,${hsl(+$("hue").value, 1000)})`;
  $("bri").style.background = `linear-gradient(90deg,#111,${hsl(+$("hue").value, +$("sat").value)})`;
}

async function send(action, zoneOverride) {
  const pane = $("lightsCtl"); pane.classList.add("busy");
  try {
    const r = await api(`/cranes/${crane.id}/lights`, { method: "POST", body: { zone: zoneOverride ?? zone, action } });
    const i = me.cranes.findIndex((c) => c.id === crane.id);
    me.cranes[i] = crane = r.crane;
    renderLights(); renderList();
    toast(r.warnings?.length ? "Some lights didn't respond" : "Done");
  } catch (e) { toast(e.message); }
  finally { pane.classList.remove("busy"); }
}

function buildSwatches() {
  const box = $("swatches");
  PRESETS.forEach((p) => {
    const b = document.createElement("button");
    b.className = "sw";
    b.style.background = p.white ? "#fff6dc" : hsl(p.h, p.s);
    b.innerHTML = "<span></span>"; b.firstChild.textContent = p.name;
    b.onclick = () => {
      if (p.white) send({ type: "white", brightness: +$("bri").value });
      else { $("hue").value = p.h; $("sat").value = p.s; updateLabels(); send({ type: "colour", h: p.h, s: p.s, v: +$("bri").value }); }
    };
    box.appendChild(b);
  });
  ["colA", "colB"].forEach((id, k) => {
    const sel = $(id);
    PRESETS.filter((p) => !p.white).forEach((p, i) => { const o = new Option(p.name, i); sel.add(o); });
    sel.value = k === 0 ? 0 : 6; // defaults: Hawkview + Blue
    const dot = $(k === 0 ? "dotA" : "dotB");
    const paint = () => { const p = PRESETS[+sel.value]; dot.style.background = hsl(p.h, p.s); };
    sel.onchange = paint; paint();
  });
}

// ---------- signs ----------
function renderSigns() {
  const list = $("signList"); list.innerHTML = "";
  const has = crane.signs.length > 0;
  $("noSigns").classList.toggle("hide", has);
  $("signHelp").classList.toggle("hide", !has);
  crane.signs.forEach((s) => {
    const el = document.createElement("div");
    el.className = "card sign";
    el.innerHTML = `
      <div style="font-weight:600" class="nm"></div>
      <div class="sign-preview" style="aspect-ratio:${s.widthPx}/${s.heightPx}"><b>${s.widthPx} × ${s.heightPx} px</b></div>
      <div class="kv">
        <div>Sign size</div><div>${s.widthM} m wide × ${s.heightM} m high</div>
        <div>Artwork size</div><div><b>${s.widthPx} × ${s.heightPx} pixels</b></div>
      </div>
      <div class="row"></div>`;
    el.querySelector(".nm").textContent = s.name;
    const row = el.querySelector(".row");
    if (s.manageUrl) {
      const a = document.createElement("a");
      a.className = "btn"; a.href = s.manageUrl; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open sign manager";
      row.appendChild(a);
    }
    const mail = document.createElement("a");
    mail.className = "btn" + (s.manageUrl ? " ghost" : "");
    const who = me.role === "admin" || crane.name.toLowerCase().includes(me.name.toLowerCase()) ? "" : me.name + " – ";
    const subject = `${who}${crane.name} – New sign artwork`;
    const body = `Hi Hawkview,\n\nPlease put the attached artwork on our sign.\n\nCrane: ${crane.name}${crane.site ? " (" + crane.site + ")" : ""}\nSign: ${s.name}\nArtwork size: ${s.widthPx} x ${s.heightPx} px\nStart date: \n\n(Attach your PNG, JPG or MP4 file)\n`;
    mail.href = `mailto:${me.artworkEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    mail.textContent = "Send new artwork";
    row.appendChild(mail);
    list.appendChild(el);
  });
}

// ---------- events ----------
$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  $("loginErr").textContent = "";
  try {
    const r = await api("/login", { method: "POST", body: { username: $("lu").value, password: $("lp").value } });
    store.set(r.token); $("lp").value = ""; load();
  } catch (err) { $("loginErr").textContent = err.message; }
};
$("logoutBtn").onclick = () => { store.set(null); me = crane = null; showLogin(); };
$("backBtn").onclick = showList;
$("tabLights").onclick = () => setTab("lights");
$("tabSigns").onclick = () => setTab("signs");
$("onBtn").onclick = () => send({ type: "power", on: true });
$("offBtn").onclick = () => send({ type: "power", on: false });
["hue", "sat", "bri"].forEach((id) => $(id).addEventListener("input", updateLabels));
$("hue").addEventListener("change", () => send({ type: "colour", h: +$("hue").value, s: +$("sat").value, v: +$("bri").value }));
$("sat").addEventListener("change", () => send({ type: "colour", h: +$("hue").value, s: +$("sat").value, v: +$("bri").value }));
$("bri").addEventListener("change", () => send({ type: "brightness", value: +$("bri").value }));
$("twoBtn").onclick = () => {
  const A = PRESETS[+$("colA").value], B = PRESETS[+$("colB").value], v = +$("bri").value;
  send({ type: "alternate", a: { h: A.h, s: A.s, v }, b: { h: B.h, s: B.s, v } }, "all");
};

buildSwatches();
load();
setInterval(() => { if (me && document.visibilityState === "visible") load(); }, 60000);
