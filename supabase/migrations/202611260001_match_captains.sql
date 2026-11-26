-- The captain is one member of the call-up. Existing call-ups start without a captain.
begin;
alter table public.match_players add column if not exists is_captain boolean not null default false;
create unique index if not exists match_players_one_captain on public.match_players(match_id) where is_captain;

-- Keep the previous API for older clients. Updating a retained call-up preserves its captain.
create or replace function public.save_match(
  p_team uuid, p_match uuid, p_date date, p_opponent text, p_duration integer,
  p_venue text, p_played boolean, p_players jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare existing_team uuid;
begin
  if not public.can_access_team(p_team) then raise exception 'Equipo no autorizado' using errcode='42501'; end if;
  perform 1 from public.teams where id=p_team for update;
  if p_match is null or p_date is null or p_opponent is null or char_length(trim(p_opponent)) not between 1 and 100
    or p_duration is null or p_duration not between 1 and 240 or p_venue is null or p_venue not in ('home','away')
    or p_played is null or p_players is null or jsonb_typeof(p_players) <> 'array' then
    raise exception 'Datos del partido no válidos' using errcode='22023';
  end if;
  if p_played and p_date > (now() at time zone 'Atlantic/Canary')::date then
    raise exception 'Un partido futuro no puede marcarse como disputado' using errcode='22023';
  end if;
  if jsonb_array_length(p_players)>100 then raise exception 'Demasiados convocados' using errcode='22023'; end if;
  select team_id into existing_team from public.matches where id=p_match for update;
  if found and existing_team<>p_team then raise exception 'Partido no autorizado' using errcode='42501'; end if;
  if (select count(*)<>count(distinct player_id) from jsonb_to_recordset(p_players) as x(player_id uuid, minutes integer)) then
    raise exception 'Hay convocados duplicados o sin identificar' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_to_recordset(p_players) as x(player_id uuid,minutes integer)
    where x.minutes<0 or x.minutes>p_duration) then
    raise exception 'Los minutos superan la duración o son negativos' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_to_recordset(p_players) as x(player_id uuid, minutes integer)
    left join public.players pl on pl.id=x.player_id and pl.team_id=p_team
    where pl.id is null or (pl.archived_at is not null and not exists(
      select 1 from public.match_players old where old.match_id=p_match and old.player_id=x.player_id and old.team_id=p_team
    ))) then
    raise exception 'Jugador ajeno al equipo o archivado sin participación previa' using errcode='42501';
  end if;
  insert into public.matches(id,team_id,match_date,opponent,duration,venue,played)
    values(p_match,p_team,p_date,trim(p_opponent),p_duration,p_venue,p_played)
    on conflict(id) do update set match_date=excluded.match_date,opponent=excluded.opponent,
      duration=excluded.duration,venue=excluded.venue,played=excluded.played;
  delete from public.match_players mp where mp.match_id=p_match and mp.team_id=p_team
    and not exists(select 1 from jsonb_to_recordset(p_players) as x(player_id uuid) where x.player_id=mp.player_id);
  insert into public.match_players as mp(match_id,team_id,player_id,minutes)
    select p_match,p_team,x.player_id,x.minutes from jsonb_to_recordset(p_players) as x(player_id uuid,minutes integer)
    on conflict(match_id,player_id) do update set minutes=excluded.minutes
    where mp.minutes is distinct from excluded.minutes;
  return p_match;
end $$;

-- Reuse the validated save and its team lock. A rejected captain rolls back the entire save.
create or replace function public.save_match_with_captain(
  p_team uuid, p_match uuid, p_date date, p_opponent text, p_duration integer,
  p_venue text, p_played boolean, p_players jsonb, p_captain uuid, p_update_captain boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare current_captain uuid;
begin
  perform public.save_match(p_team,p_match,p_date,p_opponent,p_duration,p_venue,p_played,p_players);
  select player_id into current_captain from public.match_players
    where match_id=p_match and team_id=p_team and is_captain;

  if p_update_captain and p_captain is distinct from current_captain then
    if p_captain is not null and not exists(
      select 1 from public.match_players where match_id=p_match and team_id=p_team and player_id=p_captain
    ) then
      raise exception 'El capitán debe estar entre los convocados del partido' using errcode='22023';
    end if;
    update public.match_players set is_captain=false
      where match_id=p_match and team_id=p_team and player_id=current_captain;
    update public.match_players set is_captain=true
      where match_id=p_match and team_id=p_team and player_id=p_captain;
    current_captain := p_captain;
  end if;
  return jsonb_build_object('id',p_match,'captain_id',current_captain);
end $$;
revoke all on function public.save_match_with_captain(uuid,uuid,date,text,integer,text,boolean,jsonb,uuid,boolean) from public,anon,authenticated;
grant execute on function public.save_match_with_captain(uuid,uuid,date,text,integer,text,boolean,jsonb,uuid,boolean) to authenticated;
commit;
