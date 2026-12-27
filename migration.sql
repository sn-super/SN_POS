begin;
create schema if not exists mart;
create table if not exists mart.devices(
 device uuid primary key, register text unique not null, seen timestamptz not null default now(),
 waiting integer not null default 0, revoked boolean not null default false
);
create table if not exists mart.events(
 seq bigint generated always as identity primary key,
 id uuid unique not null, device uuid not null references mart.devices,
 payload jsonb not null, uploaded_at timestamptz not null default now()
);
alter table mart.events enable row level security;
alter table mart.devices enable row level security;
create or replace function public.register_sync(terminal uuid,label text,enrolling boolean,batch jsonb,after_seq bigint,waiting integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item jsonb;
begin
 -- Serialize cursor assignment and commits so readers cannot skip uncommitted rows.
 perform pg_advisory_xact_lock(7200541);
 if enrolling then
   insert into mart.devices(device,register) values(terminal,label) on conflict(device) do nothing;
 end if;
 update mart.devices d set seen=now(),waiting=register_sync.waiting where d.device=terminal and d.register=label and not d.revoked;
 if not found then raise exception 'Device revoked or unknown'; end if;
 for item in select value from jsonb_array_elements(batch) loop
   if (item->>'device')::uuid is distinct from terminal or item->>'register' is distinct from label then raise exception 'Wrong register';end if;
   insert into mart.events(id,device,payload) values((item->>'id')::uuid,terminal,item) on conflict(id) do nothing;
   if found and item->>'type'='revoke' then
     update mart.devices set revoked=true where device=(item->'data'->>'device')::uuid;
   end if;
 end loop;
 return jsonb_build_object('devices',(select jsonb_agg(d) from mart.devices d),
 'changes',coalesce((select jsonb_agg(c order by c.seq) from
 (select seq,payload from mart.events where seq>after_seq order by seq limit 200)c),'[]'::jsonb));
end $$;
revoke all on function public.register_sync(uuid,text,boolean,jsonb,bigint,integer) from public, anon, authenticated;
grant execute on function public.register_sync(uuid,text,boolean,jsonb,bigint,integer) to service_role;
commit;
