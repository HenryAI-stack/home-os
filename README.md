# home-os 💡

**Free Google Home voice control for the LSC Smart Aurora Desk Lamp** (and any other Tuya / Smart Life / LSC Smart Connect light), running as one Cloudflare Worker deployed straight from this repo.

> “Hey Google, turn on the desk lamp” · “…set the desk lamp to purple” · “…dim the desk lamp to 30 %” · “…make the desk lamp warm white” · “Hey Google, activate Aurora”

```mermaid
flowchart LR
  A["Google Home / Nest<br/>(voice)"] -- "OAuth + SYNC/QUERY/EXECUTE" --> W["home-os<br/>Cloudflare Worker"]
  W -- "signed OpenAPI calls" --> T["Tuya Cloud<br/>(IoT Core)"]
  T -- "Wi-Fi" --> L["LSC Aurora lamp"]
  W --- K[("Workers KV<br/>saved scenes")]
  U["You (browser)"] -- "/admin" --> W
```

| Part | What it does | Cost |
|---|---|---|
| Cloudflare Worker (free plan) | OAuth account linking, Google smart-home fulfillment, admin panel | €0 (100k requests/day) |
| Workers KV (free plan) | Stores your Aurora/effect scenes | €0 |
| Google Home Developer Console | Your private “[test] home-os” integration | €0, no billing account |
| Tuya IoT Core (trial) | API access to your Tuya app devices | €0, **extend the free trial regularly** (first time after ~1 month) |
| GitHub | Source + CI | €0 |

---

## 0. First, a 5-minute check (might save you the whole setup)

Tuya devices belong to **one app account at a time**. If the lamp was last paired in the **LSC Smart Connect** app, the Google link you made in the **Tuya** app can’t see it — and Tuya’s developer cloud can’t link LSC app accounts either.

1. Open **LSC Smart Connect** → remove the lamp (if it’s there).
2. Open **Tuya Smart** → **+** → add the lamp (2.4 GHz Wi-Fi). Name it e.g. “Desk lamp”.
3. Say “Hey Google, sync my devices”, then check Google Home.

If the lamp now appears and works, Tuya’s own integration may be all you need. Use home-os if it still doesn’t show up, or if you want effects like Aurora by voice. (If both are linked you’ll see the lamp twice — unlink “Tuya Smart” in Google Home to avoid duplicates.)

## 1. Tuya cloud project (needs a computer for one QR scan)

1. Go to **[platform.tuya.com](https://platform.tuya.com)** and sign up (free). If asked for an account type, skip it.
2. **Cloud → Development → Create Cloud Project**
   - Industry: *Smart Home* · Development method: *Smart Home*
   - Data center: usually **Central Europe** for app accounts registered in Poland/Austria/Germany. It must match your app account’s region (Tuya app: *Me → Settings → Account and Security → Region*).
   - Keep the default API services (**IoT Core**, **Authorization Token Management**).
3. On the project **Overview** tab, note the **Access ID** and **Access Secret**.
4. **Devices → Link Tuya App Account → Add App Account** → a QR code appears. In the Tuya Smart app tap **Me → scan icon (top right)** and scan it. Choose *Automatic link* and *Read, write and manage*.
5. The lamp should now be listed under **Devices**.

## 2. Deploy the Worker from GitHub

1. Push this repo to GitHub (e.g. `HenryAI-stack/home-os`).
2. **[dash.cloudflare.com](https://dash.cloudflare.com)** (free account) → **Workers & Pages → Create → Import a repository** → connect GitHub → pick `home-os` → **Deploy**. Every push to `main` redeploys automatically.
   - The KV namespace for scenes is created automatically on the first deploy (Wrangler ≥ 4.45).
3. Worker → **Settings → Variables and Secrets → Add**, type **Secret**, for each:

| Secret | Value |
|---|---|
| `TUYA_CLIENT_ID` | Access ID from step 1 |
| `TUYA_CLIENT_SECRET` | Access Secret from step 1 |
| `OAUTH_CLIENT_SECRET` | A long random string you invent (e.g. 40 characters from a password manager) |
| `ADMIN_PASSWORD` | Your password for the admin panel and the Google linking page |

4. Your Worker URL is `https://home-os.<your-subdomain>.workers.dev`.

Non-secret settings live in [`wrangler.toml`](wrangler.toml) (`TUYA_ENDPOINT`, Kelvin range, optional `DEVICE_IDS`, `GOOGLE_PROJECT_ID`). Edit them on GitHub; the push redeploys.

## 3. Test in the admin panel

Open `https://home-os.<your-subdomain>.workers.dev/admin` (any username + your `ADMIN_PASSWORD`).

- **Setup** shows ✓/✗ for every secret, the Tuya connection, KV, and the exact URLs to paste into Google (with Copy buttons).
- **Devices** lets you switch the lamp, change brightness, colour and white temperature — if this works, Google will too.

## 4. Google Home Developer Console

1. **[console.home.google.com](https://console.home.google.com)** (same Google account as your Google Home) → **Create project** → **Add cloud-to-cloud integration**.
2. Setup & configuration:
   - Integration name: `home-os` · Device type: **Light**
   - App icon: upload [`assets/google-home-icon.png`](assets/google-home-icon.png) (144×144, round).
   - **Account linking** (values from the admin panel):
     - OAuth Client ID: `google-home`
     - Client secret: your `OAUTH_CLIENT_SECRET`
     - Authorization URL: `https://home-os.<sub>.workers.dev/oauth/authorize`
     - Token URL: `https://home-os.<sub>.workers.dev/oauth/token`
   - **Cloud fulfillment URL**: `https://home-os.<sub>.workers.dev/smarthome`
   - Skip local fulfillment, App Flip and scopes.
3. **Save**, then open **Test** for the integration. Don’t submit for certification — this is a private test integration for your own Google account.
4. Optional: put the project ID into `GOOGLE_PROJECT_ID` in `wrangler.toml` so only your project can link.

## 5. Link in the Google Home app

Google Home app → **Devices → + Add → Works with Google Home** → search **“[test] home-os”** → enter your admin password → **Link account**. The lamp appears with the name from the Tuya app. Assign it to a room.

## Three zones: Aurora, Ambient, White

The LSC Aurora lamp has three independently switchable parts. To control them, set the lamp to **DP Instruction** mode in the Tuya project (Devices → pencil icon on the product → *DP Instruction*), then tap **↻ Refresh** in the admin panel. home-os then creates four Google devices:

| Google device | Tuya data points | Voice examples |
|---|---|---|
| Tischlampe | `switch_led` (master power) | “Turn off Tischlampe” |
| Tischlampe Aurora | `up_light`, `up_bright` | “Turn on Tischlampe Aurora”, “Dim Tischlampe Aurora to 40 %” |
| Tischlampe Ambient | `mid_light`, `colour_data`, `mode_switch` | “Set Tischlampe Ambient to blue” |
| Tischlampe White | `down_light`, `bright_value`, `temp_value` | “Make Tischlampe White warm white” |

Rename them in the Google Home app if you like (e.g. “Aurora”, “Ambient light”, “Reading light”).

## 6. Aurora & other effects by voice

Google has no “effect” command for lights, so effects become **scenes**:

1. In the Tuya app, set the lamp to the effect you want (e.g. Aurora).
2. Admin panel → **Scenes for Google** → pick the lamp → **Capture current look**.
3. Name it (“Aurora”), press **Test on lamp** to confirm, then **Save scene**.
4. Say **“Hey Google, sync my devices”**. Now: **“Hey Google, activate Aurora.”**

Captured scenes are plain JSON (`[{"code": …, "value": …}]`) — you can edit them in the panel.

## Maintenance

- **Tuya trial renewal (important):** IoT Core runs on a free trial. When it expires the admin panel shows a hint and Google stops controlling the lamp. The first trial for new accounts lasts about **1 month**; extensions then usually last several months. Renew it for free: platform.tuya.com → **Cloud → Cloud Services** (left menu; data-center dropdown top right = Central Europe) → **IoT Core → View Details** (shows the expiry date) → **Extend Trial Period** (short form, usually approved within a day). Set a reminder ~2 weeks before each expiry date.
- **Revoke Google access:** change `OAUTH_CLIENT_SECRET` (update it in the Google console too) and relink.
- **Logs:** Cloudflare dashboard → Worker → **Logs** (enabled via `[observability]`).

## Troubleshooting

| Symptom | Fix |
|---|---|
| Admin: `Tuya error 1004 sign invalid` | Wrong `TUYA_CLIENT_ID` / `TUYA_CLIENT_SECRET`. |
| Admin: no devices / `1106 permission deny` | App account not linked in the Tuya project, or project data center ≠ app region. Check `TUYA_ENDPOINT`. |
| Admin: `28841002 … expired` | Extend the IoT Core trial (see Maintenance). |
| QR scan says “another data center” | Project → Overview → Edit → add Central Europe; switch the data-center dropdown (top right of Devices) and scan again. |
| Aurora data points missing in *Data points* | Tuya project → Devices → your lamp → change control instruction mode to **DP Instruction**, then **↻ Refresh** in the panel. |
| “Scene storage not bound” | Dashboard → Storage & Databases → KV → create `home-os-store`, then in `wrangler.toml` add `id = "<namespace id>"` under `[[kv_namespaces]]`. |
| Linking page says “Not configured” | `OAUTH_CLIENT_SECRET` is missing — add it in Cloudflare as type **Secret** (same value as the Client secret in the Google console). |
| Google: “Couldn’t reach home-os” | Open `/admin` — every ✓ must be green. Check Worker logs for `SYNC failed`. |
| New scene not in Google | Say “Hey Google, sync my devices”. |
| White tones look off | Adjust `COLOR_TEMP_MIN_K` / `COLOR_TEMP_MAX_K` in `wrangler.toml` to the lamp’s real range. |

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in real values
npm test                         # unit + end-to-end tests against a fake Tuya cloud
npm run dev                      # http://localhost:8787/admin
```

## How it works

| File | Purpose |
|---|---|
| `src/index.js` | Router |
| `src/oauth.js` | Single-user OAuth 2.0 server (stateless HMAC-signed tokens, Google redirect allow-list) |
| `src/google.js` | SYNC / QUERY / EXECUTE / DISCONNECT intents |
| `src/home.js` | Device service: profiles, scenes, command merging |
| `src/light.js` | Pure Tuya ⇄ Google mapping (switch, brightness, HSV colour, Kelvin) |
| `src/tuya.js` | Tuya OpenAPI client (HMAC-SHA256 signing, token cache, friendly errors) |
| `src/scenes.js` | Scene storage in KV + “capture current look” |
| `src/admin.js`, `src/admin-page.js` | Admin API and UI |
| `test/` | `node --test` suite with an in-memory Tuya cloud that verifies request signatures |

**Security notes:** all secrets live in Cloudflare, never in the repo. The admin panel uses HTTP Basic auth plus a custom header on API calls (blocks cross-site requests). Account linking only redirects to Google’s OAuth redirect hosts. Use a long `ADMIN_PASSWORD`: it guards both the panel and the linking page.
