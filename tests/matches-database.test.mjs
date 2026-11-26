import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {PGlite} from '@electric-sql/pglite';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
test('match database authorizes atomic saves and isolates teams',async t=>{
 const db=new PGlite();try{
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated,anon;`);
  for(const file of ['202611050001_club.sql','202611090002_matches.sql','202611090003_clear_attendance.sql'])await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec(`insert into auth.users values('${id(1)}'),('${id(2)}'),('${id(3)}'),('${id(4)}');insert into public.club_members values('${id(1)}','admin',true),('${id(2)}','coach',true),('${id(3)}','coach',true),('${id(4)}','coach',false);insert into public.teams values('${id(10)}','A'),('${id(20)}','B');insert into public.team_coaches values('${id(10)}','${id(2)}'),('${id(20)}','${id(3)}');insert into public.players(id,team_id,name,number) values('${id(100)}','${id(10)}','A',7),('${id(101)}','${id(10)}','A2',8),('${id(102)}','${id(10)}','Archivado nuevo',9),('${id(200)}','${id(20)}','B',7);insert into public.matches values('${id(2000)}','${id(20)}','2000-01-01','Rival B',60,'home',true);`);
  async function user(n){await db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id(n)}',false);`)}
  async function save({team=10,match=1000,duration=60,players=[{player_id:id(100),minutes:60},{player_id:id(101),minutes:null}],date='2000-01-01',played=true,opponent='Rival'}={}){
   return db.query(`select public.save_match($1::uuid,$2::uuid,$3::date,$4,$5::integer,$6,$7::boolean,$8::jsonb) as id`,[id(team),id(match),date,opponent,duration,'home',played,JSON.stringify(players)]);
  }
  async function saveCaptain({ team = 10, match = 1000, captain = id(101), updateCaptain = true, opponent = 'Rival', players = [{ player_id: id(100), minutes: 50 }, { player_id: id(101), minutes: null }] } = {}) {
   const result = await db.query(`select public.save_match_with_captain($1,$2,'2000-01-01',$3,60,'home',true,$4,$5,$6) as saved`, [id(team), id(match), opponent, JSON.stringify(players), captain, updateCaptain]);
   return result.rows[0].saved;
  }
  await t.test('coach saves a match and retrying its stable ID does not duplicate rows',async()=>{await user(2);await save();await save();assert.equal((await db.query('select * from public.matches')).rows.length,1);assert.equal((await db.query('select * from public.match_players')).rows.length,2);assert.equal((await db.query(`select minutes from public.match_players where player_id='${id(101)}'`)).rows[0].minutes,null)});
  await t.test('other-team writes, IDs and players are rejected and previous data remains',async()=>{await user(2);await assert.rejects(save({team:20}),/Equipo no autorizado/);await assert.rejects(save({match:2000}),/Partido no autorizado/);await assert.rejects(save({opponent:'Changed',players:[{player_id:id(200),minutes:10}]}),/Jugador ajeno/);assert.equal((await db.query('select opponent from public.matches')).rows[0].opponent,'Rival');assert.equal((await db.query('select * from public.match_players')).rows.length,2)});
  await t.test('duration, duplicate call-ups and future played games are validated server-side',async()=>{await user(2);await assert.rejects(save({duration:30}),/minutos superan/);await assert.rejects(save({players:[{player_id:id(100),minutes:1},{player_id:id(100),minutes:2}]}),/duplicados/);const future=(await db.query(`select ((now() at time zone 'Atlantic/Canary')::date+1)::text as day`)).rows[0].day;await assert.rejects(save({date:future}),/futuro/);assert.equal((await db.query('select duration from public.matches')).rows[0].duration,60)});
  await t.test('direct writes cannot bypass the atomic function or its minute limit',async()=>{await user(2);await assert.rejects(db.exec('update public.match_players set minutes=200'),/permission denied/);await assert.rejects(db.exec('delete from public.matches'),/permission denied/);await assert.rejects(db.exec(`insert into public.matches values('${id(3000)}','${id(10)}','2000-01-01','Bypass',60,'home',true)`),/permission denied/)});
  await t.test('existing archived participants retain history but new archived call-ups are refused',async()=>{await user(2);await db.exec(`update public.players set archived_at=now() where id in ('${id(100)}','${id(102)}')`);await save({players:[{player_id:id(100),minutes:50},{player_id:id(101),minutes:0}]});await assert.rejects(save({players:[{player_id:id(102),minutes:0}]}),/archivado/);assert.equal((await db.query(`select minutes from public.match_players where player_id='${id(100)}'`)).rows[0].minutes,50)});
  await t.test('another coach sees only their own matches, disabled and anonymous accounts cannot use the RPC',async()=>{await user(3);assert.equal((await db.query('select * from public.matches')).rows.length,1);assert.equal((await db.query('select * from public.match_players')).rows.length,0);await user(4);assert.equal((await db.query('select * from public.matches')).rows.length,0);await assert.rejects(save(),/Equipo no autorizado/);await db.exec('reset role;set role anon');await assert.rejects(save(),/permission denied/)});
  await t.test('migration keeps previous matches and allows assigning, changing and clearing one captain on a saved match', async () => {
   await db.exec('reset role');
   const migration = readFileSync(new URL('../supabase/migrations/202611260001_match_captains.sql', import.meta.url), 'utf8');
   await db.exec(migration);
   await user(2);
   assert.deepEqual((await db.query('select minutes, is_captain from public.match_players order by player_id')).rows,
    [{ minutes: 50, is_captain: false }, { minutes: 0, is_captain: false }]);
   assert.deepEqual(await saveCaptain(), { id: id(1000), captain_id: id(101) });
   assert.deepEqual(await saveCaptain(), { id: id(1000), captain_id: id(101) });
   await db.exec('reset role');
   await assert.rejects(db.query('update public.match_players set is_captain=true where match_id=$1', [id(1000)]), /match_players_one_captain/);
   await db.exec(migration);
   await user(2);
   assert.equal((await db.query('select player_id from public.match_players where is_captain')).rows[0].player_id, id(101));
   assert.equal((await saveCaptain({ captain: id(100) })).captain_id, id(100));
   assert.equal((await saveCaptain({ captain: null })).captain_id, null);
  });
  await t.test('legacy and unrelated edits keep a retained captain and removal clears the role', async () => {
   await user(2);
   await saveCaptain();
   await save({ players: [{ player_id: id(100), minutes: 60 }, { player_id: id(101), minutes: 0 }] });
   assert.equal((await saveCaptain({ captain: null, updateCaptain: false })).captain_id, id(101));
   await save({ players: [{ player_id: id(100), minutes: 60 }] });
   assert.equal((await db.query('select player_id from public.match_players where is_captain')).rows.length, 0);
  });
  await t.test('captain validation and permissions roll back the match and call-up together', async () => {
   await user(2);
   await saveCaptain();
   await assert.rejects(saveCaptain({ captain: id(200), opponent: 'No guardar', players: [{ player_id: id(100), minutes: 0 }] }), /capitán debe estar entre los convocados/);
   assert.equal((await db.query('select opponent from public.matches')).rows[0].opponent, 'Rival');
   assert.equal((await db.query('select player_id from public.match_players where is_captain')).rows[0].player_id, id(101));
   await assert.rejects(db.exec('update public.match_players set is_captain=false'), /permission denied/);
   await assert.rejects(saveCaptain({ team: 20 }), /Equipo no autorizado/);
   await assert.rejects(saveCaptain({ match: 2000 }), /Partido no autorizado/);
   await user(4);
   await assert.rejects(saveCaptain(), /Equipo no autorizado/);
   await db.exec('reset role;set role anon');
   await assert.rejects(saveCaptain(), /permission denied/);
  });
 }finally{await db.close()}
});
