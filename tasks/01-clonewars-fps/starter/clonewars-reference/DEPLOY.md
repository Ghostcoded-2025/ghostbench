# Clone Wars — Deploy Guide

Deploy the game in two parts:

| Part | What it does | Host |
|------|----------------|------|
| **Client** | Static game UI (Vite build) | **Netlify** |
| **Server** | Multiplayer WebSocket game server | **Fly.io** |
| **Leaderboard** | Score storage (already set up) | **Your existing Supabase** |

Deploy **Fly.io first**, then **Netlify** — the client needs the Fly server URL at build time.

---

## Architecture

```
Player browser
  ├─ HTTPS ──► Netlify (game UI)
  └─ WSS  ──► Fly.io (multiplayer server)
                    │
                    └── (optional) Supabase REST for leaderboard on game over
```

Multiplayer requires both Netlify **and** Fly.io. Single-player works with just Netlify (no server needed).

---

## Step 0 — Reuse your existing Supabase

You already have `game_players` and `game_scores` tables from the Ghostcoded arcade. Copy the same values you use in `frontend/.env`:

| Variable | Where to find it |
|----------|------------------|
| `VITE_SUPABASE_URL` | [Supabase Dashboard](https://supabase.com/dashboard) → your project → **Settings → API → Project URL** |
| `VITE_SUPABASE_ANON_KEY` | Same page → **Project API keys → anon public** |

These go on **Netlify only** (the client submits scores). The Fly server does not need Supabase.

---

## Step 1 — Fly.io (game server)

Fly.io runs a small always-on VM that handles WebSocket multiplayer. Expect ~**$5–7/month** for a tiny machine kept running 24/7 (they have a free trial; you add a credit card to keep it running after trial).

### 1a. Create a Fly account

1. Go to **[fly.io](https://fly.io)** and click **Sign Up** (GitHub login works).
2. After signup, Fly will prompt you to add a **payment method** — required for always-on apps beyond the trial.
3. You do **not** need the Fly web dashboard for much; most work is done via the CLI.

### 1b. Install the Fly CLI

**macOS (Homebrew):**
```bash
brew install flyctl
```

**Other:** see [fly.io/docs/flyctl/install](https://fly.io/docs/flyctl/install/)

Verify:
```bash
fly version
```

### 1c. Log in

```bash
fly auth login
```

This opens a browser to authorize the CLI.

### 1d. Deploy the server

From the **repo root**, `cd` into the game folder:

```bash
cd clonewars-game
```

**First time only** — register the app with Fly (uses the existing [`fly.toml`](./fly.toml)):

```bash
fly launch --no-deploy
```

Fly will ask a few questions:

| Prompt | Recommended answer |
|--------|---------------------|
| onewars-game` (or pick something unique — becomes `your-name.fly.dev`) |
| Region | `iad` (Virginia). Leave this unless you plan a region move — see below |
| Postgres / Redis | **No** |
| Deploy now? | **No** (set CORS first) |

Set CORS so only your Netlify site can connect (replace with your real Netlify URL after Step 2, or set a placeholder and update later):

```bash
fly secrets set CORS_ORIGIN=https://your-site-name.netlify.app
```

Deploy:

```bash
fly deploy
```

Fly builds the Docker image from [`server/Dockerfile`](./server/Dockerfile) and starts the app.

### 1e. Confirm it's running

```bash
fly status
curl YOUR_FLY_SERVER_URL/health
```

You should see `{"ok":true}`. Your server URL is:

```
https://<your-app-name>.fly.dev
```

Save this — Netlify needs it as `VITE_SERVER_URL`.

### 1f. Useful Fly commands later

```bash
fly logs              # live server logs
fly secrets list      # see env secrets
fly secrets set CORS_ORIGIN=https://new-url.netlify.app   # after Netlify deploy
fly deploy            # redeploy after code changes
fly scale count 0     # stop machine (save $; multiplayer offline)
fly scale count 1     # start again
```

### How Fly works (short version)

- Fly runs your server in a **container** on a virtual machine in the region you picked.
- [`fly.toml`](./fly.toml) tells Fly: port `3001`, health check at `/health`, keep 1 machine running.
- `fly deploy` rebuilds the Docker image and replaces the running instance — no manual server SSH.
- WebSockets work out of the box on `*.fly.dev` over HTTPS (`wss://`).

### Region

`primary_region` in [`fly.toml`](./fly.toml) is **`iad`** (Ashburn). That is a reasonable default for the east coast. Players in Texas or Chicago would see lower ping on **`dfw`**, but changing `primary_region` does not move an existing machine by itself — Fly keeps it in the region where it was created until you scale or clone it. Do not flip the region in a drive-by deploy.

### Net play (what the client shows)

- Ping is a once-a-second `netPing` ack. The HUD colors it ≤80 ms / ≤160 ms / worse.
- Render delay defaults to 2 server ticks (100 ms), clamped to 250 ms. Constants live in `client/src/game/StateInterpolator.ts`.
- Optional build flag `VITE_SOCKET_TRANSPORTS`: `auto` (websocket, then polling), `websocket`, or `polling`.
- Host **Apply to room** pushes balance to the running match between ticks. Saving a preset in admin does not change a match already in progress until the host applies it or starts a new one.

---

## Step 2 — Netlify (game client)

Netlify hosts the static Vite build. Free tier is fine for the game UI.

### 2a. Create a Netlify account

1. Go to **[netlify.com](https://www.netlify.com)** and sign up (GitHub login is easiest if the repo is on GitHub).
2. You do **not** need Netlify CLI for this — the web UI is enough.

### 2b. Connect the repo

1. Netlify dashboard → **Add new site → Import an existing project**
2. Connect **GitHub** and select the **Ghostcoded** repo
3. Configure build settings:

| Setting | Value |
|---------|-------|
| **Base directory** | `clonewars-game` |
| **Build command** | `npm install && npm run build -w shared && npm run build -w client` |
| **Publish directory** | `client/dist` |

(If you use the included [`netlify.toml`](./netlify.toml), Netlify fills these in automatically when base directory is `clonewars-game`.)

### 2c. Environment variables

Netlify → your site → **Site configuration → Environment variables → Add**:

| Key | Value | Notes |
|-----|-------|-------|
| `VITE_SERVER_URL` | `YOUR_FLY_SERVER_URL` | Your Fly app URL from Step 1e — **no trailing slash** |
| `VITE_SUPABASE_URL` | Same as `frontend/.env` | Existing Supabase project |
| `VITE_SUPABASE_ANON_KEY` | Same as `frontend/.env` | Existing anon key |

Important: Vite bakes `VITE_*` vars in at **build time**. After changing them, trigger **Deploys → Trigger deploy → Clear cache and deploy site**.

### 2d. Deploy

Click **Deploy site**. When the build finishes, Netlify gives you a URL like:

```
https://random-name-123.netlify.app
```

Optional: **Domain management** → add a custom domain (e.g. `YOUR_CLONEWARS_APP_HOST`).

### 2e. Update Fly CORS (if you used a placeholder)

Once you know the final Netlify URL:

```bash
cd clonewars-game
fly secrets set CORS_ORIGIN=https://your-actual-site.netlify.app
```

No redeploy needed — secrets reload automatically.

---

## Step 3 — Smoke test

1. Open your Netlify URL
2. **Single player** — pick difficulty, play a round, die, confirm score submits (check Supabase `game_scores` if curious)
3. **Multiplayer** — open the Netlify URL in two browser windows (or two devices):
   - Window A: **Create Multiplayer Room**
   - Window B: **Join Room** with the 4-letter code
   - Both click **Ready** → host clicks **Start Game**
4. If multiplayer fails, check:
   - Browser console for WebSocket errors
   - `fly logs` for server errors
   - `CORS_ORIGIN` matches your Netlify URL exactly (https, no trailing slash)

---

## Local development

```bash
cd clonewars-game
npm install
npm run build -w shared

# Terminal 1
npm run dev:server    # http://localhost:3001

# Terminal 2
npm run dev:client    # http://localhost:5173
```

Optional `clonewars-game/client/.env.local`:

```
VITE_SERVER_URL=http://localhost:3001
VITE_SUPABASE_URL=<same as frontend>
VITE_SUPABASE_ANON_KEY=<same as frontend>
```

---

## Costs (approximate)

| Service | Cost |
|---------|------|
| Netlify (client) | Free tier |
| Fly.io (server) | ~$5–7/mo always-on; scale to 0 when not needed |
| Supabase (leaderboard) | Free tier (already in use) |

---

## Game modes

- **Co-op** — 2–4 players, shared waves, no friendly fire, team score
- **Free-for-All** — droids + PvP, 5-minute timer or last player standing
