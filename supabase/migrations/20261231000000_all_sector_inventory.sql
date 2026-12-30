-- Office inventory covers every sector; plots book by their sector-prefixed identity.
alter table public.amh_plots drop constraint amh_plots_id_check;
alter table public.amh_plots add constraint amh_plots_id_check check (id ~ '^[1-5]-[0-9]+$');

-- Workbook areas stay candidates until an administrator verifies them.
insert into public.amh_plots(id,area) values
  ('1-32',1550),
  ('1-93',1995),
  ('1-101',1511),
  ('1-102',1995),
  ('1-107',1894),
  ('1-108',1595),
  ('1-112',1595),
  ('1-113',1595),
  ('1-142',1792),
  ('1-143',2252),
  ('1-144',1858),
  ('1-156',1463),
  ('2-20',2027),
  ('2-111',1646),
  ('2-157',1970),
  ('2-160',1762),
  ('2-167',1656),
  ('2-168',1656),
  ('2-169',1656),
  ('2-172',1656),
  ('3-81',1874),
  ('3-82',1902),
  ('3-83',2005),
  ('3-84',2553),
  ('3-85',3202),
  ('3-86',1433),
  ('3-130',1304),
  ('4-1',3386),
  ('4-36',1427),
  ('4-367',1372),
  ('4-447',1851),
  ('4-448',1745),
  ('4-460',1376),
  ('4-466',2116),
  ('4-468',2494),
  ('4-483',1697),
  ('4-507',4335),
  ('4-508',1715),
  ('4-534',1323),
  ('4-536',2494),
  ('4-538',2682),
  ('4-544',1565),
  ('4-555',4484),
  ('4-557',3845),
  ('4-558',3536),
  ('4-559',3396),
  ('4-560',5076);

-- All-sector office inventory: booking is sector-neutral.
create or replace function amh_internal.booking(command text, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  plot public.amh_plots;
  prior public.amh_plots;
  booking public.amh_bookings;
  prior_booking public.amh_bookings;
  plot_key text := input->>'plot';
  request_key uuid;
  next_status text;
  action text := input->>'action';
  note text := nullif(btrim(input->>'reason'), '');
  new_area numeric := (input->>'area')::numeric;
  new_rate numeric := (input->>'rate')::numeric;
  paid_on date := (input->>'paidOn')::date;
  follow_up date := (input->>'due')::date;
  edit_paid_on date := paid_on;
  edit_due date := follow_up;
  today date := (now() at time zone 'Asia/Kolkata')::date;
  new_facing text := nullif(lower(btrim(coalesce(input->>'facing', ''))), '');
  new_road_width numeric := (input->>'roadWidthFt')::numeric;
  new_corner boolean := nullif(input->>'corner', '')::boolean;
  new_park boolean := nullif(input->>'parkFacing', '')::boolean;
  receipt text := nullif(btrim(coalesce(input->>'receipt', '')), '');
  refund text := input->>'refund';
begin
  select role into actor_role from public.amh_staff where user_id = actor_id and active;
  if actor_role is null then raise exception 'An active staff account is required.'; end if;
  if command is null or command not in ('book','verify','transition','edit') then raise exception 'Unknown booking command.'; end if;
  if (command = 'verify' or command = 'edit' or (command = 'transition' and action <> 'withdraw')) and actor_role <> 'admin' then
    raise exception 'Admin access is required.';
  end if;

  if command = 'transition' or command = 'edit' then
    request_key := (input->>'booking')::uuid;
    select plot_id into plot_key from public.amh_bookings where id = request_key;
  elsif command = 'book' then
    request_key := (input->>'request')::uuid;
    if request_key is null then raise exception 'A request identifier is required.'; end if;
  end if;

  select * into plot from public.amh_plots where id = plot_key for update;
  if not found then raise exception 'This plot is not in the verified office inventory.'; end if;

  if command = 'verify' then
    if plot.status not in ('unverified', 'available', 'unavailable') then
      raise exception 'Resolve the current booking before editing plot availability.';
    end if;
    if new_facing is not null and new_facing not in ('north','south','east','west') then
      raise exception 'Choose a facing direction from north, south, east or west, or leave it unverified.';
    end if;
    if new_road_width is not null and (new_road_width <= 0 or new_road_width >= 10000 or scale(new_road_width) > 2) then
      raise exception 'Enter an adjoining road width in feet with up to two decimal places, or leave it unverified.';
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
      update public.amh_plots set area = new_area, rate = new_rate, status = 'available',
        facing = case when input ? 'facing' then new_facing else plot.facing end,
        road_width_ft = case when input ? 'roadWidthFt' then new_road_width else plot.road_width_ft end,
        corner = case when input ? 'corner' then new_corner else plot.corner end,
        park_facing = case when input ? 'parkFacing' then new_park else plot.park_facing end
        where id = plot_key returning * into plot;
    end if;
    insert into public.amh_audit(actor,plot_id,action,before_value,after_value)
      values (actor_id,plot_key,'verify',to_jsonb(prior),to_jsonb(plot));
    return to_jsonb(plot);
  end if;

  if command = 'edit' then
    select * into booking from public.amh_bookings where id = request_key for update;
    if not found then raise exception 'This request does not exist.'; end if;
    if input ? 'customer' and (btrim(input->>'customer') = '' or length(input->>'customer') > 160) then
      raise exception 'Enter the customer name of up to 160 characters.';
    end if;
    if input ? 'phone' and (length(input->>'phone') > 40 or length(regexp_replace(input->>'phone', '[^0-9]', '', 'g')) not between 7 and 15) then
      raise exception 'Enter a phone number with 7 to 15 digits.';
    end if;
    if input ? 'token' and ((input->>'token')::numeric is null or (input->>'token')::numeric <= 0
      or (input->>'token')::numeric > booking.quoted_total or scale((input->>'token')::numeric) > 2) then
      raise exception 'The token amount must be positive and no more than the quote, with up to two decimal places.';
    end if;
    if input ? 'paidOn' and (edit_paid_on is null or not isfinite(edit_paid_on) or edit_paid_on > today) then
      raise exception 'Enter a valid payment date.';
    end if;
    if input ? 'due' and (edit_due is null or not isfinite(edit_due)) then
      raise exception 'Enter a valid follow-up date.';
    end if;
    if (input ? 'paidOn' or input ? 'due') and coalesce(edit_due, booking.due) < coalesce(case when input ? 'paidOn' then edit_paid_on end, booking.paid_on) then
      raise exception 'The follow-up date must be on or after the payment date.';
    end if;
    if input ? 'paymentRef' and (btrim(input->>'paymentRef') = '' or length(input->>'paymentRef') > 160) then
      raise exception 'Enter a payment reference of up to 160 characters.';
    end if;
    if not (input ? 'customer' or input ? 'phone' or input ? 'token' or input ? 'paidOn' or input ? 'due' or input ? 'paymentRef') then
      raise exception 'Choose at least one detail to correct.';
    end if;
    prior_booking := booking;
    update public.amh_bookings as ab set
      customer = case when input ? 'customer' then btrim(input->>'customer') else ab.customer end,
      phone = case when input ? 'phone' then btrim(input->>'phone') else ab.phone end,
      token = case when input ? 'token' then (input->>'token')::numeric else ab.token end,
      paid_on = case when input ? 'paidOn' then edit_paid_on else ab.paid_on end,
      due = case when input ? 'due' then edit_due else ab.due end,
      payment_ref = case when input ? 'paymentRef' then btrim(input->>'paymentRef') else ab.payment_ref end
      where id = request_key returning * into booking;
    insert into public.amh_audit(actor,plot_id,booking_id,action,before_value,after_value)
      values (actor_id,plot_key,request_key,'edit',to_jsonb(prior_booking),to_jsonb(booking));
    return to_jsonb(booking);
  end if;

  if command = 'book' then
    select * into booking from public.amh_bookings where id = request_key;
    if found then
      if booking.salesperson = actor_id and booking.plot_id = plot_key then return to_jsonb(booking.id); end if;
      raise exception 'This request identifier was already used.';
    end if;
    if receipt is not null and (length(receipt) > 300 or receipt not like 'receipts/' || actor_id::text || '/%') then
      raise exception 'Attach the receipt image from your own receipts folder.';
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
    insert into public.amh_bookings(id,plot_id,salesperson,customer,phone,token,due,paid_on,payment_ref,quoted_area,quoted_rate,quoted_total,receipt_path)
      values (request_key,plot_key,actor_id,btrim(input->>'customer'),btrim(input->>'phone'),(input->>'token')::numeric,
        follow_up,paid_on,btrim(input->>'paymentRef'),plot.area,plot.rate,plot.total,receipt);
    update public.amh_plots set status = 'pending_approval' where id = plot_key;
    insert into public.amh_audit(actor,plot_id,booking_id,action,before_value,after_value)
      values (actor_id,plot_key,request_key,'book',to_jsonb(plot.status),to_jsonb('pending_approval'::text));
    return to_jsonb(request_key);
  end if;

  select * into booking from public.amh_bookings where id = request_key for update;
  if not found then raise exception 'This request does not exist.'; end if;
  if action = 'withdraw' and booking.salesperson <> actor_id then
    raise exception 'Only the requesting salesperson can withdraw this request.';
  end if;
  if action in ('reject','sell','reverse') and (note is null or length(note) > 500) then
    raise exception 'Enter a reason or agreement reference of up to 500 characters.';
  end if;
  if action = 'release' then
    if note is null or length(note) > 500 then raise exception 'Enter a release reason of up to 500 characters.'; end if;
    if refund is null or refund not in ('Refunded','Pending','Not refunded') then raise exception 'Record the refund outcome before releasing the plot.'; end if;
    note := note || ' — refund: ' || refund;
  end if;
  next_status := case
    when action = 'approve' and booking.status = 'pending_approval' then 'token_taken'
    when action = 'reject' and booking.status = 'pending_approval' then 'rejected'
    when action = 'withdraw' and booking.status = 'pending_approval' then 'released'
    when action = 'release' and booking.status = 'token_taken' then 'released'
    when action = 'reverse' and booking.status = 'sold' then 'released'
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