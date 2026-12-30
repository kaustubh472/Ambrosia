-- Open booking: anyone with the site link can place a booking request.
-- The request lands as 'pending_approval' for administrators to approve.
create or replace function public.amh_public_book(input json)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plot_id text := trim(coalesce(input->>'plot_id',''));
  v_customer text := trim(coalesce(input->>'customer',''));
  v_phone text := trim(coalesce(input->>'phone',''));
  v_rate numeric := nullif(trim(coalesce(input->>'rate','')),'')::numeric;
  v_token numeric := nullif(trim(coalesce(input->>'token','')),'')::numeric;
  v_row public.amh_plots;
  v_area numeric;
  v_status text;
begin
  if v_plot_id !~ '^[1-5]-[0-9]+$' then
    return json_build_object('error','Choose a valid plot.');
  end if;
  if v_customer = '' or length(v_customer) > 160 then
    return json_build_object('error','Enter the customer name.');
  end if;
  if length(regexp_replace(v_phone,'[^0-9]','','g')) not between 7 and 15 then
    return json_build_object('error','Enter a phone number with 7 to 15 digits.');
  end if;
  if v_rate is null or v_rate <= 0 then
    return json_build_object('error','Enter a rate per sq ft above zero.');
  end if;
  if v_token is null or v_token <= 0 then
    return json_build_object('error','Enter a token amount above zero.');
  end if;

  select * into v_row from public.amh_plots where id = v_plot_id for update;
  v_status := coalesce(v_row.status,'unverified');
  if v_status in ('pending_approval','token_taken','sold') then
    return json_build_object('error','This plot is no longer available.');
  end if;
  if v_status = 'unavailable' then
    return json_build_object('error','This plot is marked unavailable for booking.');
  end if;

  if v_row.id is not null and v_row.area is not null and v_row.rate is not null then
    -- Administrator-verified price wins over any offered rate.
    v_area := v_row.area;
    v_rate := v_row.rate;
  elsif v_row.id is not null then
    if v_row.area is null or v_row.area <= 0 then
      return json_build_object('error','This plot needs a verified area before booking.');
    end if;
    v_area := v_row.area;
  else
    v_area := nullif(trim(coalesce(input->>'area','')),'')::numeric;
    if v_area is null or v_area <= 0 then
      return json_build_object('error','This outline has no area on record yet. Ask the team to set its area first.');
    end if;
  end if;
  if v_token > v_area * v_rate then
    return json_build_object('error','Enter a token amount up to ' || to_char(v_area * v_rate,'FM999,999,999') || ' INR.');
  end if;

  if v_row.id is null then
    insert into public.amh_plots (id, area, rate, status)
    values (v_plot_id, v_area, v_rate, 'pending_approval');
  else
    update public.amh_plots set status = 'pending_approval', rate = v_rate where id = v_plot_id;
  end if;

  insert into public.amh_bookings (plot_id, salesperson, customer, phone, token, due, paid_on, payment_ref, quoted_area, quoted_rate, quoted_total, status)
  values (v_plot_id, null, v_customer, v_phone, v_token, current_date + 7, current_date, coalesce(nullif(trim(coalesce(input->>'payment_ref','')),''),'Web booking'), v_area, v_rate, v_area * v_rate, 'pending_approval');

  return json_build_object('ok', true, 'status', 'pending_approval');
end;
$$;
grant execute on function public.amh_public_book(json) to anon, authenticated;

-- Plot availability is public information (booked or not); customer details stay staff-only.
drop policy if exists "public read plots" on public.amh_plots;
create policy "public read plots" on public.amh_plots for select using (true);

-- Admin-set dimensions are shown to visitors; customer details stay private.
drop policy if exists "public read dimensions" on public.amh_dimensions;
create policy "public read dimensions" on public.amh_dimensions for select using (true);
