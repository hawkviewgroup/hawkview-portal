// Hawkview client portal
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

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
const DAYS = [[1, "M"], [2, "T"], [3, "W"], [4, "T"], [5, "F"], [6, "S"], [0, "S"]];
const GROUP_LABEL = { lights: "jib lights", letters: "block letters", digital: "digital signs" };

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

// HSV (0-360, 0-1000, 0-1000) -> CSS colour for the screen
const hsl = (h, s, v = 1000) => {
  const S = s / 1000, V = Math.max(0.35, v / 1000);
  const L = V * (1 - S / 2);
  const SL = L === 0 || L === 1 ? 0 : (V - L) / Math.min(L, 1 - L);
  return `hsl(${h} ${Math.round(SL * 100)}% ${Math.round(L * 100)}%)`;
};
const stateColour = (st) => !st || !st.on ? "#333" : st.mode === "white" ? "#fff6dc" : hsl(st.h, st.s, st.v);
const fmtTime = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

// ---------- state ----------
let me = null, crane = null, tab = "lights";
const sel = { lights: "all", letters: "all" }; // selected zone per group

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
  if (keep) openCrane(keep.id, true);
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
    const dots = [...c.zones, ...c.letters].map((z) => `<span class="dot" style="background:${stateColour(z.state)}"></span>`).join("");
    const what = [c.zones.length ? "Jib lights" : "", c.letters.length ? "Block letters" : "", c.signs.length ? `${c.signs.length} digital sign${c.signs.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
    el.innerHTML = `<div><div class="nm" style="font-weight:600"></div><div class="site"></div><div style="display:flex;gap:5px;margin-top:8px">${dots}</div></div><div class="chev">›</div>`;
    el.querySelector(".nm").textContent = c.name;
    el.querySelector(".site").textContent = [c.site, what].filter(Boolean).join(" · ");
    el.onclick = () => openCrane(c.id);
    list.appendChild(el);
  });
}

function openCrane(id, keepScroll) {
  crane = me.cranes.find((c) => c.id === id);
  if (!crane) return showList();
  $("listView").classList.add("hide");
  $("craneView").classList.remove("hide");
  $("backBtn").style.visibility = me.cranes.length > 1 ? "visible" : "hidden";
  $("craneName").textContent = crane.name;
  $("craneSite").textContent = crane.site || "";
  // Jib lights
  $("noLights").classList.toggle("hide", crane.zones.length > 0);
  renderPanel("lights", $("lightsPanel"));
  renderTimer("lights", $("lightsTimer"), crane.zones.length > 0);
  // Signs
  const hasLetters = crane.letters.length > 0, hasDigital = crane.signs.length > 0;
  $("noSigns").classList.toggle("hide", hasLetters || hasDigital);
  $("lettersWrap").classList.toggle("hide", !hasLetters);
  $("digitalWrap").classList.toggle("hide", !hasDigital);
  renderPanel("letters", $("lettersPanel"));
  renderTimer("letters", $("lettersTimer"), hasLetters);
  renderSigns();
  renderTimer("digital", $("digitalTimer"), hasDigital);
  // If a crane has only signs, open on the Signs tab
  if (!keepScroll && !crane.zones.length && (hasLetters || hasDigital)) tab = "signs";
  setTab(tab);
}

function setTab(t) {
  tab = t;
  $("tabLights").classList.toggle("on", t === "lights");
  $("tabSigns").classList.toggle("on", t === "signs");
  $("lightsPane").classList.toggle("hide", t !== "lights");
  $("signsPane").classList.toggle("hide", t !== "signs");
}

// ---------- light controls (used for jib lights AND block letters) ----------
function renderPanel(group, box) {
  const list = group === "letters" ? crane.letters : crane.zones;
  box.innerHTML = "";
  if (!list.length) return;
  if (sel[group] !== "all" && !list[sel[group]]) sel[group] = "all";
  const ref = sel[group] === "all" ? list[0].state : list[sel[group]].state;
  const hue = ref?.mode !== "white" ? ref?.h ?? 0 : 0;
  const sat = ref?.mode !== "white" ? ref?.s ?? 1000 : 1000;
  const bri = ref?.mode === "white" ? ref?.brightness ?? 1000 : ref?.v ?? 1000;

  box.innerHTML = `
    ${list.length > 1 ? `<h2>Control</h2><div class="zones"></div>` : ""}
    <h2>Power</h2>
    <div class="power"><button class="btn p-on">On</button><button class="btn ghost p-off">Off</button></div>
    <h2>Colour</h2>
    <div class="swatches"></div>
    <div class="slider"><label><span>Custom colour</span><span class="v-hue"></span></label><input type="range" class="hue" min="0" max="360" value="${hue}"></div>
    <div class="slider"><label><span>Colour strength</span><span class="v-sat"></span></label><input type="range" class="sat" min="0" max="1000" value="${sat}"></div>
    <div class="slider"><label><span>Brightness</span><span class="v-bri"></span></label><input type="range" class="bri" min="10" max="1000" value="${bri}"></div>
    ${list.length > 1 ? `
    <h2>Alternating colours</h2>
    <div class="card">
      <div class="two">
        <div><div class="lbl"><span class="dot dA"></span>Colour A</div><select class="cA"></select></div>
        <div><div class="lbl"><span class="dot dB"></span>Colour B</div><select class="cB"></select></div>
      </div>
      <button class="btn twoBtn" style="width:100%">Apply alternating colours</button>
    </div>` : ""}`;

  const q = (c) => box.querySelector(c);
  // zone chips
  if (list.length > 1) {
    const zs = q(".zones");
    const chip = (label, key, colour, offline) => {
      const b = document.createElement("button");
      b.className = "chip" + (sel[group] === key ? " on" : "");
      b.innerHTML = `<span class="dot" style="background:${colour}"></span><span>${esc(label)}</span>${offline ? ' <span class="offline">offline</span>' : ""}`;
      b.onclick = () => { sel[group] = key; renderPanel(group, box); };
      zs.appendChild(b);
    };
    chip(group === "letters" ? "All letters" : "All lights", "all", "linear-gradient(90deg," + list.map((z) => stateColour(z.state)).join(",") + ")", false);
    list.forEach((z, i) => chip(z.name, i, stateColour(z.state), z.state.online === false));
  }
  const send = async (action, zoneOverride) => {
    box.classList.add("busy");
    try {
      const r = await api(`/cranes/${crane.id}/lights`, { method: "POST", body: { group, zone: zoneOverride ?? sel[group], action } });
      me.cranes[me.cranes.findIndex((c) => c.id === crane.id)] = crane = { ...r.crane, timers: crane.timers };
      renderPanel(group, box); renderList();
      toast(r.warnings?.length ? "Some controllers didn't respond" : "Done");
    } catch (e) { toast(e.message); }
    finally { box.classList.remove("busy"); }
  };
  const labels = () => {
    const h = +q(".hue").value, s = +q(".sat").value;
    q(".v-hue").innerHTML = `<span class="dot" style="display:inline-block;vertical-align:middle;background:${hsl(h, s)}"></span>`;
    q(".v-sat").textContent = Math.round(s / 10) + "%";
    q(".v-bri").textContent = Math.round(q(".bri").value / 10) + "%";
    q(".hue").style.background = "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)";
    q(".sat").style.background = `linear-gradient(90deg,#fff,${hsl(h, 1000)})`;
    q(".bri").style.background = `linear-gradient(90deg,#111,${hsl(h, s)})`;
  };
  labels();
  ["hue", "sat", "bri"].forEach((c) => q("." + c).addEventListener("input", labels));
  const colourNow = () => send({ type: "colour", h: +q(".hue").value, s: +q(".sat").value, v: +q(".bri").value });
  q(".hue").addEventListener("change", colourNow);
  q(".sat").addEventListener("change", colourNow);
  q(".bri").addEventListener("change", () => send({ type: "brightness", value: +q(".bri").value }));
  q(".p-on").onclick = () => send({ type: "power", on: true });
  q(".p-off").onclick = () => send({ type: "power", on: false });

  PRESETS.forEach((p) => {
    const b = document.createElement("button");
    b.className = "sw";
    b.style.background = p.white ? "#fff6dc" : hsl(p.h, p.s);
    b.innerHTML = `<span>${p.name}</span>`;
    b.onclick = () => {
      if (p.white) return send({ type: "white", brightness: +q(".bri").value });
      q(".hue").value = p.h; q(".sat").value = p.s; labels();
      send({ type: "colour", h: p.h, s: p.s, v: +q(".bri").value });
    };
    q(".swatches").appendChild(b);
  });

  if (list.length > 1) {
    [["cA", "dA", 0], ["cB", "dB", 6]].forEach(([s, d, def]) => {
      const el = q("." + s);
      PRESETS.filter((p) => !p.white).forEach((p, i) => el.add(new Option(p.name, i)));
      el.value = def;
      const paint = () => { const p = PRESETS[+el.value]; q("." + d).style.background = hsl(p.h, p.s); };
      el.onchange = paint; paint();
    });
    q(".twoBtn").onclick = () => {
      const A = PRESETS[+q(".cA").value], B = PRESETS[+q(".cB").value], v = +q(".bri").value;
      send({ type: "alternate", a: { h: A.h, s: A.s, v }, b: { h: B.h, s: B.s, v } }, "all");
    };
  }
}

// ---------- timers ----------
function timerSummary(t) {
  if (!t.enabled) return "Timer off – switch on and off manually.";
  const d = t.days.length === 7 ? "every day"
    : JSON.stringify(t.days) === "[1,2,3,4,5]" ? "Mon–Fri"
    : JSON.stringify(t.days) === "[0,6]" ? "weekends"
    : DAYS.filter(([n]) => t.days.includes(n)).map(([n]) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][n]).join(", ");
  return `Turns on at ${fmtTime(t.on)} and off at ${fmtTime(t.off)}, ${d}.`;
}

function renderTimer(group, box, show) {
  box.innerHTML = "";
  if (!show) return;
  const t = crane.timers[group];
  box.innerHTML = `
    <h2>${{ lights: "Jib light timer", letters: "Block letter timer", digital: "Digital sign timer" }[group]}</h2>
    <div class="card timer">
      <label class="toggle"><input type="checkbox" class="t-en" ${t.enabled ? "checked" : ""}><span class="track"></span><span>Automatic on / off</span></label>
      <div class="t-body ${t.enabled ? "" : "dim"}">
        <div class="times">
          <label>On at<input type="time" class="t-on" value="${t.on}"></label>
          <label>Off at<input type="time" class="t-off" value="${t.off}"></label>
        </div>
        <div class="days">${DAYS.map(([n, l]) => `<button class="day ${t.days.includes(n) ? "on" : ""}" data-d="${n}">${l}</button>`).join("")}</div>
      </div>
      <div class="t-sum small"></div>
      ${group === "digital" && me.digitalLive === false ? '<div class="small" style="color:#f1d27a">Screen timer starts working once Hawkview connects sign control.</div>' : ""}
      <button class="btn t-save" style="width:100%">Save timer</button>
    </div>`;
  const q = (c) => box.querySelector(c);
  const read = () => ({
    enabled: q(".t-en").checked, on: q(".t-on").value || "18:00", off: q(".t-off").value || "23:00",
    days: [...box.querySelectorAll(".day.on")].map((b) => +b.dataset.d),
  });
  const sum = () => { const r = read(); q(".t-sum").textContent = timerSummary({ ...r, days: r.days.sort() }); q(".t-body").classList.toggle("dim", !r.enabled); };
  sum();
  q(".t-en").onchange = sum;
  q(".t-on").onchange = sum; q(".t-off").onchange = sum;
  box.querySelectorAll(".day").forEach((b) => b.onclick = () => { b.classList.toggle("on"); sum(); });
  q(".t-save").onclick = async () => {
    const body = { group, ...read() };
    if (body.enabled && !body.days.length) return toast("Pick at least one day");
    if (body.enabled && body.on === body.off) return toast("On and off times can't be the same");
    box.classList.add("busy");
    try {
      const r = await api(`/cranes/${crane.id}/timers`, { method: "POST", body });
      crane.timers[group] = r.timer;
      toast(r.timer.enabled ? `Timer saved for ${GROUP_LABEL[group]}` : "Timer turned off");
    } catch (e) { toast(e.message); }
    finally { box.classList.remove("busy"); }
  };
}

// ---------- digital signs ----------
function renderSigns() {
  const list = $("signList"); list.innerHTML = "";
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

load();
setInterval(() => {
  // refresh light status every minute, but not while someone is editing a timer
  if (me && document.visibilityState === "visible" && !document.activeElement?.closest?.(".timer")) load();
}, 60000);
