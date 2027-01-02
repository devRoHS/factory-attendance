# Factory Attendance

Small-factory attendance app (~20 people, 4 crews, 12-hour day/night shifts).

**Stack:** React + Vite + TypeScript · Supabase Auth + Postgres · timezone `America/Chicago`  
**Hosting:** Cloudflare Pages (GitHub → Pages; see deploy section below)

**Roles:** `master` (full write) · `admin` (desk + schedule/crew edits; accounts, 기록관리, and the QR tab stay Master) · `employee` · `kiosk`.  
**Kiosk role:** dedicated `profiles.role = 'kiosk'` for the entrance phone so it need not stay logged in as master. Default kiosk mode is **face recognition**: a confident match shows **출근** / **퇴근** (EN employees see **Entrada** / **Salida**). The employee presses one button to record that punch. If no button is pressed within 5 seconds, the kiosk returns to the camera for the next person. Idle kiosk copy stays Korean + Spanish. After a match, **KR** employees see Korean and **EN** employees see Spanish. The screen dims while idle and brightens when a face is detected; the camera and recognition keep running. QR display, QR start, and **발급 / 회전 (테스트)** stay inactive until **QR 출퇴근** is pressed; QR + employee login stays the fallback.  
**Face data:** 128-d embeddings only in `face_templates`. No punch photos. Kiosk and employees cannot read templates.
**Employee sessions:** Supabase Auth persists to **localStorage** — staff log in once; closing the tab / reopening via QR deep link returns to the clock UI without re-entering credentials. Explicit **로그아웃** / **Sign out** clears the session.  
**Session timeout:** master and admin idle out after **20 minutes** (header countdown + **연장** / **Extend**). **Employee and kiosk are excluded** (no countdown, no force sign-out).  
**Account provisioning:** **Master only** — `/admin/employees` (**계정** tab). Admin does **not** see the tab or route. Create **employee** or **admin** with locale **KR** or **EN**. Promote the first master via SQL. Kiosk stays Dashboard-only.  
**UI locale:** `profiles.locale` (`KR` \| `EN`). Employee app + shared session labels follow it. Existing users without a value default to **KR**. Admin desk menus stay Korean (including **계정**).  
**Still later:** polish, location soft.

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

### 2. Disable self-signup (master creates accounts only)

1. **Authentication** → **Providers** → **Email**.
2. Ensure Email is enabled.
3. Turn **OFF** “Confirm email” only if you intentionally want simpler staging logins; for production leave confirm on if you use real emails.
4. **Authentication** → **Providers** → disable any social providers you are not using.
5. **Authentication** → **Settings** (or **Sign In / Sign Up**): disable **public sign-ups** / “Allow new users to sign up” so only the dashboard (or service role) can create users.

### 3. Run SQL migrations

1. Open **SQL Editor**.
2. Paste and run, in order:
   - `supabase/migrations/20251212000001_initial_schema.sql` — includes `shift_assignments` (crew × CT `work_date` × day|night|off)
   - `supabase/migrations/20251212000002_rls.sql` — baseline RLS (later overridden by master migration)
   - `supabase/migrations/20251212000003_clock_qr_rpcs.sql` ← Phase 2 (mint + clock RPCs)
   - `supabase/migrations/20251212000004_kiosk_role.sql` ← **kiosk role** (enum + RLS + mint/clock RPC updates)
   - `supabase/migrations/20251213000005_employee_directory.sql` ← **employee directory RPC** (desk list for `/admin/employees`)
   - `supabase/migrations/20251214000006_master_role.sql` ← **master role** (writes = master; admin = read desk)
   - `supabase/migrations/20251215000007_qr_ttl_default_120.sql` ← QR TTL default 120s
   - `supabase/migrations/20251215000008_profile_locale.sql` ← **`profiles.locale` KR|EN** + master-only directory
   - `supabase/migrations/20251215000009_desk_punch_rls.sql` ← admin/master desk punch inserts
   - `supabase/migrations/20251215000010_rename_site_hk_tp2.sql` ← site label **HK TP2** (was Main Factory)
   - `supabase/migrations/20251215000011_desk_punch_update_rls.sql` ← admin/master desk time corrections (update/delete)
   - `supabase/migrations/20251216000012_admin_schedule_crew_write.sql` ← admin may save schedule and crew memberships
   - `supabase/migrations/20251216000013_factory_closed_slot.sql` ← **공장휴무** slot (`closed`)
   - `supabase/migrations/20251216000014_factory_closed_clock_block.sql` ← block clock-in on factory-closed CT dates
   - `supabase/migrations/20270101000015_attendance_method_face.sql` ← add `face` to `attendance_method` (**run alone, then continue**)
   - `supabase/migrations/20270101000016_kiosk_face_attendance.sql` ← face embeddings + `clock_with_face` (after 15 has committed)
   - `supabase/migrations/20270101000017_list_staff_directory_email_text.sql` ← cast directory email to `text` so 계정 can list staff and show 얼굴 등록
   - `supabase/migrations/20270101000018_kiosk_face_auto_punch.sql` ← face kiosk auto in/out when `event_type` is omitted (if an earlier run failed with `42P13`, paste this corrected file again)
   - `supabase/migrations/20270101000019_clock_with_face_locale.sql` ← return matched employee locale so EN kiosk results can show Spanish
   - `supabase/migrations/20270102000020_kiosk_face_confirm_punch.sql` ← identify the face first, then record only after **출근** or **퇴근**
3. Then run `supabase/seed.sql` (creates HK TP2 site + Crew A–D; no real PII).

If earlier phases were already applied, paste only the new files you have not run yet (run `20251216000013` then `20251216000014` for 공장휴무; run `20270101000015` then `20270101000016` for kiosk face attendance; run `20270101000017` if 계정 shows `structure of query does not match function result type`; run `20270101000018` before using hands-free face punch; run `20270101000019` before EN employees should see Spanish kiosk results; run `20270102000020` before the kiosk asks for **출근** / **퇴근** after a match). If `20270101000018` failed with `input parameters after one with a default value must also have defaults`, that run applied nothing; paste the corrected `20270101000018` file again. Existing schedule write policy already lets Admin save the new slot; those files add the enum value and the clock-in block. No new RLS policy is required. Face SQL must be applied in the Dashboard — Pages deploy does not run migrations.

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

### 5. Create your **master** user (HakSeung)

1. Apply migration `20251214000006_master_role.sql` (SQL Editor) if you have not already.
2. **Authentication** → **Users** → **Add user** (email + password), or use an existing account.
3. Promote to master in SQL Editor (UI does not create `master`):

```sql
-- Promote HakSeung (or first owner) to master — replace email or use auth UUID
update public.profiles
set role = 'master',
    is_active = true
where id = (
  select id from auth.users where email = '<HakSeung-login-email>'
);
```

Or by Auth user UUID from the dashboard:

```sql
update public.profiles
set role = 'master',
    is_active = true
where id = '<paste-auth-user-uuid-from-dashboard>';
```

4. Sign in at `/login`. You should land on `/admin` with full write UI.
5. Optional: create a separate `admin` account from **계정** for desk staff (schedule and crew edits allowed; 계정 and QR stay Master).

### 6. Create the entrance **kiosk** user (recommended)

Do **not** leave a master session on the spare entrance phone. Use a dedicated Auth user with `profiles.role = 'kiosk'`.

1. Apply migration `20251212000004_kiosk_role.sql` (SQL Editor) if you have not already.
2. **Authentication** → **Users** → **Add user** (e.g. `kiosk@your-factory.local` + strong password).
   - Optional metadata so the profile trigger picks it up:  
     `{ "full_name": "Entrance Kiosk", "role": "kiosk" }`
3. If the profile was created as `employee` (or you skipped metadata), set the role in SQL Editor:

```sql
update public.profiles
set role = 'kiosk',
    full_name = 'Entrance Kiosk',
    is_active = true
where id = '<paste-kiosk-auth-user-uuid-from-dashboard>';
```

4. On the entrance phone: sign in as that kiosk user → you land on `/admin/qr` only.
5. Confirm the account **cannot** open `/admin`, `/admin/live`, `/admin/history`, `/admin/export`, `/admin/schedule`, `/admin/crews`, `/admin/employees`, or `/app` (ProtectedRoute bounces back to `/admin/qr`).
6. RLS: kiosk may call `mint_qr_token` and read active sites; it cannot read attendance history, edit schedules, manage crew membership, export, or manage users. Admin (view desk) also cannot mint — only **master** or **kiosk**.

### 7. Deploy Edge Function: `create-account` (**required** — Pages does not deploy this)

**If Master sees `Admin only` when creating an account:** the hosted function is
still the old Admin-only build. Redeploy from this repo (main or latest PR):

```bash
supabase functions deploy create-account --project-ref <YOUR_PROJECT_REF>
```

Then retry Create account as Master.

The browser must **never** receive the `service_role` key. Creating Auth users uses a Supabase Edge Function that checks the caller is an active **master** (or **admin** for API compatibility), then calls `auth.admin.createUser` with the service role.

1. Install the [Supabase CLI](https://supabase.com/docs/guides/cli) and log in (`supabase login`).
2. Link the project (once):

   ```bash
   supabase link --project-ref <YOUR_PROJECT_REF>
   ```

   Project ref is the subdomain of your Project URL (`https://<ref>.supabase.co`).

3. Set Edge Function secrets (Dashboard → **Edge Functions** → **Secrets**, or CLI).  
   Hosted functions usually already have these injected; set them explicitly if create fails with “misconfigured”:

   | Secret | Value |
   |--------|--------|
   | `SUPABASE_URL` | Project URL (same as `VITE_SUPABASE_URL`) |
   | `SUPABASE_ANON_KEY` | anon **public** key |
   | `SUPABASE_SERVICE_ROLE_KEY` | **service_role** key (Dashboard → Project Settings → API) — never put this in Vite or Cloudflare |

   CLI:

   ```bash
   supabase secrets set SUPABASE_URL="https://<ref>.supabase.co"
   supabase secrets set SUPABASE_ANON_KEY="<anon-key>"
   supabase secrets set SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"
   ```

4. Deploy the function from the repo root:

   ```bash
   supabase functions deploy create-account --project-ref <YOUR_PROJECT_REF>
   ```

5. Apply SQL migrations through `20251215000008_profile_locale.sql` if you have not already (`profiles.locale`; `list_staff_directory` is **master-only**).

6. Confirm **Authentication → Providers** still has public sign-up **disabled**.

### 8. Create employee or admin accounts in the app (preferred)

1. Sign in as **master** → **계정** (`/admin/employees`). Admin cannot open this route.
2. Enter **display name**, full **email** (exactly what they will type at login), **temporary password**, **role** (`employee` or `admin`), and **locale** (`KR` or `EN`).
3. Optional **crew** appears only for **employee** (effective today, `America/Chicago`).
4. Submit → copy the shown email + password once and share off-band.
5. Login uses that email as entered — no short-ID mapping and no automatic domain. KR users see Korean employee UI; EN users see English.

**Kiosk** accounts stay in the Supabase Auth dashboard (step 6). This form never creates `kiosk` or `master` (promote master via SQL in step 5).

### 9. Optional placeholder employees via Dashboard (no real PII)

Prefer step 8. If you still use the Dashboard:

1. Add Auth users like `employee-a1@example.com` with metadata `{ "full_name": "Employee A1" }`.
2. Attach them to crews in the app (**조 배정**) or with SQL (see comments in `supabase/seed.sql`).

Example membership SQL (replace the profile UUID) — prefer the master UI after deploy:

```sql
insert into public.crew_memberships (crew_id, employee_id, valid_from)
values (
  '10000000-0000-4000-8000-000000000001', -- Crew A from seed
  '<employee-profile-uuid>',
  (timezone('America/Chicago', now()))::date
);
```

---

## Account provisioning (employee + admin)

| Piece | Details |
|-------|---------|
| Email | Master types the full Auth email; nothing is appended |
| Login UX | Email as provisioned (trimmed); no short-ID → domain mapping |
| Create path | Edge Function `create-account` + **master** (or admin) JWT; service role only on the function |
| Roles | `employee` \| `admin` from the UI; **not** `kiosk` or `master` |
| Locale | `KR` \| `EN` on create → `profiles.locale` (default **KR** for legacy rows) |
| Directory | RPC `list_staff_directory()` (**master only**); name, email, role, locale, today’s crew |
| Crew | Optional; only when role = employee |

---

## Crew membership editor

Requires schema/RLS (`crew_memberships_write_admin` after `20251216000012_admin_schedule_crew_write.sql`) and seeded crews.

1. Sign in as **master** or **admin** → **조원** (`/admin/crews`).
2. Confirm each active crew lists today’s members (America/Chicago).
3. **Unassigned** lists active employees with no membership covering today.
4. Use **Move to…** / **Assign to…** to place someone on a crew effective today (prior open membership ends yesterday CT; new row `valid_from` = today).
5. Optional **Unassign** ends membership so they appear under Unassigned.
6. Open **Live status** — the person should appear under the new crew. Employee `/app` today crew updates after refresh.

This page edits **who is on which crew**. The schedule editor (`/admin/schedule`) still paints **crew × date** day/night/off only.

---

## Phase 5 — live status, history, Excel export

Requires Phase 1 schema/RLS, seeded crews, employee `crew_memberships`, and some `attendance_events` (clock via Phase 2/3).

### Live status + desk punch

1. Sign in as **master** or **admin** → **실시간 현황** (`/admin/live`).
2. Confirm today’s CT date and each active crew with today’s slot (Day / Night / Off / Not set).
3. Members show **근무중** / **미출근** / **퇴근** (or **휴무** when the crew is Off). Assigned Day/Night shifts mark **근무중 · 지각** when the open clock-in is more than 10 minutes after 06:00 (day) or 18:00 (night) CT. Clock-out (**퇴근**) is never marked 지각.
4. **데스크 출퇴근**: select employee (or **선택** on a row), optional site, edit **기록 시각 (CT)** (defaults to now), then **출근** or **퇴근**. Writes `attendance_events` with `method=manual` and `event_type` in/out (same types as QR).
5. **시간 수정 (같은 날)**: if the employee already has an open clock-in **for that same CT day / night shift window**, pressing **출근** again **updates** that row (and re-evaluates 지각) instead of inserting a second `in`. Same for **퇴근** while already out that shift. Live / History / Export then share that effective punch.
6. **다른 날짜 정보 수정**: set **기록 시각 (CT)** to the missing/wrong day (and time), then **출근** / **퇴근**.
   - That day had **no** punch → **insert**s a new row for that day only.
   - That day already had a punch in the same shift window → **updates** that day’s row only.
   - Does **not** change or delete today’s (or any other day’s) live punches. Open-punch matching is scoped to the target `recorded_at` shift/day in America/Chicago (daytime = calendar day; night may span previous 17:00 ↔ next 07:00 for outs).
7. Requires migrations `20251215000009_desk_punch_rls.sql` (insert) and `20251215000011_desk_punch_update_rls.sql` (update/delete for corrections) so **admin** (and master) can write desk punches.
8. Click **새로고침** after an employee clocks in/out on `/app` or after a desk punch.

### History (Master only — raw punch audit)

1. Sign in as **master** → **History** (`/admin/history`). Admin does not see this tab and is redirected away.
2. Set **From / To** (CT calendar dates); optional employee, crew, site filters → **Search**.
3. Confirm in/out rows list times in America/Chicago (QR + manual).

### 이력관리 (paired hours + Excel)

1. Open **이력관리** (`/admin/export`) as master or admin.
2. Choose the same period/filters → **미리보기** (hours summary + in/out pairs).
3. Hours summary includes **지각횟수** (late count): clock-in more than 10 minutes after the assigned shift start (Day 06:00 / Night 18:00 CT).
4. **엑셀 다운로드** — branded `.xlsx` (HYUNDAI MOVEX logo, blue header row, Korean column titles, borders, zebra rows, frozen header). Sheets: **시간 요약** + **출퇴근 상세**. Open punches (in without out) show blank hours in the detail section.

### 기록관리 (Master only)

1. Open **기록관리** (`/admin/records`) as master. Admin is redirected away.
2. **처리 필요** and the month-close banner count missing clock-in / clock-out rows only. **계획 외 출근** stays in the 문제 cell on 전체 기록, and it is not a row that must be processed.
3. If the same row is also **퇴근 누락**, it stays in 처리 필요, keeps **수정**, and still shows **계획 외 출근** in 문제.

### 월정산 (vendor headcount settlement)

1. Open **월정산** (`/admin/settlement`) as master or admin.
2. Pick a CT calendar month. For each scheduled crew **주간/야간** shift that day, capacity is **4 people**.
3. **실출근** = roster members with a clock-in in the shift window who are not 조퇴 (closed pair under 10 hours). An open clock-in with no clock-out still counts as 실출근. **결원** = max(0, 4 − 실출근). **계획 외 출근** punches on 휴일 / 공장휴무 / 배정 없음 are not evaluated on a scheduled crew shift, so they are not counted as 결원 and they do not fill a vendor slot.
4. Enter optional **1인일 단가** (contract rate; stored in this browser). **공제 산정** = 결원 인일 × 단가 when set.
5. **Excel 다운로드** — branded `.xlsx` titled **HKTP2 CS 월간정산** (MOVEX logo, blue headers, borders, zebra rows; filename `HKTP2 CS 월간정산_YYYY-MM.xlsx`). Sheets: **월간정산 요약** + **결원 발생 교대**. Settlement workbooks omit timezone text. **월간정산 요약** includes the 조별 요약 table and, below it, the **직원별 근무일수** table (`직원` / `조` / `근무일수`). 결원 발생 교대 lists credited 출근자 names (`-` when none). 직원별 근무일수 counts the same credited person-day rule as 실출근 인일 for coded crew-roster employees, including those with zero days. Unassigned accounts with no roster crew are omitted. The on-screen 월정산 page still shows 직원별 근무일수 as its own table. **월 마감 · 확정** is a local browser flag only (no server lock / no migration).

Employees never see these admin routes (ProtectedRoute + RLS).

---

## Phase 4 — schedule editor & employee week

### Admin week / month edit + 3-day rotation

1. Ensure Phase 1 schema/RLS + seed (Crew A–D) are applied. **No new migration** for rotation — same `shift_assignments` table.
2. Sign in as **master** or **admin** → **근무표** (`/admin/schedule`) to edit and save.
3. Toggle **주간** (Mon–Sun) or **월간** (full CT calendar month). Navigate with Prev / This / Next.
4. Month view: toggle **조×날짜 표** (existing columns) or **달력(7일)** (Mon–Sun calendar weeks) to compare layouts.
5. Optional — **3일 교대 패턴 적용**: pick **기준일** (day 1) and **시작 조쌍** (A·B first or C·D first), then **이 주간에 채우기** / **이 달에 채우기**.
   - Days 1–3: A day / B night (C·D off); days 4–6: C day / D night (A·B off); repeats.
   - Fill does **not** continue from the previous month — only the current view range, from 기준일 + 시작 조쌍.
6. Optional — **선택한 날짜부터 뒤로 밀기**: pick start date + N days; shifts assignments later within the current view (draft until save).
7. **이 주간 비우기** / **이 달 비우기** clears crew slots in the current view (confirm → draft → save).
8. Tweak any crew × date cell manually (**주간** / **야간** / **휴일** / **공장휴무** / **—**). **휴일** means that crew does not work. **공장휴무** closes the whole factory that CT date: save paints every crew closed, nobody clocks in, and 월정산 drops that date from 월 정원 인일 and 결원 인일.
9. Week view only: **이전 주 복사** paints the grid from last week’s slots.
10. Click **저장 · 게시** (upserts set cells; clears cells set back to —).

### Employee today + week view

1. Attach the employee to a crew via **Admin → Crew membership** (or SQL — see step 7 above).
2. Sign in as that **employee** → `/app`.
3. Confirm **Today** shows crew name + Day / Night / Off (or “Not set” if the admin has not painted today).
4. Open **View my week** (`/app/schedule`) and walk Prev / This / Next week.
5. Only the employee’s own crew assignments are visible (RLS).

Shifts (wall clock, America/Chicago): **Day** 06:00–18:00 · **Night** 18:00–06:00 (+1 day).

---

## Phase 3 — entrance QR kiosk (+ kiosk-only role)

### Setup on the old phone

1. Deploy or open the app URL on the **spare entrance phone** (Chrome/Samsung Internet preferred).
2. Sign in as the dedicated **kiosk** user (preferred) — or **master** if you have not created the kiosk account yet. Prefer kiosk so employees who touch the phone cannot reach live/history/export. Admin cannot open the QR screen.
3. You should be on the entrance kiosk (`/admin/qr`). Kiosk users cannot leave this page via in-app nav.
4. Default mode is **얼굴 출퇴근**. Allow the camera. An enrolled employee looks at the kiosk; a confident match shows **출근** and **퇴근**. The employee presses one button to record that punch. If neither button is pressed within 5 seconds, the kiosk returns to the camera.
5. QR is the fallback. Press **QR 출퇴근** first. Until that button is pressed, the QR display stays off, **키오스크 화면 시작** is hidden, and **발급 / 회전 (테스트)** does not mint.
6. After opening QR: choose site + TTL (default 120s) → **키오스크 화면 시작**. Tap **Fullscreen** if needed. Pin the screen (below).
7. Employees scan the large QR with their phone camera (opens `/app?token=…`) or paste the raw token on `/app`.
8. Face punch requires prior Master enrollment on **계정**. If the camera or match fails, open **QR 출퇴근** and use QR as before.

The kiosk remints via `mint_qr_token` shortly before TTL expiry so scanners rarely hit a dead code.

### Android Screen pinning / 화면 고정 (old phones)

Use the OS “pin” / lock-to-app feature so casual taps cannot leave Chrome and open Settings or other apps. Labels vary by OEM/Android version:

1. **Enable pinning**
   - Settings → **Security** (or **Biometrics and security** / **Lock screen and security**) → **Screen pinning** / **앱 고정** / **화면 고정** → turn **ON**.
   - On some Samsungs: Settings → **Security and privacy** → **More security settings** → **Pin windows**.
   - Optionally require PIN/pattern/fingerprint **before unpinning** (recommended).
2. **Pin the browser**
   - Open the kiosk URL, sign in, start the display.
   - Tap **Overview / Recents** (□ or the recent-apps gesture).
   - On the browser card, tap the app icon or the pin / 고정 icon → **Pin** / **이 화면 고정**.
3. **Unpin** (when you need to change settings)
   - Usually hold **Back + Overview** together until the pin banner clears (older Android).
   - Some devices: hold **Back** alone, or use the unpin button in the status bar, then enter the device PIN.
   - Exact combo differs by phone; if stuck, search the model for “screen pinning” / “화면 고정 해제”.

Pinning is **not** a substitute for the `kiosk` role — use both: role limits what the session can do in the app; pinning limits leaving the browser.

### Keep the screen awake (old phones)

Browsers differ; try in order:

1. **Screen Wake Lock** — modern Chrome may show “Screen wake lock on” in the kiosk footer. If it says unavailable, use the OS tips below.
2. **Display timeout** — Settings → Display → set sleep / screen timeout to **Never** (or the maximum) while the phone is plugged in at the door.
3. **Keep awake while charging** — many Android “Developer options” include *Stay awake* (screen never sleeps while charging). Enable it for the kiosk phone only.
4. **Battery / power saving** — turn off adaptive battery / sleep optimization for the browser app so it is not killed in the background.
5. **Brightness** — raise brightness so the QR scans reliably under factory lighting; plug into power.
6. **Autolock** — with Screen pinning + PIN-to-unpin, the phone can stay on the kiosk UI without leaving a full admin session exposed.
7. If the tab sleeps after a while, reopen `/admin/qr` and **Start kiosk display** again (kiosk session should still be valid).

### Testing Phase 3 + kiosk role

1. Ensure Phase 2 + **kiosk role** migrations are applied and **HK TP2** is seeded.
2. Sign in as **kiosk** on phone → `/admin/qr` → **Start kiosk display**.
3. Confirm a large QR appears and the countdown ticks down / rotates.
4. Try navigating to `/admin` or `/app` as kiosk — should bounce back to `/admin/qr`.
5. On an employee account (second browser/profile), either:
   - Scan the QR (or open the deep-link URL shown under mint preview), or
   - Paste the raw token on `/app` → **Clock in** / **Clock out**.
6. Confirm CT success time and recent events.
7. Wait for auto-rotate (or tap **Rotate now**); an old token should fail.
8. Confirm **admin** does not see the QR tab and is redirected from `/admin/qr`; **master** still opens QR; **employee** still reaches `/app`.

### Face enrollment + kiosk camera punch

Requires migrations `20270101000015` then `20270101000016`, `20270101000017` if the staff directory fails with a query-structure error, `20270101000018` and `20270101000019` if they are not already applied, and `20270102000020` so a match identifies the employee without punching until **출근** or **퇴근** is pressed. HTTPS (Pages or localhost) is required for the camera. **The owner must run `20270102000020` in the SQL Editor** — Pages deploy does not apply it. Until `20270102000020` is applied, face punch reports that attendance SQL is missing; QR still works.

1. Sign in as **master** → **계정** (`/admin/employees`).
2. On an active **직원** row, tap **등록**. Allow the camera, look straight at it, then **얼굴 등록**. Only the embedding is stored.
3. On the entrance phone (`kiosk` or master) open `/admin/qr`. Face recognition is the default. Look at the camera. A confident match shows the employee name and **출근** / **퇴근** (EN employees see **Entrada** / **Salida**). Press one button to record that punch. If no button is pressed within 5 seconds, the kiosk returns to the camera. The result stays briefly, then the kiosk waits for the next face. The same person must step out of frame before another recognition.
4. Confirm Live status shows the person. History **방법** should read **얼굴**. Times stay America/Chicago.
5. If the spare phone camera is weak, lighting is poor, or the match fails, press **QR 출퇴근**, then start the rotator or use **발급 / 회전 (테스트)**. Those QR actions stay inactive until that button is pressed.

Hardware note: matching runs in the browser with a compact detector. An old entrance phone may be slow, need a camera flip, or fail in factory glare. There is no liveness check, so a printed photo can still fool this browser path.

---

## Testing Phase 2 (QR clock — still valid)

1. Apply migration `20251212000003_clock_qr_rpcs.sql` if you have not already.
2. Ensure seed ran so **HK TP2** exists.
3. Sign in as **master** → **QR** (`/admin/qr`). Admin cannot open this page.
4. Use **Mint / rotate (testing)** without fullscreen, or start the kiosk.
5. **Copy** the raw token (hash only is stored in DB).
6. Sign out; sign in as an **employee**.
7. On `/app`, paste the token → **Clock in** (or **Clock out**).
8. Confirm the success time in **America/Chicago** and that **My recent events** lists the row.
9. Re-mint to rotate; an old token should fail with “Invalid or expired token.”
10. Repeating the same in/out within ~2 minutes is rejected (dedup).

Optional deep link for employees: `/app?token=<raw>` pre-fills the field and strips the query from the URL. If the employee is logged out, login returns to that deep link via `?next=`.

**Security notes**

- RPCs: `mint_qr_token` (**master** or kiosk) and `clock_with_qr` (active employee/admin/master; kiosk denied).
- Validation is **sha256 hash compare** inside `SECURITY DEFINER` functions — employees/kiosk never `SELECT` `qr_tokens` directly.
- Raw token appears only in the mint response (and on the kiosk screen until rotation).
- QR image encodes the **deep link** (origin + token), not a permanent site secret.
- Prefer a dedicated **kiosk** Auth user on the entrance phone + Android Screen pinning; do not leave a master session there.
- No location / geolocation in MVP.

---

## App routes

| Path | Who | Notes |
|------|-----|--------|
| `/` | anyone | Restores session → role home, else `/login` |
| `/login` | anyone | Email/password; no signup UI; supports `?next=` return |
| `/app` | employee | Today crew + slot, clock in/out, recent events; `?token=` pre-fill |
| `/app/schedule` | employee | Own crew week (Mon–Sun, CT) |
| `/admin` | master **or admin** | Desk home (Korean menus) |
| `/admin/employees` | **master only** | 계정 tab; create employee/admin + KR\|EN locale; admin redirected away |
| `/admin/live` | master **or admin** | Today (CT) live status by crew/slot |
| `/admin/history` | **master only** | History tab — raw punch audit (QR/manual) |
| `/admin/export` | master **or admin** | 이력관리 — paired hours + Excel (.xlsx) |
| `/admin/settlement` | master **or admin** | 월정산 — 4-person shift headcount / vacancy |
| `/admin/records` | **master only** | 기록관리 — 처리 필요, 전체 기록, 월간 한눈에, 수정 이력. Admin is redirected to `/admin/live` |
| `/admin/qr` | **master or kiosk** | QR tab + mint; admin is redirected to `/admin/live`; kiosk lands here only |
| `/admin/schedule` | master **or admin** | 근무표 — week/month (+ calendar layout) + clear / push / AB·CD fill; save = master or admin |
| `/admin/crews` | master **or admin** | Membership moves = master or admin |

### Auth session persistence

The browser Supabase client uses `persistSession: true` + `localStorage` + `autoRefreshToken: true`. Employees stay signed in across browser closes and phone restarts until they tap **로그아웃** (or the refresh token is revoked / expires).

`/` and protected routes (including QR deep links like `/app?token=…`) wait for session restore before redirecting to `/login`.

### Client session timeout

| Role | Behavior |
|------|----------|
| `master` | 20-minute client idle window; AppShell shows remaining time + **연장** |
| `admin` | Same 20-minute idle window as master |
| `employee` | No idle timeout — persisted session for QR-first daily clock-in/out |
| `kiosk` | No timeout, no countdown, no force sign-out (entrance phone stays signed in) |

The idle timer is an **app idle timer**, separate from Supabase JWT expiry. If JWTs expire sooner than 20 minutes in your project, raise **Authentication → Sessions / JWT expiry** in the Supabase Dashboard (or rely on 연장’s `refreshSession`).

---

## Database overview

| Table | Purpose |
|-------|---------|
| `profiles` | 1:1 with `auth.users`; `role` = `employee` \| `admin` \| `master` \| `kiosk`; `locale` = `KR` \| `EN` (default KR) |
| `crews` | Four crews (A–D) |
| `crew_memberships` | Employee ↔ crew with validity dates |
| `sites` | Factory/office sites (`radius_m` reserved for later soft geo) |
| `qr_tokens` | Hashed short-TTL tokens (direct RLS master-only; mint via RPC) |
| `shift_assignments` | Crew × CT `work_date` × `day` \| `night` \| `off` |
| `attendance_events` | Clock in/out events (`method` = `qr` \| `manual` \| `face`) |
| `face_templates` | Employee face embeddings (master-only table; match via RPC) |

**QR RPCs** (Phase 2 + kiosk + master)

| Function | Who | Behavior |
|----------|-----|----------|
| `mint_qr_token(site_id, ttl_seconds)` | **master** or kiosk | Expire prior valid tokens for site; insert new hash; return raw once |
| `clock_with_qr(raw_token, event_type)` | active employee/admin/master (not kiosk) | Hash-compare valid token; insert `attendance_events` (`method=qr`) |
| `enroll_face_template(employee_id, embedding)` | **master** | Store/replace employee embedding; no photo |
| `list_face_enrollment()` | **master** | Enrollment timestamps only (no embeddings) |
| `identify_face(embedding)` | **master** or kiosk | Match enrolled active employee; return name and locale. Does not insert attendance |
| `clock_with_face(embedding, event_type, site_id)` | **master** or kiosk | Match enrolled employee; insert `method=face`. `event_type` is required (`in` or `out`). Returns matched `locale`. Kiosk still cannot punch as itself |

Shifts (wall clock, America/Chicago): **Day** 06:00–18:00 · **Night** 18:00–06:00 (+1 day).

RLS: employees see own attendance and read own crew schedule; **admin + master** read desk data; **schedule and crew membership writes** are admin + master; **profile / site / QR table writes** require **master**; **desk punches** on `/admin/live` — admin + master may insert/update/delete `attendance_events` for desk corrections (`method=manual` on insert/update, editable `recorded_at` in America/Chicago); **kiosk** reads active sites, mints QR, and may call `clock_with_face` (the punch is recorded for the matched employee, not the kiosk account); employees/kiosk never read `qr_tokens` or `face_templates` directly.

Apply migrations `supabase/migrations/20251215000009_desk_punch_rls.sql`, `supabase/migrations/20251215000011_desk_punch_update_rls.sql`, and `supabase/migrations/20251216000012_admin_schedule_crew_write.sql` on the Supabase project so admin can insert/correct desk punches and save schedule/crew changes (Pages deploy alone does not run SQL).

---

## Repo layout

```
src/                 React app
src/lib/clock.ts     mint + clock RPC helpers
src/lib/qr.ts        QR payload + data-URL render
src/lib/schedule.ts  crews + shift_assignments helpers
src/lib/rotation.ts  3-day AB/CD shift pattern generator (admin schedule fill)
src/lib/attendance.ts live status, history, export helpers
src/lib/exportWorkbook.ts     branded .xlsx export (ExcelJS + MOVEX CI, Korean headers)
src/lib/employees.ts  admin create-account invoke + staff directory RPC
src/lib/time.ts      America/Chicago calendar + display helpers
src/lib/sessionTimeout.ts  20-minute idle constants (master + admin; not employee/kiosk)
src/pages/AdminEmployeesPage.tsx  provision employee/admin + directory
src/pages/AdminLivePage.tsx       today live status
src/pages/AdminHistoryPage.tsx    filtered event history
src/pages/AdminExportPage.tsx     Excel hours + in/out export
src/pages/AdminSchedulePage.tsx   admin week editor
src/pages/EmployeeSchedulePage.tsx employee week view
src/pages/QrKioskPage.tsx  entrance fullscreen rotator
supabase/migrations  Schema + RLS + clock RPCs + staff directory
supabase/functions/create-account  Master (or admin) JWT → service-role createUser
supabase/seed.sql    Site + 4 crews
.env.example         Env var names only
wrangler.toml        Optional Pages CLI / project name (no secrets)
```

---

## Phase map

1. **Foundation** — Auth, schema, RLS, login shells ✅  
2. **Clock** — QR token validate + employee scan (no geo) ✅  
3. **QR kiosk display** — entrance phone fullscreen rotator ✅  
4. **Schedule editor** — 4-crew day/night/off + employee week ✅  
5. **Admin live/history/export** ✅  
6. **Kiosk-only role** — entrance phone without full admin ✅  
7. **Cloudflare Pages** — HTTPS URL for phones/kiosk ✅  
8. **Account provisioning** — `/admin/employees` + Edge Function (employee \| admin) ✅  
9. Polish / location soft (later)  
10. **Kiosk face attendance** — Master enrolls embeddings; entrance camera matches, then the employee presses **출근** or **퇴근**; QR fallback stays behind **QR 출퇴근**  

---

## Deploy to Cloudflare Pages (HakSeung) — dashboard steps

Goal: phones and the entrance kiosk open a real **HTTPS** URL (not LAN/`localhost`).  
This repo is already set up for Pages: build `npm run build`, output `dist`. SPA deep links work via Cloudflare’s built-in fallback (root `index.html` when there is no top-level `404.html`) — do **not** use `public/_redirects` with `/* /index.html 200` (Pages detects an infinite loop and ignores it). **Never commit** Supabase URL/keys to `wrangler.toml` or git.

**Important (Vite + wrangler.toml):** this repo’s `wrangler.toml` sets `pages_build_output_dir`, so Cloudflare treats Wrangler as the Pages **source of truth**. Plain-text dashboard Variables often **do not** reach `vite build` (deploy log: `Build environment variables: (none found)`). Set `VITE_SUPABASE_*` as **encrypted Secrets** (or `wrangler pages secret put`) so they inject into the Git build. `npm run build` runs `scripts/ensure-vite-env.mjs`, which maps those process env vars into Vite and **fails the production (`main`) Pages build** if they are missing (PR previews only warn).

### A. Create / link a Cloudflare account

1. Open [https://dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) (or sign in).
2. Complete email verification if prompted.
3. You do **not** need to move a custom domain yet; the free `*.pages.dev` URL is enough for the plant phones.

### B. Connect GitHub → Pages project

1. In the Cloudflare dashboard: **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Authorize Cloudflare for GitHub (org/user that owns `devRoHS/factory-attendance`).
3. Select repository **`devRoHS/factory-attendance`**.
4. Configure build:

   | Setting | Value |
   |---------|--------|
   | Project name | `factory-attendance` (or similar) |
   | Production branch | `main` |
   | Framework preset | Vite (or None) |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory | `/` (leave default) |

5. **Before first deploy (or to fix “Supabase env vars are missing” on the live site):** open **Settings → Variables and Secrets** for **Production**. Add these as **Secret** / **Encrypt** (not plain text Variable):

   | Name | Value | Notes |
   |------|--------|--------|
   | `VITE_SUPABASE_URL` | from Supabase → **Project Settings** → **API** → Project URL | same name as `.env.local` |
   | `VITE_SUPABASE_ANON_KEY` | from Supabase → **Project Settings** → **API** → **anon** **public** key | never use `service_role` |

   CLI alternative (prompts for the value; nothing committed):

   ```bash
   npx wrangler pages secret put VITE_SUPABASE_URL --project-name=factory-attendance
   npx wrangler pages secret put VITE_SUPABASE_ANON_KEY --project-name=factory-attendance
   ```

   The anon key is a **public** browser key, but this repo still keeps real values out of git. Encrypting them as Secrets is what makes Cloudflare inject them into the wrangler-based Pages **build**.

6. Click **Save and Deploy** (or **Deployments → … → Retry deployment** after changing Secrets). Wait for green.
7. In the build log, confirm lines like `[factory-attendance] VITE_SUPABASE_URL: present (N chars)` (from `ensure-vite-env.mjs`). If you see `MISSING`, Secrets did not reach the build — re-check step 5 (Secret type, Production env) and retry with cache clear.
8. Copy the production URL (e.g. `https://factory-attendance.pages.dev`).

### C. Point Supabase Auth at the Pages URL

After you have the Pages HTTPS URL:

1. Supabase Dashboard → **Authentication** → **URL Configuration**.
2. Set **Site URL** to your Pages URL (e.g. `https://factory-attendance.pages.dev`).
3. Under **Redirect URLs**, add the same origin (and `http://localhost:5173/**` if you still develop locally).
4. Save.

Without this, login/session redirects can fail on the live site.

### D. Smoke-test on a phone

1. Open the Pages URL on a phone browser → `/login`.
2. Sign in as admin → `/admin`; as master → `/admin` with the **QR** tab; as kiosk → `/admin/qr`; as employee → `/app`.
3. Hard-refresh or open a deep link like `/admin/qr` directly — it should load (Pages SPA fallback → `index.html`), not a Cloudflare 404.
4. Entrance phone: bookmark the Pages URL (or `/admin/qr` after login) and use Screen pinning as in Phase 3.
5. `/login` must **not** show “Supabase env vars are missing” after a successful Secret bake.

### E. Redeploy after push / env change

Every push to **`main`** triggers a new production build (Git integration).  
After changing Secrets: **Deployments → Retry deployment** (prefer **Clear cache and retry**). Vite bakes `VITE_*` at build time — a runtime-only change without rebuild will not update the live bundle.

### F. Optional: Wrangler CLI (only if you have a Cloudflare API token)

In-repo `wrangler.toml` sets `pages_build_output_dir = "dist"`. Do **not** put real `VITE_*` values in git / committed `[vars]`.

Deploy logs may show **Build environment variables: (none found)** next to `wrangler.toml`. That line only lists plaintext wrangler `[vars]`. It does **not** list Secrets — Secrets can still be present and are what Vite needs here. Prefer Secrets (step B.5) over committing `[vars]`.

```bash
npm run build
npx wrangler pages deploy dist --project-name=factory-attendance
```

Prefer the GitHub → Pages path above for day-to-day deploys.

### Files that support this deploy

| File | Purpose |
|------|---------|
| (no `_redirects`) | Pages built-in SPA: unmatched paths → root `index.html` (no top-level `404.html`) |
| `wrangler.toml` | Pages project name + `dist` output — **no real secrets**; comments document Secret inject |
| `scripts/ensure-vite-env.mjs` | Maps `VITE_SUPABASE_*` from process.env → `.env.production` for Vite; fails production Pages if missing |
| `.env.example` | Env **names** only — real values go in Pages **Secrets** or local `.env.local` |

