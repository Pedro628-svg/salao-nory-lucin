import { minutesBetween, overlapMinutes } from "./metrics.js";

/**
 * Meta de metros no período = minutos disponíveis (já líquidos, ex.: após intervalo) × m/min × máquinas.
 * Igual à planilha: tempo_disponível_min × velocidade × nº máquinas.
 */
export function metaMetrosPeriodo(minutosPeriodo, metrosPorMinuto, maquinasEquiv) {
  const min = Number(minutosPeriodo);
  const v = Number(metrosPorMinuto);
  const m = Number(maquinasEquiv);
  if (!Number.isFinite(min) || min <= 0) return null;
  if (!Number.isFinite(v) || v <= 0) return null;
  if (!Number.isFinite(m) || m <= 0) return null;
  return min * v * m;
}

function duracaoTotalLog(log, asOfIso) {
  if (log.ended_at) {
    if (log.duration_minutes != null && log.duration_minutes > 0) return log.duration_minutes;
    return minutesBetween(log.started_at, log.ended_at);
  }
  return minutesBetween(log.started_at, asOfIso);
}

/** Metros do lote repartidos pela fração do tempo do lote que cai no intervalo do relatório. */
export function metrosReaisProrataNoPeriodo(log, fromIso, toIso, asOfIso) {
  const overlap = overlapMinutes(log.started_at, log.ended_at, fromIso, toIso, asOfIso);
  if (overlap <= 0) return 0;
  const total = duracaoTotalLog(log, asOfIso);
  if (!total || total <= 0) return 0;
  const frac = Math.min(1, overlap / total);
  return Number(log.metros) * frac;
}

/** Minutos "trabalhando" por setor, por operador, dentro do período. */
export function trabalhandoMinutosPorOperadorSetor(sessionRows, fromIso, toIso, asOfIso) {
  const out = {};
  for (const r of sessionRows) {
    if (r.situation !== "trabalhando") continue;
    const m = overlapMinutes(r.started_at, r.ended_at, fromIso, toIso, asOfIso);
    if (m <= 0) continue;
    const oid = r.operator_id;
    const sid = r.sector_id;
    if (!out[oid]) out[oid] = {};
    out[oid][sid] = (out[oid][sid] || 0) + m;
  }
  return out;
}

export function sectorTemParametrosMetros(sec) {
  const v = sec?.prod_metros_por_minuto;
  const m = sec?.prod_maquinas_equiv;
  return (
    v != null &&
    m != null &&
    Number.isFinite(Number(v)) &&
    Number.isFinite(Number(m)) &&
    Number(v) > 0 &&
    Number(m) > 0
  );
}

/**
 * Setor usado na fórmula da meta: cadastro explícito, senão o setor com mais tempo "trabalhando" e parâmetros válidos.
 */
export function resolverSetorMetaMetros(operatorRow, trabalhandoBySector, sectorsById) {
  const pid = operatorRow.produtividade_setor_id;
  if (pid) {
    const s = sectorsById[pid];
    if (s && sectorTemParametrosMetros(s)) return { sectorId: pid, sector: s };
  }
  let bestSid = null;
  let bestMin = 0;
  const byS = trabalhandoBySector[operatorRow.id] || {};
  for (const sid of Object.keys(byS)) {
    const id = Number(sid);
    const sec = sectorsById[id];
    if (!sec || !sectorTemParametrosMetros(sec)) continue;
    const t = byS[sid];
    if (t > bestMin) {
      bestMin = t;
      bestSid = id;
    }
  }
  if (bestSid != null) return { sectorId: bestSid, sector: sectorsById[bestSid] };
  return { sectorId: null, sector: null };
}
