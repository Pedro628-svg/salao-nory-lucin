/** Duração em minutos entre duas ISO strings */
export function minutesBetween(isoStart, isoEnd) {
  const a = new Date(isoStart).getTime();
  const b = new Date(isoEnd).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return (b - a) / 60000;
}

export function nowIso() {
  return new Date().toISOString();
}

/** Minutos da sessão que caem dentro de [fromIso, toIso] (fim aberto usa asOfIso). */
export function overlapMinutes(startedAt, endedAt, fromIso, toIso, asOfIso) {
  const end = endedAt || asOfIso;
  const a = Math.max(new Date(startedAt).getTime(), new Date(fromIso).getTime());
  const b = Math.min(new Date(end).getTime(), new Date(toIso).getTime());
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return (b - a) / 60000;
}

/**
 * Agrega sessões fechadas + opcionalmente sessão aberta até `asOf`.
 * situation: trabalhando | parado | deslocado
 * stop_reason: falta_servico | problema (só parado)
 */
export function classifySession(s) {
  const productive = s.situation === "trabalhando" ? s.minutes : 0;
  const stoppedNoPenalty =
    s.situation === "parado" && s.stop_reason === "falta_servico" ? s.minutes : 0;
  const stoppedProblem =
    s.situation === "parado" && s.stop_reason === "problema" ? s.minutes : 0;
  const travel = s.situation === "deslocado" ? s.minutes : 0;
  const stoppedOther =
    s.situation === "parado" && s.stop_reason !== "falta_servico" && s.stop_reason !== "problema"
      ? s.minutes
      : 0;

  return {
    productive,
    stoppedNoPenalty,
    stoppedProblem,
    stoppedOther,
    travel,
    total: s.minutes,
  };
}

export function productivityRatio(productiveMinutes, totalMinutes) {
  if (!totalMinutes || totalMinutes <= 0) return null;
  return productiveMinutes / totalMinutes;
}

/** Eficiência real = produtivo / (total - sem serviço) */
export function realEfficiencyRatio(productiveMinutes, totalMinutes, noServiceMinutes) {
  const denom = totalMinutes - noServiceMinutes;
  if (!denom || denom <= 0) return null;
  return productiveMinutes / denom;
}
