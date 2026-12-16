export type StorageUsage = {
  databaseBytes: number; filesBytes: number;
  databaseLimitMB: number; filesLimitMB: number;
};

export function usageLevel(bytes: number, limitMB: number) {
  const ratio = bytes / (limitMB * 1_000_000);
  return {
    percent: Math.floor(ratio * 100),
    warning: ratio >= 1 ? 'Límite de referencia alcanzado' : ratio >= 0.9 ? 'Queda un 10 % o menos' : ratio >= 0.8 ? 'Queda un 20 % o menos' : '',
  };
}
