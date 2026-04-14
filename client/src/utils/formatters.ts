/** Formata minutos para exibição legível: "3h 25min" ou "25 min" */
export function fmtMin(m: number): string {
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const min = Math.round(m % 60);
  return `${h}h ${min}min`;
}

/** Formata ratio (0–1) como porcentagem: "85.3%" ou "—" */
export function fmtPct(v: number | null): string {
  if (v == null || Number.isNaN(v)) return "—";
  return `${(v * 100).toFixed(1)}%`;
}

/** Formata metros com 2 casas: "123.45 m" ou "—" */
export function fmtMetros(v: number | null): string {
  if (v == null || Number.isNaN(v)) return "—";
  return `${Math.round(v * 100) / 100} m`;
}

/** Formata ISO para data/hora curta pt-BR */
export function fmtDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

/** Converte string com vírgula decimal para number */
export function parseLocaleNumber(raw: string): number {
  return Number(raw.trim().replace(",", "."));
}

/** Minutos úteis = total - parado sem serviço */
export function eficienciaUtilMin(totalMin: number, stoppedNoServiceMin: number): number {
  return Math.max(0, totalMin - stoppedNoServiceMin);
}

/** Formata elapsed time (H:MM:SS) a partir de ISO start */
export function formatElapsedSince(isoStart: string): string {
  const t0 = new Date(isoStart).getTime();
  if (!Number.isFinite(t0)) return "—";
  let ms = Date.now() - t0;
  if (ms < 0) ms = 0;
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}
