import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { dateKey } from '../domain';
import { DateField } from './DateField';
import type { Player } from '../domain';
import { newMatchId, validateMatch } from '../matches';
import type { Match, MatchDraft } from '../matches';

export function MatchEditor({ match, initialDate, roster, busy, onSave, onClose, readOnly = false }: {
  readOnly?: boolean; match?: Match; initialDate?: string; roster: Player[]; busy: boolean; onSave: (match: Match) => Promise<void>; onClose: () => void;
}) {
  const [draft, setDraft] = useState<MatchDraft>(() => match ? { ...match, duration: String(match.duration), players: Object.fromEntries(match.players.map(item => [item.playerId, item.minutes === null ? '' : String(item.minutes)])) }
    : { id: newMatchId(), date: initialDate ?? dateKey(new Date()), opponent: '', duration: '60', venue: 'home', played: false, players: {}, captainId: null });
  const [error, setError] = useState('');
  const [selectingCaptain, setSelectingCaptain] = useState(false);
  const locked = busy || readOnly;
  const candidates = roster.filter(player => !player.archivedAt || match?.players.some(entry => entry.playerId === player.id));
  const calledPlayers = candidates.filter(player => Object.hasOwn(draft.players, player.id));
  const captain = calledPlayers.find(player => player.id === draft.captainId);
  function toggle(playerId: string) {
    setDraft(current => {
      const players = { ...current.players };
      if (Object.hasOwn(players, playerId)) {
        delete players[playerId];
        return { ...current, players, captainId: current.captainId === playerId ? null : current.captainId };
      }
      return { ...current, players: { ...players, [playerId]: '' } };
    });
  }
  function selectCaptain(captainId: string | null) {
    setDraft(current => ({ ...current, captainId }));
    setSelectingCaptain(false);
  }
  async function save() {
    if (locked) return;
    try { setError(''); await onSave(validateMatch(draft, roster, match, dateKey(new Date()))); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar el partido.'); }
  }
  return <Modal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
    <View style={s.overlay}><View style={s.card}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Text style={s.title}>{readOnly ? 'Consultar partido' : match ? 'Editar partido' : 'Crear partido'}</Text>
      <Text style={s.label}>Rival</Text><TextInput accessibilityLabel="Rival" style={s.input} value={draft.opponent} onChangeText={opponent => setDraft({ ...draft, opponent })} maxLength={100} editable={!locked} />
      <View style={s.fields}><View style={s.field}><Text style={s.label}>Fecha</Text><DateField label="Fecha del partido" value={draft.date} onChange={date => setDraft(current => ({ ...current, date }))} disabled={locked} /></View><View style={s.field}><Text style={s.label}>Duración (min)</Text><TextInput accessibilityLabel="Duración del partido" style={s.input} value={draft.duration} onChangeText={duration => setDraft({ ...draft, duration })} keyboardType="number-pad" maxLength={3} editable={!locked} /></View></View>
      <View style={s.fields}>{([{ value: 'home', label: 'Local' }, { value: 'away', label: 'Visitante' }] as const).map(item => <Pressable key={item.value} accessibilityRole="radio" accessibilityLabel={item.label} accessibilityState={{ checked: draft.venue === item.value }} style={s.secondary} disabled={locked} onPress={() => setDraft({ ...draft, venue: item.value })}><Text style={s.blue}>{draft.venue === item.value ? '● ' : '○ '}{item.label}</Text></Pressable>)}</View>
      <Pressable accessibilityRole="checkbox" accessibilityLabel="Partido disputado" accessibilityState={{ checked: draft.played }} style={s.secondary} disabled={locked} onPress={() => setDraft({ ...draft, played: !draft.played })}><Text style={s.blue}>{draft.played ? '☑' : '☐'} Partido disputado</Text></Pressable>
      <Text style={s.text}>{readOnly ? 'El equipo está archivado. Solo puedes consultar el partido.' : 'Selecciona los convocados. Los minutos se contabilizan al marcar el partido como disputado. Un campo vacío queda pendiente; 0 indica que no jugó.'}</Text>
      <Text style={s.subtitle}>Convocatoria · {Object.keys(draft.players).length} jugadores</Text>
      <View style={s.player}>
        <Text style={s.label}>Capitán</Text>
        {readOnly ? <Text style={s.text}>{captain ? `#${captain.number} ${captain.name}` : 'Sin anotar'}</Text> : <>
          <Pressable accessibilityRole="button" accessibilityLabel={captain ? `Cambiar capitán, ${captain.name}` : 'Elegir capitán'} accessibilityState={{ expanded: selectingCaptain && calledPlayers.length > 0 }} style={s.secondary} disabled={locked || calledPlayers.length === 0} onPress={() => setSelectingCaptain(value => !value)}>
            <Text style={s.blue}>{captain ? `#${captain.number} ${captain.name}` : 'Elegir capitán'}</Text>
          </Pressable>
          {calledPlayers.length === 0 && <Text style={s.small}>Convoca al menos a un jugador para elegir capitán.</Text>}
          {selectingCaptain && calledPlayers.length > 0 && <View accessibilityRole="radiogroup" accessibilityLabel="Capitán entre los convocados">
            {[{ id: null, label: 'Sin anotar' }, ...calledPlayers.map(player => ({ id: player.id, label: `#${player.number} ${player.name}` }))].map(option => (
              <Pressable key={option.id ?? 'none'} accessibilityRole="radio" accessibilityState={{ checked: draft.captainId === option.id }} style={s.playerToggle} disabled={locked} onPress={() => selectCaptain(option.id)}>
                <Text style={s.blue}>{draft.captainId === option.id ? '● ' : '○ '}{option.label}</Text>
              </Pressable>
            ))}
          </View>}
        </>}
      </View>
      {candidates.length === 0 && <Text style={s.text}>Añade jugadores a la plantilla antes de preparar la convocatoria.</Text>}
      {candidates.map(player => {
        const selected = Object.hasOwn(draft.players, player.id);
        return <View key={player.id} style={s.player}>
          <Pressable accessibilityRole="checkbox" accessibilityLabel={`Convocar a ${player.name}`} accessibilityState={{ checked: selected, disabled: !!player.archivedAt || locked }} style={s.playerToggle} disabled={locked || !!player.archivedAt} onPress={() => toggle(player.id)}><Text style={s.blue}>{selected ? '☑' : '☐'} #{player.number} {player.name}</Text></Pressable>
          {!!player.archivedAt && <Text style={s.small}>Archivado · se conserva su participación</Text>}
          {selected && <><Text style={s.small}>Minutos {draft.played ? '(vacío = pendiente)' : '(se conservan, aún no cuentan)'}</Text><TextInput accessibilityLabel={`Minutos de ${player.name}`} style={s.input} value={draft.players[player.id]} onChangeText={minutes => setDraft({ ...draft, players: { ...draft.players, [player.id]: minutes } })} placeholder="Pendiente" keyboardType="number-pad" maxLength={3} editable={!locked && draft.played} /></>}
        </View>;
      })}
      {!!error && <Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      {!readOnly && <Pressable accessibilityRole="button" disabled={locked} style={s.primary} onPress={() => void save()}><Text style={s.white}>{busy ? 'Guardando…' : 'Guardar partido'}</Text></Pressable>}
      <Pressable accessibilityRole="button" disabled={busy} style={s.secondary} onPress={onClose}><Text style={s.blue}>{readOnly ? 'Cerrar partido' : 'Cancelar'}</Text></Pressable>
    </ScrollView></View></View>
  </Modal>;
}
const s = StyleSheet.create({ overlay: { flex: 1, padding: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#10151D99' }, card: { maxHeight: '94%', width: '100%', maxWidth: 640, backgroundColor: '#FFF', borderRadius: 16, overflow: 'hidden' }, content: { padding: 20, gap: 12 }, title: { fontSize: 22, color: '#17212D', fontWeight: '700' }, subtitle: { fontSize: 16, color: '#17212D', fontWeight: '700' }, label: { color: '#4F6880', fontSize: 13, marginBottom: 4 }, input: { minHeight: 48, borderWidth: 1, borderColor: '#DAE2EB', borderRadius: 8, padding: 10, color: '#17212D', fontSize: 14 }, fields: { flexDirection: 'row', gap: 10 }, field: { flex: 1 }, secondary: { minHeight: 44, padding: 10, borderWidth: 1, borderColor: '#DAE2EB', borderRadius: 8, justifyContent: 'center', alignItems: 'center' }, primary: { minHeight: 48, backgroundColor: '#176BA0', borderRadius: 8, alignItems: 'center', justifyContent: 'center', padding: 12 }, blue: { color: '#176BA0', fontSize: 13, fontWeight: '600' }, white: { color: '#FFF', fontWeight: '700' }, player: { borderWidth: 1, borderColor: '#DFE5EC', borderRadius: 10, padding: 12, gap: 8 }, playerToggle: { minHeight: 44, justifyContent: 'center' }, text: { color: '#5D6D7E', fontSize: 13, lineHeight: 20 }, small: { color: '#718096', fontSize: 11, lineHeight: 17 }, error: { color: '#A52D38', fontSize: 13, lineHeight: 20 } });
