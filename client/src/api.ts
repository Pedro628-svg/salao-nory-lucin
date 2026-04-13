const base = "";

export const STORAGE_OP_TOKEN = "producao_op_jwt";
export const STORAGE_ADMIN_TOKEN = "producao_admin_jwt";

export function getOperatorToken(): string | null {
  return sessionStorage.getItem(STORAGE_OP_TOKEN);
}

export function setOperatorToken(t: string) {
  sessionStorage.setItem(STORAGE_OP_TOKEN, t);
}

export function clearOperatorToken() {
  sessionStorage.removeItem(STORAGE_OP_TOKEN);
}

export function getAdminToken(): string | null {
  return sessionStorage.getItem(STORAGE_ADMIN_TOKEN);
}

export function setAdminToken(t: string) {
  sessionStorage.setItem(STORAGE_ADMIN_TOKEN, t);
}

export function clearAdminToken() {
  sessionStorage.removeItem(STORAGE_ADMIN_TOKEN);
}

async function parseJson(r: Response): Promise<{ error?: string } & Record<string, unknown>> {
  try {
    return await r.json();
  } catch {
    return {};
  }
}

export type Operator = {
  id: number;
  name: string;
  /** Cadastro em minutos líquidos/dia (quando definido). Só em login e /api/me. */
  minutos_disponiveis_dia?: number | null;
  /** Minutos/dia usados na carga (igual à gestão). Só em login e /api/me. */
  minutos_carga_dia?: number;
};

export type AdminOperator = Operator & {
  tempo_disponivel: number;
  hasPin: boolean;
  minutos_disponiveis_dia?: number | null;
  produtividade_setor_id?: number | null;
  produtividade_setor_name?: string | null;
};

export type AdminSector = Sector & {
  prod_metros_por_minuto: number | null;
  prod_maquinas_equiv: number | null;
};
export type Sector = { id: number; name: string };
export type CatalogItem = { id: number; name: string };
export type AdminCatalogKind = "platforms" | "machines" | "occurrences";

export type Situation = "trabalhando" | "parado" | "deslocado";
export type StopReason = "falta_servico" | "problema";

export type Session = {
  id: number;
  operator_id: number;
  sector_id: number;
  situation: Situation;
  stop_reason: StopReason | null;
  destination_sector_id: number | null;
  started_at: string;
  ended_at: string | null;
  duration_minutes: number | null;
  operator_name?: string;
  sector_name?: string;
  destination_name?: string | null;
  /** Minutos da sessão dentro do intervalo pedido (relatórios). */
  minutes?: number;
  /** Sessão aberta: minutos desde o início (só /api/status). */
  minutesOpenSoFar?: number;
};

export type ProductionLog = {
  id: number;
  operator_id: number;
  sector_id: number;
  lote: string;
  metros: number;
  paineis: number;
  platform_id: number | null;
  machine_id: number | null;
  conserto: number;
  occurrence_reason_id: number | null;
  occurrence_note: string | null;
  started_at: string;
  ended_at: string | null;
  duration_minutes: number | null;
  operator_name?: string;
  sector_name?: string;
  platform_name?: string | null;
  machine_name?: string | null;
  occurrence_reason_name?: string | null;
  minutes?: number;
};

export async function loginOperator(
  operatorId: number,
  pin: string
): Promise<{ token: string; operator: Operator }> {
  const r = await fetch(`${base}/api/auth/operator`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorId, pin }),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha no login");
  return data as { token: string; operator: Operator };
}

export async function loginAdmin(password: string): Promise<{ token: string }> {
  const r = await fetch(`${base}/api/auth/admin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha no login");
  return data as { token: string };
}

export async function fetchOperators(): Promise<Operator[]> {
  const r = await fetch(`${base}/api/operators`);
  if (!r.ok) throw new Error("Falha ao carregar operadores");
  return r.json();
}

export async function fetchAdminOperators(): Promise<AdminOperator[]> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/admin/operators`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar operadores");
  return data as unknown as AdminOperator[];
}

export async function createAdminOperator(body: {
  name: string;
  pin: string;
  minutos_disponiveis_dia: number;
  produtividade_setor_id?: number | null;
}): Promise<AdminOperator> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/operators`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao criar operador");
  return data as AdminOperator;
}

export async function updateAdminOperator(
  id: number,
  body: Partial<{
    name: string;
    pin: string;
    minutos_disponiveis_dia: number;
    produtividade_setor_id: number | null;
  }>
): Promise<AdminOperator> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/operators/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao atualizar");
  return data as AdminOperator;
}

export async function deleteAdminOperator(id: number): Promise<void> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/operators/${id}`, {
    method: "DELETE",
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao excluir");
}

export type AdminStatusRow = {
  operator: {
    id: number;
    name: string;
    tempo_disponivel: number;
    minutos_disponiveis_dia?: number | null;
    minutos_carga_dia?: number;
  };
  current: Session | null;
};

export async function fetchAdminStatus(): Promise<AdminStatusRow[]> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/status`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar estado em tempo real");
  return data as unknown as AdminStatusRow[];
}

export async function fetchAdminSessions(
  from: string,
  to: string,
  operatorId: number
): Promise<Session[]> {
  const t = getAdminToken();
  const q = new URLSearchParams({ from, to, operatorId: String(operatorId) });
  const r = await fetch(`${base}/api/sessions?${q}`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar sessões");
  return data as unknown as Session[];
}

export async function fetchSectors(): Promise<Sector[]> {
  const r = await fetch(`${base}/api/sectors`);
  if (!r.ok) throw new Error("Falha ao carregar setores");
  return r.json();
}

export async function fetchAdminSectors(): Promise<AdminSector[]> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/admin/sectors`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar setores");
  return data as unknown as AdminSector[];
}

export async function updateAdminSector(
  id: number,
  body: Partial<{ prod_metros_por_minuto: number | null; prod_maquinas_equiv: number | null }>
): Promise<AdminSector> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/admin/sectors/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao atualizar setor");
  return data as AdminSector;
}

export async function fetchMe(): Promise<{
  operator: Operator;
  current: Session | null;
  /** Lotes em aberto (vários em paralelo). */
  openProductionLogs?: ProductionLog[];
  /** Último lote aberto; manter para compatibilidade. */
  currentProduction?: ProductionLog | null;
}> {
  const t = getOperatorToken();
  const r = await fetch(`${base}/api/me`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar seu status");
  return data as {
    operator: Operator;
    current: Session | null;
    openProductionLogs?: ProductionLog[];
    currentProduction?: ProductionLog | null;
  };
}

export async function fetchCatalogs(): Promise<{
  platforms: CatalogItem[];
  machines: CatalogItem[];
  occurrences: CatalogItem[];
}> {
  const t = getOperatorToken();
  const r = await fetch(`${base}/api/catalogs`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar catálogos");
  return data as { platforms: CatalogItem[]; machines: CatalogItem[]; occurrences: CatalogItem[] };
}

export async function fetchAdminCatalogs(): Promise<{
  platforms: CatalogItem[];
  machines: CatalogItem[];
  occurrences: CatalogItem[];
}> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/admin/catalogs`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar catálogos");
  return data as { platforms: CatalogItem[]; machines: CatalogItem[]; occurrences: CatalogItem[] };
}

export async function createAdminCatalogItem(
  kind: AdminCatalogKind,
  name: string
): Promise<CatalogItem> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/admin/catalogs/${kind}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify({ name }),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao criar item");
  return data as CatalogItem;
}

export async function updateAdminCatalogItem(
  kind: AdminCatalogKind,
  id: number,
  name: string
): Promise<CatalogItem> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/admin/catalogs/${kind}/${id}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify({ name }),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao atualizar item");
  return data as CatalogItem;
}

export async function deleteAdminCatalogItem(
  kind: AdminCatalogKind,
  id: number
): Promise<void> {
  const t = getAdminToken();
  const r = await fetch(`${base}/api/admin/catalogs/${kind}/${id}`, {
    method: "DELETE",
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao excluir item");
}

export async function startProductionLog(body: {
  sectorId: number;
  lote: string;
  metros: number;
  paineis: number;
  machineId: number;
  platformId?: number;
  conserto?: boolean;
  occurrenceReasonId?: number;
  occurrenceNote?: string;
}): Promise<{ log: ProductionLog; sessionAutoStarted?: boolean }> {
  const t = getOperatorToken();
  const r = await fetch(`${base}/api/production/start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Erro ao iniciar lote");
  return data as { log: ProductionLog; sessionAutoStarted?: boolean };
}

export async function endProductionLog(logId: number): Promise<{ log: ProductionLog }> {
  const t = getOperatorToken();
  const r = await fetch(`${base}/api/production/end`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify({ logId }),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Erro ao finalizar lote");
  return data as { log: ProductionLog };
}

export async function fetchProductionLogs(
  from: string,
  to: string,
  operatorId?: number
): Promise<ProductionLog[]> {
  const t = getAdminToken();
  const q = new URLSearchParams({ from, to });
  if (operatorId) q.set("operatorId", String(operatorId));
  const r = await fetch(`${base}/api/production/logs?${q}`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha ao carregar ficha de produção");
  return data as unknown as ProductionLog[];
}

export async function startActivity(body: {
  sectorId: number;
  situation: Situation;
  stopReason?: StopReason;
  destinationSectorId?: number;
}): Promise<{ closedPreviousId: number | null; session: Session }> {
  const t = getOperatorToken();
  const r = await fetch(`${base}/api/activity/start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Erro ao iniciar");
  return data as { closedPreviousId: number | null; session: Session };
}

export async function endActivity(): Promise<{ session: Session }> {
  const t = getOperatorToken();
  const r = await fetch(`${base}/api/activity/end`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(t ? { Authorization: `Bearer ${t}` } : {}),
    },
    body: JSON.stringify({}),
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Erro ao finalizar");
  return data as { session: Session };
}

export type ReportSummary = {
  from: string;
  to: string;
  operators: {
    operator: Operator;
    productive: number;
    stoppedNoService: number;
    stoppedProblem: number;
    stoppedOther: number;
    travel: number;
    total: number;
    tempo_disponivel_h_dia: number;
    minutos_disponiveis_dia_cadastro?: number | null;
    minutos_disponiveis_por_dia?: number;
    minutos_disponiveis_periodo: number;
    eficiencia_carga_percent: number;
    productivity: number | null;
    realEfficiency: number | null;
    /** Meta em metros = min. disponíveis (período) × m/min × máquinas (setor). */
    metros_meta_periodo: number | null;
    metros_reais_periodo: number;
    produtividade_metros_percent: number | null;
    produtividade_metros_setor_id: number | null;
    produtividade_metros_setor_nome: string | null;
  }[];
  sectors: {
    sector: Sector;
    productive: number;
    stoppedNoService: number;
    stoppedProblem: number;
    stoppedOther: number;
    travel: number;
    total: number;
    productivity: number | null;
  }[];
};

export async function fetchReportSummary(
  from: string,
  to: string
): Promise<ReportSummary> {
  const t = getAdminToken();
  const q = new URLSearchParams({ from, to });
  const r = await fetch(`${base}/api/reports/summary?${q}`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha no relatório");
  return data as ReportSummary;
}

export type DashboardData = {
  from: string;
  to: string;
  ranking: {
    operator: Operator;
    productiveMinutes: number;
    productivity: number | null;
    realEfficiency: number | null;
    totalMinutes: number;
    tempo_disponivel_h_dia: number;
    /** Minutos disponíveis no período (min/dia cadastro × dias do intervalo). */
    minutos_disponiveis_periodo: number;
    eficiencia_carga_percent: number;
  }[];
  bottleneckSectors: {
    sector: Sector;
    stopRatio: number;
    travelRatio: number;
    productiveRatio: number;
    totalMinutes: number;
  }[];
  stoppedAlerts: {
    operator: Operator;
    since: string;
    minutesSoFar: number;
    reason: StopReason | null;
    sector: string;
  }[];
};

export async function fetchDashboard(
  from?: string,
  to?: string
): Promise<DashboardData> {
  const t = getAdminToken();
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  const r = await fetch(`${base}/api/dashboard?${q}`, {
    headers: t ? { Authorization: `Bearer ${t}` } : {},
  });
  const data = await parseJson(r);
  if (!r.ok) throw new Error((data.error as string) || "Falha no dashboard");
  return data as DashboardData;
}
