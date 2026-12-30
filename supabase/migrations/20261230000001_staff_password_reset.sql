-- Staff administration through a guarded server function; the browser never sees privileged keys.
create or replace function public.amh_staff_admin(command text, input jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  staff_id uuid;
  email text := nullif(btrim(lower(coalesce(input->>'email', ''))), '');
  password text := coalesce(input->>'password', '');
  create_role text := input->>'role';
  new_role text := input->>'newRole';
  new_active boolean;
begin
  select role into actor_role from public.amh_staff where user_id = actor_id and active;
  if actor_role is null then raise exception 'An active staff account is required.'; end if;
  if actor_role <> 'admin' then raise exception 'Admin access is required.'; end if;
  if command is null or command not in ('list','create','set_role','set_active','reset_password') then raise exception 'Unknown staff command.'; end if;

  if command = 'list' then
    return coalesce(jsonb_agg(jsonb_build_object(
      'user_id', s.user_id, 'email', u.email, 'role', s.role, 'active', s.active) order by u.email), '[]'::jsonb)
    from public.amh_staff s join auth.users u on u.id = s.user_id;
  end if;

  if command = 'create' then
    if email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'Enter a valid office email address.'; end if;
    if length(password) < 8 or length(password) > 72 then raise exception 'Set a password of 8 to 72 characters.'; end if;
    if create_role not in ('admin','sales') then raise exception 'Choose the administrator or salesperson role.'; end if;
    staff_id := gen_random_uuid();
    begin
      insert into auth.users (id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
        created_at, updated_at, confirmation_token, recovery_token, email_change, email_change_token_new)
      values (staff_id, 'authenticated', 'authenticated', email, extensions.crypt(password, extensions.gen_salt('bf', 10)),
        now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb,
        now(), now(), '', '', '', '');
      insert into auth.identities (user_id, provider_id, identity_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (staff_id, 'email', staff_id::text,
        jsonb_build_object('sub', staff_id::text, 'email', email, 'email_verified', true),
        'email', now(), now(), now());
    exception when unique_violation then
      raise exception 'That office email already has an account.';
    end;
    insert into public.amh_staff (user_id, role) values (staff_id, create_role);
    return jsonb_build_object('user_id', staff_id, 'email', email, 'role', create_role, 'active', true);
  end if;

  staff_id := (input->>'user')::uuid;
  if staff_id is null then raise exception 'Choose the staff account to update.'; end if;

  if command = 'set_role' then
    if new_role not in ('admin','sales') then raise exception 'Choose the administrator or salesperson role.'; end if;
    if staff_id = actor_id and new_role <> 'admin' then raise exception 'Ask another administrator to change your role.'; end if;
    update public.amh_staff set role = new_role where user_id = staff_id;
    return jsonb_build_object('user_id', staff_id, 'role', new_role);
  end if;

  if command = 'reset_password' then
    if length(password) < 8 or length(password) > 72 then raise exception 'Set a password of 8 to 72 characters.'; end if;
    update auth.users set encrypted_password = extensions.crypt(password, extensions.gen_salt('bf', 10)),
      updated_at = now() where id = staff_id;
    if not found then raise exception 'That staff account does not exist.'; end if;
    return jsonb_build_object('user_id', staff_id, 'password_reset', true);
  end if;

  new_active := coalesce(input->>'active', 'true') = 'true';
  if staff_id = actor_id and not new_active then raise exception 'Ask another administrator to disable your account.'; end if;
  update public.amh_staff set active = new_active where user_id = staff_id;
  return jsonb_build_object('user_id', staff_id, 'active', new_active);
end;
$$;

revoke execute on function public.amh_staff_admin(text,jsonb) from public, anon;
grant execute on function public.amh_staff_admin(text,jsonb) to authenticated;