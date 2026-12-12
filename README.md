# Factory Attendance

Small-factory attendance app (~20 people, 4 crews, 12-hour day/night shifts).

**Stack:** React + Vite + TypeScript · Supabase Auth + Postgres · timezone `America/Chicago`  
**Hosting (later):** Cloudflare Pages

**Phase 5 (this branch):** admin live status, history filters, Excel-friendly CSV export.  
**Still later:** polish / security pass, Cloudflare deploy, location soft.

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
   - `supabase/migrations/20251212000001_initial_schema.sql` — includes `shift_assignments` (crew × CT `work_date` × day|night|off)
   - `supabase/migrations/20251212000002_rls.sql` — admin write / employees read own crew’s assignments
   - `supabase/migrations/20251212000003_clock_qr_rpcs.sql` ← Phase 2 (mint + clock RPCs)
3. Then run `supabase/seed.sql` (creates Main Factory site + Crew A–D; no real PII).

**Phase 4–5 add no new migration** — schedule + attendance tables/RLS shipped in Phase 1; live/history/export use admin `SELECT` on those tables via the anon key (no service role in the frontend). If Phase 1–3 were already applied, you do not need new SQL for Phase 5.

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

Example membership (replace the profile UUID):

```sql
insert into public.crew_memberships (crew_id, employee_id, valid_from)
values (
  '10000000-0000-4000-8000-000000000001', -- Crew A from seed
  '<employee-profile-uuid>',
  (timezone('America/Chicago', now()))::date
);
```

---

## Phase 5 — live status, history, CSV export

Requires Phase 1 schema/RLS, seeded crews, employee `crew_memberships`, and some `attendance_events` (clock via Phase 2/3).

### Live status

1. Sign in as **admin** → **Live status** (`/admin/live`).
2. Confirm today’s CT date and each active crew with today’s slot (Day / Night / Off / Not set).
3. Members show **Clocked in** / **Not in** / **Clocked out** (or **Off** when the crew is Off) from events inside the slot window.
4. Click **Refresh** after an employee clocks in/out on `/app`.

### History

1. Open **History** (`/admin/history`).
2. Set **From / To** (CT calendar dates); optional employee, crew, site filters → **Search**.
3. Confirm in/out rows list times in America/Chicago.

### Excel / CSV export

1. Open **Excel / CSV export** (`/admin/export`).
2. Choose the same period/filters → **Preview** (hours summary + in/out pairs).
3. **Download CSV** — UTF-8 with BOM; open in Excel. Open punches (in without out) show blank hours.

Employees never see these admin routes (ProtectedRoute + RLS).

---

## Phase 4 — schedule editor & employee week

### Admin week edit

1. Ensure Phase 1 schema/RLS + seed (Crew A–D) are applied.
2. Sign in as **admin** → **Schedule editor** (`/admin/schedule`).
3. Use **Prev / This / Next week** (Mon–Sun, America/Chicago calendar dates).
4. For each crew × date, choose **Day**, **Night**, **Off**, or leave **—** (unset).
5. Optional: **Copy previous week** to paint the current grid from last week’s slots.
6. Click **Save & publish** (upserts set cells; clears previously saved cells you set back to —).
7. Confirm the unsaved pill clears and the success banner appears.

### Employee today + week view

1. Attach the employee to a crew (`crew_memberships` — see step 6 above).
2. Sign in as that **employee** → `/app`.
3. Confirm **Today** shows crew name + Day / Night / Off (or “Not set” if the admin has not painted today).
4. Open **View my week** (`/app/schedule`) and walk Prev / This / Next week.
5. Only the employee’s own crew assignments are visible (RLS).

Shifts (wall clock, America/Chicago): **Day** 06:00–18:00 · **Night** 18:00–06:00 (+1 day).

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
| `/app` | employee | Today crew + slot, clock in/out, recent events; `?token=` pre-fill |
| `/app/schedule` | employee | Own crew week (Mon–Sun, CT) |
| `/admin` | admin | Admin home |
| `/admin/live` | admin | Today (CT) live status by crew/slot |
| `/admin/history` | admin | Attendance history filters |
| `/admin/export` | admin | Period CSV export (hours + in/out) |
| `/admin/qr` | admin | Fullscreen rotating QR kiosk + manual mint |
| `/admin/schedule` | admin | 4-crew week grid; copy week; save & publish |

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
src/lib/schedule.ts  crews + shift_assignments helpers
src/lib/attendance.ts live status, history, CSV export helpers
src/lib/time.ts      America/Chicago calendar + display helpers
src/pages/AdminLivePage.tsx       today live status
src/pages/AdminHistoryPage.tsx    filtered event history
src/pages/AdminExportPage.tsx     CSV hours + in/out export
src/pages/AdminSchedulePage.tsx   admin week editor
src/pages/EmployeeSchedulePage.tsx employee week view
src/pages/QrKioskPage.tsx  entrance fullscreen rotator
supabase/migrations  Schema + RLS + clock RPCs
supabase/seed.sql    Site + 4 crews
.env.example         Env var names only
```

---

## Phase map

1. **Foundation** — Auth, schema, RLS, login shells ✅  
2. **Clock** — QR token validate + employee scan (no geo) ✅  
3. **QR kiosk display** — entrance phone fullscreen rotator ✅  
4. **Schedule editor** — 4-crew day/night/off + employee week ✅  
5. **Admin live/history/export (this PR)**  
6. Polish / security pass  
