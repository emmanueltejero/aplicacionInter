import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { usageLevel } from '../storageUsage';
import type { StorageUsage } from '../storageUsage';
import { trainingStyles as s } from './trainingStyles';

const setup = 'https://github.com/emmanueltejero/aplicacionInter/blob/main/supabase/migrations/202611270001_club_storage.sql';

function Meter({ label, bytes, limit }: { label: string; bytes: number; limit: number }) {
  const { percent, warning } = usageLevel(bytes, limit);
  const color = percent >= 90 ? '#A52D38' : warning ? '#855A0D' : '#176BA0';
  return <View style={{ gap: 5 }}>
    <Text style={s.label}>{label} · {(bytes / 1e6).toFixed(2).replace('.', ',')} de {limit} MB ({percent} %)</Text>
    <View style={{ backgroundColor: '#DEE8F1', borderRadius: 4, overflow: 'hidden' }}>
      <View style={{ height: 8, width: `${Math.min(100, percent)}%`, backgroundColor: color }} />
    </View>
    {!!warning && <Text accessibilityRole="alert" style={{ color }}>{warning}</Text>}
  </View>;
}

export function StoragePanel({ load }: { load: () => Promise<StorageUsage> }) {
  const [usage, setUsage] = useState<StorageUsage>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    load().then(data => { if (active) setUsage(data); })
      .catch(cause => { if (active) setError(cause.message === 'setup' ? 'setup' : 'error'); });
    return () => { active = false; };
  }, [load, attempt]);
  return <View style={s.card}>
    <Text style={s.subtitle}>Almacenamiento del proyecto</Text>
    {usage ? <>
      <Meter label="Base de datos" bytes={usage.databaseBytes} limit={usage.databaseLimitMB} />
      <Meter label="Archivos" bytes={usage.filesBytes} limit={usage.filesLimitMB} />
      <Text style={s.small}>Límites de referencia configurados por el club. Comprueba las cuotas contratadas en Supabase.</Text>
    </> : error === 'setup' ? <>
      <Text style={s.text}>Para activar el medidor, ejecuta el SQL de almacenamiento en Supabase.</Text>
      <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(setup).catch(() => setError('error')); }}>
        <Text style={s.blue}>Abrir SQL de almacenamiento</Text>
      </Pressable>
    </> : error ? <Text accessibilityRole="alert" style={s.error}>No se pudo consultar el almacenamiento.</Text>
      : <Text style={s.text}>Consultando el espacio utilizado…</Text>}
    {(!!usage || !!error) && <Pressable accessibilityRole="button" style={s.secondary}
      onPress={() => { setUsage(undefined); setError(''); setAttempt(value => value + 1); }}>
      <Text style={s.blue}>Actualizar consumo</Text>
    </Pressable>}
  </View>;
}
