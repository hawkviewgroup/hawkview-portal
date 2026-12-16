const $ = (id) => document.getElementById(id);
let token = null;
try { token = sessionStorage.getItem("hv_admin"); } catch {}
let data = { cranes: [], clients: [] };

async function api(path, opts = {}) {
  const res = await fetch("/api" + path, {
    method: opts.method || "GET",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (token || "") },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.includes("login")) { logout(); throw new Error("Please log in again"); }
  if (!res.ok) throw new Error(j.error || "Something went wrong");
  return j;
}
let tt;
const toast = (m) => { const t = $("toast"); t.textContent = m; t.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => t.classList.remove("show"), 2400); };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function logout() {
  token = null; try { sessionStorage.removeItem("hv_admin"); } catch {}
  $("appView").classList.add("hide"); $("loginView").classList.remove("hide");
}

async function load() {
  if (!token) return logout();
  try { data = await api("/admin/data"); } catch { return; }
  $("loginView").classList.add("hide"); $("appView").classList.remove("hide");
  $("demoBanner").classList.toggle("hide", !data.demo);
  if (data.demo && data.env) {
    const e = data.env, yn = (b) => (b ? "found" : "MISSING");
    $("demoBanner").textContent = `Demo mode – the app can't see the Tuya keys. TUYA_CLIENT_ID: ${yn(e.TUYA_CLIENT_ID)} · TUYA_CLIENT_SECRET: ${yn(e.TUYA_CLIENT_SECRET)} · TUYA_REGION: ${e.TUYA_REGION}` +
      (e.TUYA_ACCESS_ID_wrong_name || e.TUYA_ACCESS_SECRET_wrong_name ? " · Found TUYA_ACCESS_… names – rename them to TUYA_CLIENT_ID / TUYA_CLIENT_SECRET." : "");
  }
  renderCranes(); renderClients();
}

// ---------- cranes ----------
function zoneRow(z = {}, placeholder = "Name e.g. Odd sections") {
  const d = document.createElement("div"); d.className = "zonebox";
  const pixel = z.mode === "pixel";
  d.innerHTML = `<div class="rowline">
      <input type="text" class="z-name" placeholder="${placeholder}" value="${esc(z.name)}">
      <input type="text" class="z-id" placeholder="Tuya Device ID" value="${esc(z.deviceId)}">
      <button class="btn ghost small chk">Check</button><button class="x">✕</button></div>
    <div class="rowline zmode">
      <select class="z-mode">
        <option value="standard"${pixel ? "" : " selected"}>Standard RGBW lights</option>
        <option value="pixel"${pixel ? " selected" : ""}>Pixel mode (floods with dimmer channel)</option>
      </select>
      <input type="text" class="z-dim" placeholder="Dimmer blocks" title="Paint blocks that hold the dimmer on, e.g. 1" value="${esc(z.dimmerBlocks ?? "1")}">
      <input type="text" class="z-col" placeholder="Colour blocks (all)" title="all = fill the whole strip with the colour (recommended), or block numbers e.g. 2" value="${esc(z.colourBlocks ?? "all")}">
      <select class="z-hue" title="Colour that keeps the dimmer on">
        <option value="120"${(z.dimmerHue ?? 120) == 120 ? " selected" : ""}>Dimmer: green</option>
        <option value="0"${z.dimmerHue == 0 ? " selected" : ""}>Dimmer: red</option>
        <option value="240"${z.dimmerHue == 240 ? " selected" : ""}>Dimmer: blue</option>
      </select></div>`;
  const opts = d.querySelectorAll(".z-dim,.z-col,.z-hue");
  const sync = () => opts.forEach((o) => o.classList.toggle("hide", d.querySelector(".z-mode").value !== "pixel"));
  d.querySelector(".z-mode").onchange = sync; sync();
  d.querySelector(".x").onclick = () => d.remove();
  d.querySelector(".chk").onclick = () => checkDevice(d.querySelector(".z-id").value.trim());
  return d;
}
function signRow(s = {}) {
  const d = document.createElement("div"); d.className = "rowline sign";
  d.innerHTML = `<input type="text" class="s-name" placeholder="Name e.g. Counter jib – street side" value="${esc(s.name)}">
    <input type="number" class="s-w" placeholder="W m" min="1" max="20" value="${esc(s.widthM ?? 5)}">
    <input type="number" class="s-h" placeholder="H m" min="1" max="10" value="${esc(s.heightM ?? 1)}">
    <input type="url" class="s-url" placeholder="Sign manager link (https://…)" value="${esc(s.manageUrl)}">
    <button class="x">✕</button>`;
  d.querySelector(".x").onclick = () => d.remove();
  return d;
}

const readZone = (r) => ({
  name: r.querySelector(".z-name").value, deviceId: r.querySelector(".z-id").value.trim(),
  mode: r.querySelector(".z-mode").value, dimmerBlocks: r.querySelector(".z-dim").value.trim(),
  colourBlocks: r.querySelector(".z-col").value.trim(), dimmerHue: +r.querySelector(".z-hue").value,
});

function renderCranes() {
  const list = $("craneList"); list.innerHTML = "";
  if (!data.cranes.length) list.innerHTML = '<div class="small">No cranes yet.</div>';
  data.cranes.forEach((c) => list.appendChild(craneCard(c)));
}

function craneCard(c, open = false) {
  const el = $("craneTpl").content.firstElementChild.cloneNode(true);
  el.querySelector(".nm").textContent = c.name || "New crane";
  el.querySelector(".site").textContent = [c.site, `${(c.zones || []).length} jib light`, `${(c.letters || []).length} block letter`, `${(c.signs || []).length} digital sign`].filter(Boolean).join(" · ");
  const ed = el.querySelector(".edit");
  el.querySelector(".tg").onclick = () => ed.classList.toggle("hide");
  if (open) ed.classList.remove("hide");
  el.querySelector(".f-name").value = c.name || "";
  el.querySelector(".f-site").value = c.site || "";
  el.querySelector(".f-tz").value = c.tz || "Australia/Sydney";
  const zbox = el.querySelector(".zones-ed"), sbox = el.querySelector(".signs-ed"), lbox = el.querySelector(".letters-ed");
  (c.zones || []).forEach((z) => zbox.appendChild(zoneRow(z)));
  (c.letters || []).forEach((z) => lbox.appendChild(zoneRow(z, "Name e.g. Block letters")));
  el.querySelector(".add-letter").onclick = () => lbox.appendChild(zoneRow({}, "Name e.g. Block letters"));
  (c.signs || []).forEach((s) => sbox.appendChild(signRow(s)));
  el.querySelector(".add-zone").onclick = () => zbox.appendChild(zoneRow());
  el.querySelector(".add-sign").onclick = () => sbox.appendChild(signRow());
  el.querySelector(".save").onclick = async () => {
    const body = {
      id: c.id,
      name: el.querySelector(".f-name").value,
      site: el.querySelector(".f-site").value,
      tz: el.querySelector(".f-tz").value,
      zones: [...zbox.children].map(readZone),
      letters: [...lbox.children].map(readZone),
      signs: [...sbox.children].map((r) => ({ name: r.querySelector(".s-name").value, widthM: +r.querySelector(".s-w").value, heightM: +r.querySelector(".s-h").value, manageUrl: r.querySelector(".s-url").value.trim() })),
    };
    try { await api("/admin/cranes", { method: "POST", body }); toast("Crane saved"); load(); } catch (e) { toast(e.message); }
  };
  el.querySelector(".del").onclick = async () => {
    if (!c.id) return el.remove();
    if (!confirm(`Delete ${c.name}? Clients will lose access to it.`)) return;
    try { await api("/admin/cranes/" + c.id, { method: "DELETE" }); toast("Deleted"); load(); } catch (e) { toast(e.message); }
  };
  return el;
}

// ---------- clients ----------
function renderClients() {
  const list = $("clientList"); list.innerHTML = "";
  if (!data.clients.length) list.innerHTML = '<div class="small">No client logins yet.</div>';
  data.clients.forEach((c) => list.appendChild(clientCard(c)));
}

function clientCard(c, open = false) {
  const el = $("clientTpl").content.firstElementChild.cloneNode(true);
  const names = (c.craneIds || []).map((id) => data.cranes.find((k) => k.id === id)?.name).filter(Boolean);
  el.querySelector(".nm").textContent = (c.name || "New client") + (c.id && !c.active ? " (access off)" : "");
  el.querySelector(".site").textContent = c.username ? `Username: ${c.username} · ${names.join(", ") || "no cranes"}` : "";
  const ed = el.querySelector(".edit");
  el.querySelector(".tg").onclick = () => ed.classList.toggle("hide");
  if (open) ed.classList.remove("hide");
  el.querySelector(".f-name").value = c.name || "";
  el.querySelector(".f-user").value = c.username || "";
  el.querySelector(".f-active").checked = c.active !== false;
  if (!c.id) el.querySelector(".f-pass").placeholder = "Password (min 6 characters)";
  const box = el.querySelector(".f-cranes");
  if (!data.cranes.length) box.innerHTML = '<div class="small">Add a crane first.</div>';
  data.cranes.forEach((k) => {
    const l = document.createElement("label"); l.className = "chk";
    l.innerHTML = `<input type="checkbox" value="${esc(k.id)}" ${(c.craneIds || []).includes(k.id) ? "checked" : ""}> <span></span>`;
    l.querySelector("span").textContent = k.name;
    box.appendChild(l);
  });
  el.querySelector(".save").onclick = async () => {
    const body = {
      id: c.id,
      name: el.querySelector(".f-name").value,
      username: el.querySelector(".f-user").value,
      password: el.querySelector(".f-pass").value || undefined,
      active: el.querySelector(".f-active").checked,
      craneIds: [...box.querySelectorAll("input:checked")].map((i) => i.value),
    };
    try { await api("/admin/clients", { method: "POST", body }); toast("Client saved"); load(); } catch (e) { toast(e.message); }
  };
  el.querySelector(".del").onclick = async () => {
    if (!c.id) return el.remove();
    if (!confirm(`Delete login for ${c.name}?`)) return;
    try { await api("/admin/clients/" + c.id, { method: "DELETE" }); toast("Deleted"); load(); } catch (e) { toast(e.message); }
  };
  return el;
}

async function checkDevice(id) {
  if (!id) return toast("Enter a Device ID");
  $("devId").value = id;
  const out = $("devOut"); out.classList.remove("hide"); out.textContent = "Checking…";
  out.scrollIntoView({ behavior: "smooth", block: "center" });
  try { out.textContent = JSON.stringify(await api("/admin/device/" + encodeURIComponent(id)), null, 2); }
  catch (e) { out.textContent = "Error: " + e.message; }
}

// ---------- events ----------
$("loginForm").onsubmit = async (e) => {
  e.preventDefault(); $("loginErr").textContent = "";
  try {
    const r = await api("/admin/login", { method: "POST", body: { password: $("ap").value } });
    token = r.token; try { sessionStorage.setItem("hv_admin", token); } catch {}
    $("ap").value = ""; load();
  } catch (err) { $("loginErr").textContent = err.message; }
};
$("logoutBtn").onclick = logout;
$("addCrane").onclick = () => $("craneList").appendChild(craneCard({ zones: [{}], letters: [], signs: [] }, true));
$("addClient").onclick = () => $("clientList").appendChild(clientCard({ active: true }, true));
$("devCheck").onclick = () => checkDevice($("devId").value.trim());
$("openPortal").onclick = () => { try { localStorage.setItem("hv_token", token); } catch {} window.open("/", "_blank"); };
load();
