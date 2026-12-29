create schema amh_internal;
revoke all on schema amh_internal from public;
grant usage on schema amh_internal to authenticated;

create table public.amh_staff (
  user_id uuid primary key references auth.users(id),
  role text not null check (role in ('admin', 'sales')),
  active boolean not null default true
);

create table public.amh_plots (
  id text primary key check (id ~ '^5-[0-9]+$'),
  area numeric(10,2) check (area > 0 and area < 'Infinity'::numeric),
  rate numeric(10,2) check (rate > 0 and rate < 'Infinity'::numeric),
  total numeric(18,2) generated always as (round(area * rate, 2)) stored,
  status text not null default 'unverified' check (status in ('unverified','available','pending_approval','token_taken','sold','unavailable')),
  check (status in ('unverified', 'unavailable') or (area is not null and rate is not null))
);

create table public.amh_bookings (
  id uuid primary key,
  plot_id text not null references public.amh_plots,
  salesperson uuid not null references public.amh_staff(user_id),
  customer text not null check (length(customer) between 1 and 160),
  phone text not null check (length(phone) <= 40 and length(regexp_replace(phone, '[^0-9]', '', 'g')) between 7 and 15),
  token numeric(18,2) not null check (token > 0 and token <= quoted_total),
  due date not null,
  paid_on date not null,
  payment_ref text not null check (length(payment_ref) between 1 and 160),
  quoted_area numeric(10,2) not null,
  quoted_rate numeric(10,2) not null,
  quoted_total numeric(18,2) not null,
  status text not null default 'pending_approval' check (status in ('pending_approval','token_taken','sold','rejected','released')),
  created_at timestamptz not null default now()
);

create unique index amh_one_hold_per_plot on public.amh_bookings(plot_id) where status in ('pending_approval','token_taken','sold');
create index amh_bookings_by_salesperson on public.amh_bookings(salesperson, created_at desc);

create table public.amh_audit (
  id bigint generated always as identity primary key,
  actor uuid not null references public.amh_staff(user_id),
  plot_id text not null references public.amh_plots,
  booking_id uuid references public.amh_bookings,
  action text not null,
  before_value jsonb,
  after_value jsonb not null,
  note text,
  created_at timestamptz not null default now()
);

alter table public.amh_staff enable row level security;
alter table public.amh_plots enable row level security;
alter table public.amh_bookings enable row level security;
alter table public.amh_audit enable row level security;
revoke all on public.amh_staff, public.amh_plots, public.amh_bookings, public.amh_audit from public, anon, authenticated;
grant select on public.amh_staff, public.amh_plots, public.amh_bookings, public.amh_audit to authenticated;

create policy amh_own_profile on public.amh_staff for select to authenticated using (user_id = (select auth.uid()) and active);
create policy amh_staff_inventory on public.amh_plots for select to authenticated using (exists (select 1 from public.amh_staff));
create policy amh_own_or_admin_bookings on public.amh_bookings for select to authenticated using (
  exists (select 1 from public.amh_staff where role = 'admin' or user_id = salesperson)
);
create policy amh_admin_audit on public.amh_audit for select to authenticated using (
  exists (select 1 from public.amh_staff where role = 'admin')
);

-- The public wrapper uses the caller role. Only this private, guarded command may write.
create function amh_internal.booking(command text, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  plot public.amh_plots;
  prior public.amh_plots;
  booking public.amh_bookings;
  plot_key text := input->>'plot';
  request_key uuid;
  next_status text;
  action text := input->>'action';
  note text := nullif(btrim(input->>'reason'), '');
  new_area numeric := (input->>'area')::numeric;
  new_rate numeric := (input->>'rate')::numeric;
  paid_on date := (input->>'paidOn')::date;
  follow_up date := (input->>'due')::date;
  today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select role into actor_role from public.amh_staff where user_id = actor_id and active;
  if actor_role is null then raise exception 'An active staff account is required.'; end if;
  if command is null or command not in ('book','verify','transition') then raise exception 'Unknown booking command.'; end if;
  if command <> 'book' and actor_role <> 'admin' then raise exception 'Admin access is required.'; end if;

  if command = 'transition' then
    request_key := (input->>'booking')::uuid;
    select plot_id into plot_key from public.amh_bookings where id = request_key;
  elsif command = 'book' then
    request_key := (input->>'request')::uuid;
    if request_key is null then raise exception 'A request identifier is required.'; end if;
  end if;

  select * into plot from public.amh_plots where id = plot_key for update;
  if not found then raise exception 'This plot is not in the verified Sector 5 inventory.'; end if;

  if command = 'verify' then
    if plot.status not in ('unverified', 'available', 'unavailable') then
      raise exception 'Resolve the current booking before editing plot availability.';
    end if;
    prior := plot;
    if input->>'availability' = 'unavailable' then
      update public.amh_plots set status = 'unavailable' where id = plot_key returning * into plot;
    else
      if new_area is null or new_rate is null or new_area <= 0 or new_rate <= 0
        or new_area >= 100000000 or new_rate >= 100000000 or scale(new_area) > 2 or scale(new_rate) > 2 then
        raise exception 'Enter a positive verified area and a rate with up to two decimal places.';
      end if;
      if round(new_area * new_rate, 2) > 1000000000000 then
        raise exception 'The total price is outside the supported range.';
      end if;
      update public.amh_plots set area = new_area, rate = new_rate, status = 'available'
        where id = plot_key returning * into plot;
    end if;
    insert into public.amh_audit(actor,plot_id,action,before_value,after_value)
      values (actor_id,plot_key,'verify',to_jsonb(prior),to_jsonb(plot));
    return to_jsonb(plot);
  end if;

  if command = 'book' then
    select * into booking from public.amh_bookings where id = request_key;
    if found then
      if booking.salesperson = actor_id and booking.plot_id = plot_key then return to_jsonb(booking.id); end if;
      raise exception 'This request identifier was already used.';
    end if;
    if plot.status in ('unverified','unavailable') or plot.total is null then raise exception 'This plot is not ready to book.'; end if;
    if plot.status <> 'available' then raise exception 'This plot is no longer available.'; end if;
    if (input->>'expectedTotal')::numeric is distinct from plot.total then
      raise exception 'The price changed. Reopen the plot to review the new quote.';
    end if;
    if paid_on is null or not isfinite(paid_on) or paid_on > today or follow_up is null or not isfinite(follow_up) or follow_up < paid_on then
      raise exception 'Enter a valid payment date and follow-up date.';
    end if;
    if (input->>'token')::numeric is null or (input->>'token')::numeric <= 0
      or (input->>'token')::numeric > plot.total or scale((input->>'token')::numeric) > 2 then
      raise exception 'The token amount must be positive and no more than the quote, with up to two decimal places.';
    end if;
    insert into public.amh_bookings(id,plot_id,salesperson,customer,phone,token,due,paid_on,payment_ref,quoted_area,quoted_rate,quoted_total)
      values (request_key,plot_key,actor_id,btrim(input->>'customer'),btrim(input->>'phone'),(input->>'token')::numeric,
        follow_up,paid_on,btrim(input->>'paymentRef'),plot.area,plot.rate,plot.total);
    update public.amh_plots set status = 'pending_approval' where id = plot_key;
    insert into public.amh_audit(actor,plot_id,booking_id,action,before_value,after_value)
      values (actor_id,plot_key,request_key,'book',to_jsonb(plot.status),to_jsonb('pending_approval'::text));
    return to_jsonb(request_key);
  end if;

  select * into booking from public.amh_bookings where id = request_key for update;
  if action in ('reject','release','sell') and (note is null or length(note) > 500) then
    raise exception 'Enter a reason or agreement reference of up to 500 characters.';
  end if;
  next_status := case
    when action = 'approve' and booking.status = 'pending_approval' then 'token_taken'
    when action = 'reject' and booking.status = 'pending_approval' then 'rejected'
    when action = 'release' and booking.status = 'token_taken' then 'released'
    when action = 'sell' and booking.status = 'token_taken' then 'sold'
  end;
  if next_status is null or plot.status <> booking.status then
    raise exception 'The booking status changed. Refresh before trying again.';
  end if;
  update public.amh_bookings set status = next_status where id = request_key;
  update public.amh_plots set status = case when next_status in ('rejected','released') then 'available' else next_status end where id = plot_key;
  insert into public.amh_audit(actor,plot_id,booking_id,action,before_value,after_value,note)
    values (actor_id,plot_key,request_key,action,to_jsonb(booking.status),to_jsonb(next_status),note);
  return to_jsonb(next_status);
end;
$$;

create function public.amh_booking(command text, input jsonb) returns jsonb
language sql security invoker set search_path = '' as $$
  select amh_internal.booking(command, input);
$$;

revoke execute on function amh_internal.booking(text,jsonb), public.amh_booking(text,jsonb) from public, anon;
grant execute on function amh_internal.booking(text,jsonb), public.amh_booking(text,jsonb) to authenticated;

-- Workbook areas are candidates until verified by an admin.
insert into public.amh_plots(id,area) values
  ('5-4',3273),
  ('5-5',3864),
  ('5-7',2045),
  ('5-8',1786),
  ('5-27',1489),
  ('5-29',2015),
  ('5-31',2163),
  ('5-32',2157),
  ('5-33',2383),
  ('5-34',2464),
  ('5-35',2655),
  ('5-36',2887),
  ('5-37',3134),
  ('5-38',3545),
  ('5-39',1722),
  ('5-40',2238),
  ('5-41',3418),
  ('5-42',1454),
  ('5-46',1614),
  ('5-47',1049),
  ('5-48',1049),
  ('5-49',1049),
  ('5-53',2631),
  ('5-54',2902),
  ('5-55',2080),
  ('5-56',2630),
  ('5-58',2012),
  ('5-59',1843),
  ('5-60',1642),
  ('5-61',1459),
  ('5-65',1506),
  ('5-73',1356),
  ('5-88',1356),
  ('5-89',1356),
  ('5-96',3686),
  ('5-98',1636),
  ('5-101',2755),
  ('5-102',2259),
  ('5-103',1636),
  ('5-106',2045),
  ('5-114',2260),
  ('5-115',2260),
  ('5-158',2290),
  ('5-161',2167),
  ('5-162',2167),
  ('5-163',2167),
  ('5-164',2167),
  ('5-165',2167),
  ('5-166',2167),
  ('5-167',2167),
  ('5-168',2167),
  ('5-169',2167),
  ('5-170',2167),
  ('5-171',2167),
  ('5-173',2411),
  ('5-192',1404),
  ('5-193',2556),
  ('5-196',1636),
  ('5-197',1636),
  ('5-201',1636),
  ('5-202',1636),
  ('5-203',1636),
  ('5-204',2945),
  ('5-205',1821),
  ('5-206',1963),
  ('5-207',1885),
  ('5-208',1815),
  ('5-209',1661),
  ('5-214',1173),
  ('5-217',1022),
  ('5-237',2290),
  ('5-247',1079),
  ('5-258',1472),
  ('5-264',2290),
  ('5-265',2290),
  ('5-270',1472),
  ('5-271',1472),
  ('5-286',1472),
  ('5-287',1472),
  ('5-292',2290),
  ('5-293',2290),
  ('5-298',1472),
  ('5-299',1472),
  ('5-300',1079),
  ('5-314',1453),
  ('5-315',1453),
  ('5-320',2260),
  ('5-321',1581),
  ('5-328',1433),
  ('5-329',1433),
  ('5-330',955),
  ('5-336',2262),
  ('5-337',2262),
  ('5-338',1433),
  ('5-339',1433),
  ('5-346',1433),
  ('5-347',1647),
  ('5-355',2095),
  ('5-356',1586),
  ('5-357',1522),
  ('5-358',1278),
  ('5-359',1254),
  ('5-360',1179),
  ('5-361',1683),
  ('5-362',2092),
  ('5-363',1102),
  ('5-364',1102),
  ('5-365',1102),
  ('5-366',1550),
  ('5-370',1812),
  ('5-375',1472),
  ('5-376',1291),
  ('5-377',1291),
  ('5-378',1550),
  ('5-379',3653),
  ('5-380',3336),
  ('5-381',2761),
  ('5-382',1918),
  ('5-383',2419),
  ('5-384',1903),
  ('5-385',1453),
  ('5-386',2266),
  ('5-387',2274),
  ('5-388',1308),
  ('5-389',1308),
  ('5-390',1816),
  ('5-391',1537),
  ('5-392',2274),
  ('5-397',2274),
  ('5-398',1353),
  ('5-405',1497),
  ('5-406',2274),
  ('5-414',2244),
  ('5-415',1889),
  ('5-424',2227),
  ('5-425',1372),
  ('5-426',1372),
  ('5-427',1372),
  ('5-428',1372),
  ('5-429',1372),
  ('5-430',1372),
  ('5-432',1372),
  ('5-433',2360),
  ('5-434',1146),
  ('5-437',1146),
  ('5-439',1146),
  ('5-440',2115),
  ('5-446',1788),
  ('5-447',1001),
  ('5-450',1453),
  ('5-454',1453),
  ('5-455',2260),
  ('5-461',1162),
  ('5-467',1162),
  ('5-469',1162),
  ('5-470',1453),
  ('5-472',1533),
  ('5-473',1377),
  ('5-474',1481),
  ('5-475',1908),
  ('5-476',2690),
  ('5-477',1240),
  ('5-478',1395),
  ('5-479',1395),
  ('5-480',1550),
  ('5-481',1453),
  ('5-482',1162),
  ('5-488',2260),
  ('5-493',2260),
  ('5-494',1162),
  ('5-502',1162),
  ('5-503',1453),
  ('5-505',1162),
  ('5-510',2260),
  ('5-517',1472),
  ('5-527',1816),
  ('5-537',2179),
  ('5-538',2145),
  ('5-539',2145),
  ('5-542',2145),
  ('5-545',2145),
  ('5-548',2145),
  ('5-549',3237),
  ('5-551',1722),
  ('5-558',2368),
  ('5-579',1530),
  ('5-617',1870),
  ('5-643',2152),
  ('5-677',2152),
  ('5-678',2152),
  ('5-679',2152),
  ('5-680',2152),
  ('5-681',2152),
  ('5-683',2152),
  ('5-684',2152),
  ('5-685',2152),
  ('5-686',1734),
  ('5-708',1498),
  ('5-718',1498),
  ('5-719',1102),
  ('5-720',2290),
  ('5-728',2260),
  ('5-729',1453),
  ('5-746',1453),
  ('5-747',968),
  ('5-748',968),
  ('5-751',968),
  ('5-754',1372),
  ('5-756',1372),
  ('5-757',2260),
  ('5-764',2260),
  ('5-766',2260),
  ('5-767',2260),
  ('5-768',2260),
  ('5-772',2260),
  ('5-773',2260),
  ('5-774',2260),
  ('5-775',2260),
  ('5-776',4402),
  ('5-777',3502),
  ('5-778',1550),
  ('5-787',1463),
  ('5-792',1372),
  ('5-793',1372),
  ('5-796',1372),
  ('5-797',2026),
  ('5-800',2287),
  ('5-801',1463),
  ('5-802',1463),
  ('5-803',1463),
  ('5-804',1463),
  ('5-805',1395),
  ('5-808',4386),
  ('5-809',2690),
  ('5-810',2690),
  ('5-811',2690),
  ('5-812',2690),
  ('5-813',2690),
  ('5-814',2690),
  ('5-815',2690),
  ('5-816',2690),
  ('5-817',1444),
  ('5-823',1586),
  ('5-824',1726),
  ('5-825',2109),
  ('5-826',2553),
  ('5-827',2524),
  ('5-828',1793),
  ('5-829',1840),
  ('5-830',1636),
  ('5-831',1636),
  ('5-832',1636),
  ('5-834',2852),
  ('5-838',2285),
  ('5-839',1636),
  ('5-840',1636),
  ('5-844',1840),
  ('5-845',1362),
  ('5-846',1231),
  ('5-848',1301),
  ('5-849',1370),
  ('5-850',1438),
  ('5-851',1509),
  ('5-852',1577),
  ('5-853',1646),
  ('5-854',1716),
  ('5-855',1840),
  ('5-856',1840),
  ('5-857',2965),
  ('5-858',5285),
  ('5-861',1937),
  ('5-862',1937),
  ('5-863',1937),
  ('5-864',1937),
  ('5-865',1937),
  ('5-866',2368),
  ('5-867',2368),
  ('5-868',1937),
  ('5-869',1937),
  ('5-870',1937),
  ('5-871',1937),
  ('5-872',1937),
  ('5-873',3885),
  ('5-874',3885),
  ('5-875',1937),
  ('5-876',1937),
  ('5-877',1937),
  ('5-878',1937),
  ('5-879',1937),
  ('5-880',2368),
  ('5-881',2368),
  ('5-882',1937),
  ('5-883',1937),
  ('5-884',1937),
  ('5-885',1937),
  ('5-886',1937),
  ('5-887',4779),
  ('5-888',3670),
  ('5-889',2154),
  ('5-890',2164),
  ('5-891',2158),
  ('5-892',2252),
  ('5-893',2346),
  ('5-894',3196),
  ('5-896',3196),
  ('5-897',3196),
  ('5-898',3196),
  ('5-899',3196),
  ('5-900',3196),
  ('5-901',3196),
  ('5-902',3196),
  ('5-903',3196),
  ('5-904',3196),
  ('5-905',3211),
  ('5-906',null);
