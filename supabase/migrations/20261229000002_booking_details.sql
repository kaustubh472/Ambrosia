-- Booking and verification now carry receipt images and verified plot details.
create or replace function amh_internal.booking(command text, input jsonb) returns jsonb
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
  new_facing text := nullif(lower(btrim(coalesce(input->>'facing', ''))), '');
  new_road_width numeric := (input->>'roadWidthFt')::numeric;
  new_corner boolean := nullif(input->>'corner', '')::boolean;
  new_park boolean := nullif(input->>'parkFacing', '')::boolean;
  receipt text := nullif(btrim(coalesce(input->>'receipt', '')), '');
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