# Hawkview Client Portal – app.hawkviewdigital.com.au

Clients log in and see only their own crane(s). Each crane has two sections:

- **Lights** – on/off, colour presets (including Hawkview burgundy), custom colour, brightness, control of all lights or one zone at a time, and "alternate sections" (zone 1, 3, 5… one colour; zone 2, 4, 6… another).
- **Signs** – two types:
  - **Block letter sign** – RGBW letters controlled just like the jib lights (on/off, colours, brightness).
  - **Digital signs** – each sign's size and exact artwork size in pixels (1 m = 96 px), an **Open sign manager** button (VNNOX link) and a **Send new artwork** button that starts an email to info@hawkviewgroup.com.au.

**Timers** – jib lights, block letters and digital signs each have their own on/off timer (times + days, overnight works, e.g. on 6 pm off 5 am). A scheduled job (`netlify/functions/timers.mjs`) checks every 5 minutes, so things switch within 5 minutes of the set time. It only acts at the switch times, so clients can still turn things on/off by hand in between. Each crane has a time zone (set in admin) so QLD/WA cranes run on local time. The digital sign timer is saved now and starts working once VNNOX sign control is connected.

Admin page: **/admin.html** – add cranes (light controllers + signs), add client logins, turn a client's access on/off, and check whether a controller is online.

The app runs in **demo mode** until the Tuya keys are added, so you can try it straight away.

---

## 1. Put it on Netlify

The app has a small server part (Netlify Functions), so drag-and-drop deploy won't work. Use one of these:

**Option A – GitHub (best for future updates)**
1. Create a private GitHub repo called `hawkview-portal` and upload everything in this folder.
2. In Netlify: **Add new site → Import an existing project → GitHub →** pick the repo. Leave build settings as they are (they come from `netlify.toml`). Deploy.

**Option B – Netlify CLI from a computer**
1. Unzip, open a terminal in the folder and run `npm install`, then `npx netlify-cli deploy --prod`.

## 2. Settings (Netlify → Site configuration → Environment variables)

| Name | Value |
|---|---|
| `ADMIN_PASSWORD` | Your admin password for /admin.html |
| `SESSION_SECRET` | Any long random text (40+ characters). Changing it logs everyone out. |
| `TUYA_CLIENT_ID` | Access ID from your Tuya IoT project (add once the lights are paired) |
| `TUYA_CLIENT_SECRET` | Access Secret from the Tuya IoT project |
| `TUYA_REGION` | Data centre of the Tuya project: `us`, `eu`, `cn` or `in` (use the one Tuya shows for your Smart Life account) |
| `HV_ARTWORK_EMAIL` | Optional. Where "Send new artwork" emails go. Default info@hawkviewgroup.com.au |

Redeploy after changing these.

## 3. Domain

Netlify → **Domain management → Add domain** → `app.hawkviewdigital.com.au`. Netlify shows the DNS to add. Either add that one record in GoDaddy, or switch the domain's nameservers to Netlify (it's parked, so nothing can break). SSL is automatic.

## 4. Connect the lights (once the WT-DMX-M controllers are paired in Smart Life)

1. Sign up at iot.tuya.com → **Cloud → Development → Create Cloud Project** (Smart Home, pick the data centre for Australia/your account).
2. In the project: **Devices → Link App Account →** scan the QR code with Smart Life. Your controllers appear with their **Device ID**.
3. Copy the project's Access ID/Secret into Netlify (step 2) and redeploy. The demo banner disappears.
4. In /admin.html add the crane, paste each controller's Device ID, press **Check** to confirm it's online.

## 5. Add a client

/admin.html → **Add client** → name, username, password, tick their crane(s) → Save. Send them the link and login. Untick "Access turned on" to cut access straight away (for example when a hire ends).

On their phone: open the link → Share → **Add to Home Screen**. It then opens like an app with the Hawkview icon.

---

### Files
- `public/` – the pages (client portal `index.html`, admin `admin.html`), logo and icons
- `netlify/functions/api.mjs` – login, crane control and admin
- `netlify/functions/lib/tuya.mjs` – Tuya Cloud connection for the WT-DMX-M controllers
- Data (cranes, client logins) is stored in Netlify Blobs – nothing extra to set up. Passwords are stored hashed.
