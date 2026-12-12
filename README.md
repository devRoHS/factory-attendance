# Factory Attendance

Small-factory attendance app (~20 people, 4 crews, 12-hour day/night shifts).

**Stack:** React + Vite + TypeScript · Supabase Auth + Postgres · timezone `America/Chicago`  
**Hosting (later):** Cloudflare Pages

**Phase 3 (this branch):** entrance-phone fullscreen rotating QR kiosk (`/admin/qr`), auto-remint via `mint_qr_token`, scan-friendly deep link QR, keep-awake tips.  
**Still later:** schedule editor, admin export, Cloudflare deploy, location soft.

---

## Quick start (local)

```bash
npm install
cp .env.example .env.local
# fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see steps below)
npm run dev
```

Open the printed local URL (usually `http://localhost:5173`).

Build check:

```bash
npm run build
```

---

## Supabase setup (HakSeung) — dashboard steps

Do these in the [Supabase Dashboard](https://supabase.com/dashboard). **Do not paste secret keys into chat.** Keep the `service_role` key off the frontend and out of git.

### 1. Create project

1. Open Supabase → **New project**.
2. Name it (e.g. `factory-attendance`), pick a strong DB password, choose a region close to the plant.
3. Wait until the project is ready.

### 2. Disable self-signup (admin creates accounts only)

1. **Authentication** → **Providers** → **Email**.
2. Ensure Email is enabled.
3. Turn **OFF** “Confirm email” only if you intentionally want simpler staging logins; for production leave confirm on if you use real emails.
4. **Authentication** → **Providers** → disable any social providers you are not using.
5. **Authentication** → **Settings** (or **Sign In / Sign Up**): disable **public sign-ups** / “Allow new users to sign up” so only the dashboard (or service role) can create users.

### 3. Run SQL migrations

1. Open **SQL Editor**.
2. Paste and run, in order:
   - `supabase/migrations/20251212000001_initial_schema.sql`
   - `supabase/migrations/20251212000002_rls.sql`
   - `supabase/migrations/20251212000003_clock_qr_rpcs.sql` ← Phase 2 (mint + clock RPCs)
3. Then run `supabase/seed.sql` (creates Main Factory site + Crew A–D; no real PII).

Phase 3 adds **no new migration** — it reuses `mint_qr_token` / `clock_with_qr`.

If Phase 1–2 were already applied, you do not need to re-run SQL for Phase 3.

### 4. Copy API keys into local env (never into chat)

1. **Project Settings** → **API**.
2. Copy **Project URL** → set as `VITE_SUPABASE_URL` in `.env.local`.
3. Copy the **anon** **public** key → set as `VITE_SUPABASE_ANON_KEY` in `.env.local`.
4. Leave **service_role** in the dashboard / password manager only. Never put it in Vite env or commit it.

`.env.local` example shape (values from *your* project):

```env
VITE_SUPABASE_URL=https://xxxxxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
```

Restart `npm run dev` after changing env.

### 5. Create your admin user

1. **Authentication** → **Users** → **Add user** (email + password). Optionally set user metadata `full_name` and `role` (`admin`) so the profile trigger picks them up.
2. If the profile was created as `employee`, promote in SQL Editor:

```sql
update public.profiles
set role = 'admin',
    full_name = 'Admin User',
    is_active = true
where id = '<paste-auth-user-uuid-from-dashboard>';
```

3. Sign in at `/login`. You should land on `/admin`.

### 6. Optional placeholder employees (no real PII)

1. Add Auth users like `employee-a1@example.com` with metadata `{ "full_name": "Employee A1" }`.
2. Attach them to crews with SQL (see comments in `supabase/seed.sql`).

---

## Phase 3 — entrance QR kiosk

### Setup on the old phone

1. Deploy or open the app URL on the **spare entrance phone** (Chrome/Samsung Internet preferred).
2. Sign in as **admin** (leave this session signed in on that phone only).
3. Open **QR kiosk** (`/admin/qr`).
4. Choose site + TTL (default 180s) → **Start kiosk display**.
5. Tap **Fullscreen** if the browser did not enter fullscreen automatically.
6. Employees scan the large QR with their phone camera (opens `/app?token=…`) or paste the raw token on `/app`.

The kiosk remints via `mint_qr_token` shortly before TTL expiry so scanners rarely hit a dead code.

### Keep the screen awake (old phones)

Browsers differ; try in order:

1. **Screen Wake Lock** — modern Chrome may show “Screen wake lock on” in the kiosk footer. If it says unavailable, use the OS tips below.
2. **Display timeout** — Settings → Display → set sleep / screen timeout to **Never** (or the maximum) while the phone is plugged in at the door.
3. **Keep awake while charging** — many Android “Developer options” include *Stay awake* (screen never sleeps while charging). Enable it for the kiosk phone only.
4. **Battery / power saving** — turn off adaptive battery / sleep optimization for the browser app so it is not killed in the background.
5. **Brightness** — raise brightness so the QR scans reliably under factory lighting; plug into power.
6. **Autolock** — disable lock screen PIN delay or set a long lock time if the phone must stay unlocked for the display (physical security of the entrance phone is on you).
7. If the tab sleeps after a while, reopen `/admin/qr` and **Start kiosk display** again (admin session should still be valid).

### Testing Phase 3

1. Ensure Phase 2 migration is applied and **Main Factory** is seeded.
2. Admin on desktop or phone → `/admin/qr` → **Start kiosk display**.
3. Confirm a large QR appears and the countdown ticks down / rotates.
4. On an employee account (second browser/profile), either:
   - Scan the QR (or open the deep-link URL shown under mint preview), or
   - Paste the raw token on `/app` → **Clock in** / **Clock out**.
5. Confirm CT success time and recent events.
6. Wait for auto-rotate (or tap **Rotate now**); an old token should fail.

---

## Testing Phase 2 (QR clock — still valid)

1. Apply migration `20251212000003_clock_qr_rpcs.sql` if you have not already.
2. Ensure seed ran so **Main Factory** exists.
3. Sign in as **admin** → **QR kiosk** (`/admin/qr`).
4. Use **Mint / rotate (testing)** without fullscreen, or start the kiosk.
5. **Copy** the raw token (hash only is stored in DB).
6. Sign out; sign in as an **employee**.
7. On `/app`, paste the token → **Clock in** (or **Clock out**).
8. Confirm the success time in **America/Chicago** and that **My recent events** lists the row.
9. Re-mint to rotate; an old token should fail with “Invalid or expired token.”
10. Repeating the same in/out within ~2 minutes is rejected (dedup).

Optional deep link for employees: `/app?token=<raw>` pre-fills the field and strips the query from the URL. If the employee is logged out, login returns to that deep link via `?next=`.

**Security notes**

- RPCs: `mint_qr_token` (admin) and `clock_with_qr` (active authenticated user).
- Validation is **sha256 hash compare** inside `SECURITY DEFINER` functions — employees never `SELECT` `qr_tokens`.
- Raw token appears only in the mint response (and on the admin/kiosk screen until rotation).
- QR image encodes the **deep link** (origin + token), not a permanent site secret.
- No location / geolocation in MVP.

---

## App routes

| Path | Who | Notes |
|------|-----|--------|
| `/login` | anyone | Email/password; no signup UI; supports `?next=` return |
| `/app` | employee | Clock in/out + recent own events; `?token=` pre-fill |
| `/admin` | admin | Admin home |
| `/admin/qr` | admin | Fullscreen rotating QR kiosk + manual mint |

---

## Database overview

| Table | Purpose |
|-------|---------|
| `profiles` | 1:1 with `auth.users`; `role` = `employee` \| `admin` |
| `crews` | Four crews (A–D) |
| `crew_memberships` | Employee ↔ crew with validity dates |
| `sites` | Factory/office sites (`radius_m` reserved for later soft geo) |
| `qr_tokens` | Hashed short-TTL tokens (admin-only RLS) |
| `shift_assignments` | Crew × CT `work_date` × `day` \| `night` \| `off` |
| `attendance_events` | Clock in/out events |

**Phase 2 RPCs** (reused by Phase 3 kiosk)

| Function | Who | Behavior |
|----------|-----|----------|
| `mint_qr_token(site_id, ttl_seconds)` | admin | Expire prior valid tokens for site; insert new hash; return raw once |
| `clock_with_qr(raw_token, event_type)` | active user | Hash-compare valid token; insert `attendance_events` (`method=qr`) |

Shifts (wall clock, America/Chicago): **Day** 06:00–18:00 · **Night** 18:00–06:00 (+1 day).

RLS: employees see own attendance and read own crew schedule; admins manage all; employees never read `qr_tokens`.

---

## Repo layout

```
src/                 React app
src/lib/clock.ts     mint + clock RPC helpers
src/lib/qr.ts        QR payload + data-URL render
src/pages/QrKioskPage.tsx  entrance fullscreen rotator
supabase/migrations  Schema + RLS + clock RPCs
supabase/seed.sql    Site + 4 crews
.env.example         Env var names only
```

---

## Phase map

1. **Foundation** — Auth, schema, RLS, login shells ✅  
2. **Clock** — QR token validate + employee scan (no geo) ✅  
3. **QR kiosk display (this PR)** — entrance phone fullscreen rotator  
4. Schedule editor — 4-crew day/night/off  
5. Admin live/history/export  
6. Polish / security pass  
