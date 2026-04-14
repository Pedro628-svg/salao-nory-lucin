import type { Session } from "../api";

export const CHART_COLORS = ["#22c55e", "#eab308", "#ef4444", "#a78bfa", "#38bdf8"];

/** Cor de eficiência: vermelho <70%, laranja <90%, verde ≥90% */
export function corEficiencia(pct: number): string {
  if (pct < 70) return "#f87171";
  if (pct < 90) return "#fb923c";
  return "#4ade80";
}

/** Label de cor para badges: "danger" | "warning" | "success" */
export function badgeEficiencia(pct: number): "danger" | "warning" | "success" {
  if (pct < 70) return "danger";
  if (pct < 90) return "warning";
  return "success";
}

/** Traduz situação da sessão para português legível */
export function situacaoPt(s: Session): string {
  if (s.situation === "trabalhando") return "Trabalhando";
  if (s.situation === "deslocado") {
    return s.destination_name ? `Deslocado → ${s.destination_name}` : "Deslocado";
  }
  if (s.situation === "parado") {
    return s.stop_reason === "falta_servico" ? "Parado (sem serviço)" : "Parado (problema)";
  }
  return s.situation;
}

/** Classe CSS para pill de situação */
export function situacaoClass(situation: string | null): string {
  switch (situation) {
    case "trabalhando": return "status-pill work";
    case "parado": return "status-pill stop";
    case "deslocado": return "status-pill move";
    default: return "status-pill idle";
  }
}
