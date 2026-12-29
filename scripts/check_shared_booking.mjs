import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'

// Run against embedded PostgreSQL. Supabase supplies these roles and auth.uid() in the office stack.
const { PGlite } = await import(process.env.AMH_PGLITE ?? '@electric-sql/pglite')
const db = new PGlite()
const [admin, sales, other, request, second, request6, request7, request8] = [1, 2, 3, 4, 5, 6, 7, 8].map(n => `00000000-0000-0000-0000-00000000000${n}`)
const as = async (id, role = 'authenticated') => {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${id}', false); set role ${role}`)
}
const rpc = (action, payload) => db.query('select public.amh_booking($1, $2) as result', [action, JSON.stringify(payload)]).then(r => r.rows[0].result)
const staffRpc = (command, payload) => db.query('select public.amh_staff_admin($1, $2) as result', [command, JSON.stringify(payload)]).then(r => r.rows[0].result)

try {
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema extensions;
    create table auth.users(id uuid primary key, aud text default 'authenticated', role text default 'authenticated', email text unique,
      encrypted_password text, email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
      created_at timestamptz default now(), updated_at timestamptz default now(), confirmation_token text default '',
      recovery_token text default '', email_change text default '', email_change_token_new text default '');
    create table auth.identities(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
      provider_id text not null, identity_id text not null, identity_data jsonb not null, provider text not null,
      last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz, unique (provider_id, identity_id));
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
    grant usage on schema auth, extensions to authenticated, anon;
    insert into auth.users(id, email) values ('${admin}', 'admin@example.test'), ('${sales}', 'sales@example.test'), ('${other}', 'other@example.test');`)
  try { await db.exec('create extension if not exists pgcrypto schema extensions') }
  catch {
    await db.exec(`create function extensions.crypt(password text, salt text) returns text language sql immutable as $$select md5(salt || password)$$;
      create function extensions.gen_salt(type text, iterations int) returns text language sql immutable as $$select 'amh-stub'$$;`)
  }
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  for (const name of (await readdir(migrations)).sort()) {
    await db.exec(await readFile(new URL(name, migrations), 'utf8'))
  }
  await db.query("insert into public.amh_staff(user_id, role) values ($1,'admin'),($2,'sales'),($3,'sales')", [admin, sales, other])
  const plot = (await db.query('select id from public.amh_plots where area is not null order by id limit 1')).rows[0].id
  const input = { plot, request, customer: 'Test Customer', phone: '9999999999', token: 5000, due: '2030-01-04', paidOn: '2026-11-22', paymentRef: 'R123', expectedTotal: 2000000 }

  await as('', 'anon')
  await assert.rejects(rpc('book', input), /permission denied/i)
  await as(sales)
  await assert.rejects(rpc('book', input), /not ready/i)
  await assert.rejects(rpc('verify', { plot, area: 2000, rate: 1000 }), /admin/i)
  await assert.rejects(db.query("update public.amh_plots set status='available'"), /permission denied/i)
  await as(admin)
  await rpc('verify', { plot, area: 2000, rate: 1000 })
  await as(sales)
  await assert.rejects(rpc('book', { ...input, expectedTotal: 1 }), /price changed/i)
  const booked = await rpc('book', input)
  assert.equal(await rpc('book', input), booked, 'Retry returns the original booking')
  await assert.rejects(rpc('transition', { booking: booked, action: 'approve' }), /admin/i)
  await as(other)
  assert.equal((await db.query('select id from public.amh_bookings')).rows.length, 0)
  await assert.rejects(rpc('book', { ...input, request: second }), /no longer available/i)
  await as(admin)
  await assert.rejects(rpc('transition', { booking: booked, action: 'release' }), /reason/i)
  await rpc('transition', { booking: booked, action: 'approve' })
  await rpc('transition', { booking: booked, action: 'release', reason: 'Customer withdrew', refund: 'Refunded' })
  await rpc('verify', { plot, area: 2000, rate: 1300 })
  assert.equal(Number((await db.query('select quoted_total from public.amh_bookings')).rows[0].quoted_total), input.expectedTotal)
  assert.equal((await db.query('select action from public.amh_audit')).rows.length, 5)
  console.log('PASS: staff permissions, verified pricing, exclusive hold, retry, private requests, release and quote history')

  // Verified plot details: values persist, invalid values are rejected, and clearing works per field.
  const plotB = (await db.query("select id from public.amh_plots where id <> $1 and id <> '5-906' order by id desc limit 1", [plot])).rows[0].id
  await as(admin)
  await rpc('verify', { plot: plotB, area: 1500, rate: 1000, facing: 'EAST', roadWidthFt: 12.5, corner: 'true', parkFacing: 'false' })
  const details = (await db.query('select area, rate, facing, road_width_ft, corner, park_facing from public.amh_plots where id = $1', [plotB])).rows[0]
  assert.equal(details.facing, 'east')
  assert.equal(Number(details.road_width_ft), 12.5)
  assert.equal(details.corner, true)
  assert.equal(details.park_facing, false)
  await assert.rejects(rpc('verify', { plot: plotB, area: 1500, rate: 1000, facing: 'diagonal' }), /facing/i)
  await assert.rejects(rpc('verify', { plot: plotB, area: 1500, rate: 1000, roadWidthFt: 0 }), /road width/i)
  await rpc('verify', { plot: plotB, area: 1500, rate: 1000, facing: '', corner: 'false' })
  const cleared = (await db.query('select facing, corner from public.amh_plots where id = $1', [plotB])).rows[0]
  assert.equal(cleared.facing, null)
  assert.equal(cleared.corner, false)

  // Receipt paths must stay inside the submitting salesperson's private folder.
  await as(sales)
  const plotBInput = { plot: plotB, request: second, customer: 'Detail Customer', phone: '9999999999', token: 5000, due: '2030-02-02', paidOn: '2026-12-29', paymentRef: 'R9', expectedTotal: 1500000 }
  await assert.rejects(rpc('book', { ...plotBInput, receipt: `receipts/${other}/r.jpg` }), /receipts folder/i)
  const bookedB = await rpc('book', { ...plotBInput, receipt: `receipts/${sales}/r.jpg` })
  assert.equal((await db.query('select receipt_path from public.amh_bookings where id = $1', [bookedB])).rows[0].receipt_path, `receipts/${sales}/r.jpg`)

  // Staff administration: creation, role changes, disabling, and admin-only access.
  await as(admin)
  assert.equal((await db.query('select count(*)::int as count from public.amh_staff')).rows[0].count, 3)
  const created = await staffRpc('create', { email: 'New.Staff@Example.test', password: 'office-secret', role: 'sales' })
  assert.equal(created.email, 'new.staff@example.test')
  await db.exec('reset role')
  assert.equal((await db.query('select count(*)::int as count from auth.identities where user_id = $1', [created.user_id])).rows[0].count, 1)
  const storedPassword = String((await db.query('select encrypted_password from auth.users where id = $1', [created.user_id])).rows[0].encrypted_password)
  assert.notEqual(storedPassword, 'office-secret', 'The office password must be hashed, never stored in plaintext')
  await as(admin)
  await assert.rejects(staffRpc('create', { email: 'new.staff@example.test', password: 'office-secret', role: 'sales' }), /already has an account/i)
  await assert.rejects(staffRpc('create', { email: 'weak@example.test', password: 'short', role: 'sales' }), /8 to 72/i)
  await assert.rejects(staffRpc('create', { email: 'not-an-email', password: 'office-secret', role: 'sales' }), /valid office email/i)
  assert.equal((await staffRpc('set_role', { user: created.user_id, newRole: 'admin' })).role, 'admin')
  assert.equal((await staffRpc('set_active', { user: created.user_id, active: false })).active, false)
  await assert.rejects(staffRpc('set_active', { user: admin, active: false }), /another administrator/i)
  await assert.rejects(staffRpc('set_role', { user: admin, newRole: 'sales' }), /another administrator/i)
  const disabledToken = created.user_id
  await as(disabledToken)
  assert.equal((await db.query('select id from public.amh_plots')).rows.length, 0)
  await assert.rejects(rpc('verify', { plot: plotB, area: 1500, rate: 1000 }), /active staff/i)
  await assert.rejects(staffRpc('list', {}), /active staff/i)
  await as(admin)
  assert.equal((await staffRpc('set_active', { user: disabledToken, active: true })).active, true)
  assert.equal((await db.query('select public.amh_is_admin() as admin')).rows[0].admin, true)
  await as(sales)
  assert.equal((await db.query('select public.amh_is_admin() as admin')).rows[0].admin, false)
  assert.equal((await db.query('select user_id from public.amh_staff')).rows.length, 1, 'Salespeople see only their own staff row')
  await assert.rejects(db.query("select public.amh_staff_admin('list', '{}')"), /admin/i)
  console.log('PASS: verified plot details, receipt folders, staff administration, and admin-only staff access')

  // Booking corrections: salesperson withdraws own request; admin edits details and extends the follow-up.
  await as(sales)
  await rpc('transition', { booking: bookedB, action: 'withdraw' })
  assert.equal((await db.query('select status from public.amh_plots where id = $1', [plotB])).rows[0].status, 'available', 'Withdrawn plots return to available')
  await as(admin)
  await assert.rejects(rpc('edit', { booking: bookedB, customer: '' }), /customer name/i)
  await rpc('edit', { booking: bookedB, customer: 'Corrected Customer', phone: '9888888888', token: 6000, paidOn: '2026-12-28', paymentRef: 'R2', due: '2027-03-15' })
  const corrected = (await db.query('select customer, phone, token, paid_on, payment_ref, due from public.amh_bookings where id = $1', [bookedB])).rows[0]
  assert.equal(corrected.customer, 'Corrected Customer')
  assert.equal(corrected.phone, '9888888888')
  assert.equal(Number(corrected.token), 6000)
  assert.equal(String(corrected.paid_on.toISOString().slice(0, 10)), '2026-12-28')
  assert.equal(String(corrected.due.toISOString().slice(0, 10)), '2027-03-15')
  await assert.rejects(rpc('edit', { booking: bookedB, token: 9999999 }), /no more than the quote/i)
  await assert.rejects(rpc('edit', { booking: bookedB, due: '2020-01-01' }), /follow-up date must be on or after the payment date/i)
  await as(sales)
  await assert.rejects(rpc('edit', { booking: bookedB, customer: 'Hijack' }), /admin/i)

  // Sale lifecycle completion: sell, reverse the sale, and release with a refund outcome.
  await as(admin)
  await rpc('verify', { plot: plotB, area: 1500, rate: 1000 })
  await as(sales)
  const bookedC = await rpc('book', { plot: plotB, request: request6, customer: 'Sale Customer', phone: '9876543210', token: 25000, due: '2030-06-01', paidOn: '2026-12-28', paymentRef: 'R6', expectedTotal: 1500000 })
  await as(admin)
  await rpc('transition', { booking: bookedC, action: 'approve' })
  await rpc('transition', { booking: bookedC, action: 'sell', reason: 'Agreement AMH-77' })
  assert.equal((await db.query('select status from public.amh_plots where id = $1', [plotB])).rows[0].status, 'sold')
  await assert.rejects(rpc('transition', { booking: bookedC, action: 'reverse' }), /reason or agreement/i)
  await rpc('transition', { booking: bookedC, action: 'reverse', reason: 'Agreement cancelled by the customer' })
  assert.equal((await db.query('select status from public.amh_plots where id = $1', [plotB])).rows[0].status, 'available', 'Reversed sales return the plot to available')
  assert.equal((await db.query('select status from public.amh_bookings where id = $1', [bookedC])).rows[0].status, 'released')
  await assert.rejects(rpc('transition', { booking: bookedC, action: 'sell', reason: 'Again' }), /status changed/i)

  // Release now records the refund outcome alongside the reason.
  await as(sales)
  const bookedD = await rpc('book', { plot: plotB, request: request7, customer: 'Refund Customer', phone: '9876500000', token: 25000, due: '2030-06-01', paidOn: '2026-12-28', paymentRef: 'R7', expectedTotal: 1500000 })
  await as(admin)
  await rpc('transition', { booking: bookedD, action: 'approve' })
  await assert.rejects(rpc('transition', { booking: bookedD, action: 'release', reason: 'Customer postponed' }), /refund/i)
  await rpc('transition', { booking: bookedD, action: 'release', reason: 'Customer postponed', refund: 'Pending' })
  assert.match((await db.query('select note from public.amh_audit where booking_id = $1 order by id desc limit 1', [bookedD])).rows[0].note, /refund: Pending/i)

  // Staff password reset through the guarded admin function.
  await as(admin)
  await db.exec('reset role')
  const oldHash = (await db.query('select encrypted_password from auth.users where id = $1', [created.user_id])).rows[0].encrypted_password
  assert.equal((await staffRpc('reset_password', { user: created.user_id, password: 'new-office-secret' })).password_reset, true)
  const newHash = (await db.query('select encrypted_password from auth.users where id = $1', [created.user_id])).rows[0].encrypted_password
  await as(admin)
  assert.notEqual(newHash, oldHash, 'The password hash must change after a reset')
  assert.notEqual(newHash, 'new-office-secret', 'Passwords must stay hashed')
  await assert.rejects(staffRpc('reset_password', { user: created.user_id, password: 'short' }), /8 to 72/i)
  await as(sales)
  await assert.rejects(staffRpc('reset_password', { user: admin, password: 'new-office-secret' }), /admin/i)
  console.log('PASS: booking edits, withdrawals, sale reversal, refund outcomes, and staff password resets')

  // Office inventory covers every sector: verify and book a Sector 4 plot end to end.
  const plotS4 = (await db.query("select id from public.amh_plots where id like '4-%' and area is not null order by id limit 1")).rows[0].id
  assert.equal((await db.query("select count(*)::int as count from public.amh_plots where id not like '5-%'")).rows[0].count, 47, 'Sectors 1-4 office inventory must be seeded')
  await as(admin)
  await rpc('verify', { plot: plotS4, area: 2600, rate: 900, facing: 'west' })
  assert.equal((await db.query('select status, facing from public.amh_plots where id = $1', [plotS4])).rows[0].facing, 'west')
  await as(sales)
  const bookedS4 = await rpc('book', { plot: plotS4, request: request8, customer: 'Sector Four Customer', phone: '9812345678', token: 30000, due: '2030-07-01', paidOn: '2026-12-29', paymentRef: 'R8', expectedTotal: 2340000 })
  assert.equal((await db.query('select status from public.amh_plots where id = $1', [plotS4])).rows[0].status, 'pending_approval', 'A verified Sector 4 plot holds on booking')
  await as(admin)
  await rpc('transition', { booking: bookedS4, action: 'approve' })
  console.log('PASS: all-sector office inventory books end to end')
} finally {
  await db.close()
}
