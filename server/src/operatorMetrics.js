/** Dias corridos entre início e fim do período (mínimo 1). */
export function periodDaysInclusive(fromIso, toIso) {
  const a = new Date(fromIso).getTime();
  const b = new Date(toIso).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 1;
  const days = Math.ceil(Math.abs(b - a) / 86400000) || 1;
  return Math.max(1, days);
}

/**
 * Minutos de carga por dia: se `minutos_disponiveis_dia` estiver preenchido (>0), usa-o;
 * senão deriva do legado tempo_disponivel (horas) × 60.
 */
export function minutosDisponiveisPorDiaEfetivo(minutosCadastroDia, tempoDisponivelHorasDia) {
  const mc = minutosCadastroDia;
  if (mc != null && mc !== undefined) {
    const n = Number(mc);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const h = Number(tempoDisponivelHorasDia) > 0 ? Number(tempoDisponivelHorasDia) : 8;
  return h * 60;
}

/** Minutos disponíveis no período só a partir de horas/dia (sem override em minutos). */
export function minutosDisponiveisPeriodo(tempoDisponivelHorasDia, fromIso, toIso) {
  const perDay = minutosDisponiveisPorDiaEfetivo(null, tempoDisponivelHorasDia);
  const dias = periodDaysInclusive(fromIso, toIso);
  return perDay * dias;
}

/**
 * Carga do operador no intervalo (cadastro: minutos/dia; legado: deriva de tempo_disponivel).
 */
export function cargaOperadorNoPeriodo(op, fromIso, toIso) {
  const porDia = minutosDisponiveisPorDiaEfetivo(
    op.minutos_disponiveis_dia,
    op.tempo_disponivel ?? 8
  );
  const dias = periodDaysInclusive(fromIso, toIso);
  const periodo = porDia * dias;
  return {
    minutos_disponiveis_por_dia: Math.round(porDia * 10) / 10,
    minutos_disponiveis_periodo: Math.round(periodo * 10) / 10,
  };
}

export function eficienciaVsCargaOperador(productiveMinutesInPeriod, op, fromIso, toIso) {
  const { minutos_disponiveis_periodo } = cargaOperadorNoPeriodo(op, fromIso, toIso);
  if (minutos_disponiveis_periodo <= 0) return 0;
  return Number(((productiveMinutesInPeriod / minutos_disponiveis_periodo) * 100).toFixed(2));
}

/**
 * @deprecated usar eficienciaVsCargaOperador com objeto operador quando possível
 */
export function eficienciaVsCargaHoraria(
  productiveMinutesInPeriod,
  tempoDisponivelHorasDia,
  fromIso,
  toIso
) {
  const disp = minutosDisponiveisPeriodo(tempoDisponivelHorasDia, fromIso, toIso);
  if (disp <= 0) return 0;
  return Number(((productiveMinutesInPeriod / disp) * 100).toFixed(2));
}
