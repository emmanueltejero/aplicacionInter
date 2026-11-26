import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Match } from '../matches';
import { parseMatches } from '../matches';

export interface MatchesRepository { load(teamId: string): Promise<Match[]>; save(teamId: string, match: Match, updateCaptain: boolean): Promise<Match>; }
export class MatchesSetupRequired extends Error {
  constructor() { super('Falta activar las tablas de partidos en Supabase.'); this.name = 'MatchesSetupRequired'; }
}
export const demoMatchesRepository: MatchesRepository = {
  async load(teamId) {
    if (teamId !== 'demo-team') throw new Error('Equipo no disponible.');
    return parseMatches(await AsyncStorage.getItem('@inter-playa-honda/demo-matches/v1'));
  },
  async save(teamId, match, updateCaptain) {
    const matches = await this.load(teamId);
    const previous = matches.find(item => item.id === match.id);
    const captainId = updateCaptain ? match.captainId : previous?.captainId ?? null;
    const saved = { ...match, captainId: match.players.some(entry => entry.playerId === captainId) ? captainId : null };
    const next = previous ? matches.map(item => item.id === match.id ? saved : item) : [...matches, saved];
    await AsyncStorage.setItem('@inter-playa-honda/demo-matches/v1', JSON.stringify(next));
    return saved;
  },
};
function check(error: { code?: string } | null) {
  if (error?.code === '55000') throw new Error('El equipo está archivado. Un administrador debe restaurarlo para modificar sus datos.');
  if (error && ['PGRST205', 'PGRST202', '42P01', '42883'].includes(error.code ?? '')) throw new MatchesSetupRequired();
  if (error?.code === '22023') throw new Error('Revisa la fecha, la duración, los minutos y la elección de capitán.');
  if (error) throw new Error('No se pudo guardar o consultar el partido. Revisa la conexión y tus permisos.');
}
type RemoteMatch = { id: string; match_date: string; opponent: string; duration: number; venue: 'home' | 'away'; played: boolean; match_players: { player_id: string; minutes: number | null; is_captain?: boolean }[] };
export function remoteMatchesRepository(client: SupabaseClient): MatchesRepository {
  return {
    async load(teamId) {
      const matches: Match[] = [];
      let includeCaptain = true;
      const loadPage = (offset: number) => client.from('matches')
        .select(`id,match_date,opponent,duration,venue,played,match_players(player_id,minutes${includeCaptain ? ',is_captain' : ''})`)
        .eq('team_id', teamId).order('match_date', { ascending: false }).order('id').range(offset, offset + 499);
      for (let offset = 0; ; offset += 500) {
        let result = await loadPage(offset);
        if (offset === 0 && result.error?.code === '42703') {
          includeCaptain = false;
          result = await loadPage(offset);
        }
        check(result.error);
        const rows = (result.data ?? []) as unknown as RemoteMatch[];
        matches.push(...rows.map(row => ({ id: row.id, date: row.match_date, opponent: row.opponent, duration: row.duration, venue: row.venue, played: row.played,
          players: row.match_players.map(item => ({ playerId: item.player_id, minutes: item.minutes })),
          captainId: row.match_players.find(item => item.is_captain)?.player_id ?? null })));
        if (rows.length < 500) return matches;
      }
    },
    async save(teamId, match, updateCaptain) {
      const details = { p_team: teamId, p_match: match.id, p_date: match.date,
        p_opponent: match.opponent, p_duration: match.duration, p_venue: match.venue, p_played: match.played,
        p_players: match.players.map(entry => ({ player_id: entry.playerId, minutes: entry.minutes })) };
      const result = await client.rpc('save_match_with_captain', { ...details, p_captain: match.captainId, p_update_captain: updateCaptain });
      if (result.error?.code === 'PGRST202' || result.error?.code === '42883') {
        if (updateCaptain) throw new Error('Para guardar el capitán, un administrador debe activar la migración 202611260001_match_captains.sql en Supabase.');
        const legacy = await client.rpc('save_match', details);
        check(legacy.error);
        if (legacy.data !== match.id) throw new Error('No se pudo confirmar el guardado del partido.');
        return match;
      }
      check(result.error);
      if (result.data?.id !== match.id) throw new Error('No se pudo confirmar el guardado del partido.');
      return { ...match, captainId: result.data.captain_id };
    },
  };
}
