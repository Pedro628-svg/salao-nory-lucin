import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import * as XLSX from "xlsx";
import {
  clearAdminToken,
  createAdminCatalogItem,
  createAdminOperator,
  deleteAdminCatalogItem,
  fetchAdminCatalogs,
  deleteAdminOperator,
  fetchAdminOperators,
  fetchAdminSessions,
  fetchAdminStatus,
  fetchDashboard,
  fetchProductionLogs,
  fetchReportSummary,
  fetchAdminSectors,
  getAdminToken,
  loginAdmin,
  setAdminToken,
  updateAdminCatalogItem,
  updateAdminOperator,
  updateAdminSector,
  type AdminCatalogKind,
  type AdminOperator,
  type AdminSector,
  type AdminStatusRow,
  type CatalogItem,
  type DashboardData,
  type ReportSummary,
  type ProductionLog,
  type Session,
} from "./api";

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function fmtMin(m: number) {
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const min = Math.round(m % 60);
  return `${h}h ${min}min`;
}

function fmtPct(v: number | null) {
  if (v == null || Number.isNaN(v)) return "—";
  return `${(v * 100).toFixed(1)}%`;
}

function fmtMetros(v: number | null) {
  if (v == null || Number.isNaN(v)) return "—";
  return `${Math.round(v * 100) / 100} m`;
}

const COLORS = ["#22c55e", "#eab308", "#ef4444", "#a78bfa", "#38bdf8"];

function corEficienciaCad(pct: number): string {
  if (pct < 70) return "#f87171";
  if (pct < 90) return "#fb923c";
  return "#4ade80";
}

function fmtDateTime(iso: string) {
  try {
    return new Date(iso).toLocaleString("pt-PT", {
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

function situacaoPt(s: Session): string {
  if (s.situation === "trabalhando") return "Trabalhando";
  if (s.situation === "deslocado") {
    return s.destination_name ? `Deslocado → ${s.destination_name}` : "Deslocado";
  }
  if (s.situation === "parado") {
    return s.stop_reason === "falta_servico" ? "Parado (sem serviço)" : "Parado (problema)";
  }
  return s.situation;
}

function downloadRankingExcel(dash: DashboardData, fromDay: string, toDay: string) {
  const meta: (string | number)[][] = [
    ["Relatório — ranking (tempo produtivo no período)"],
    ["Data início (filtro)", fromDay],
    ["Data fim (filtro)", toDay],
    ["Início (ISO)", dash.from],
    ["Fim (ISO)", dash.to],
    [],
  ];
  const head = [
    "Posição",
    "Operador",
    "Min. disponíveis (período)",
    "Min. produtivos",
    "Efic. vs carga (%)",
    "Part. tempo (%)",
    "Efic. real (%)",
    "Min. totais registados",
  ];
  const body = dash.ranking.map((r, i) => [
    i + 1,
    r.operator.name,
    r.minutos_disponiveis_periodo ?? 0,
    Math.round(r.productiveMinutes * 10) / 10,
    r.eficiencia_carga_percent,
    r.productivity != null ? Math.round(r.productivity * 1000) / 10 : "",
    r.realEfficiency != null ? Math.round(r.realEfficiency * 1000) / 10 : "",
    Math.round(r.totalMinutes * 10) / 10,
  ]);
  const ws = XLSX.utils.aoa_to_sheet([...meta, head, ...body]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Ranking");
  const fn = `ranking_produtividade_${fromDay}_${toDay}.xlsx`.replace(/[/\\?*[\]:]/g, "-");
  XLSX.writeFile(wb, fn);
}

function downloadFichaExcel(rows: ProductionLog[], fromDay: string, toDay: string) {
  const meta: (string | number)[][] = [
    ["Ficha diária de produção"],
    ["Data início (filtro)", fromDay],
    ["Data fim (filtro)", toDay],
    [],
  ];
  const head = [
    "Operador",
    "Setor",
    "Lote",
    "Metros",
    "Painéis",
    "Plataforma",
    "Máquina",
    "Conserto",
    "Ocorrência",
    "Observação",
    "Início",
    "Fim",
    "Duração (min no período)",
  ];
  const body = rows.map((r) => [
    r.operator_name ?? "",
    r.sector_name ?? "",
    r.lote,
    r.metros,
    r.paineis,
    r.platform_name ?? "",
    r.machine_name ?? "",
    r.conserto ? "SIM" : "",
    r.occurrence_reason_name ?? "",
    r.occurrence_note ?? "",
    r.started_at,
    r.ended_at ?? "",
    r.minutes != null ? Math.round(r.minutes * 10) / 10 : "",
  ]);
  const ws = XLSX.utils.aoa_to_sheet([...meta, head, ...body]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Ficha");
  const fn = `ficha_producao_${fromDay}_${toDay}.xlsx`.replace(/[/\\?*[\]:]/g, "-");
  XLSX.writeFile(wb, fn);
}

function downloadProdMetrosExcel(summary: ReportSummary, fromDay: string, toDay: string) {
  const meta: (string | number)[][] = [
    ["Produtividade em metros (ficha digital)"],
    ["Fórmula da meta", "minutos disponíveis no período × m/min do setor × máquinas equivalentes"],
    ["Data início (filtro)", fromDay],
    ["Data fim (filtro)", toDay],
    [],
  ];
  const head = [
    "Operador",
    "Min. disponíveis (período)",
    "Meta metros",
    "Real metros (ficha)",
    "% produtividade",
    "Setor da fórmula",
  ];
  const body = summary.operators.map((o) => [
    o.operator.name,
    Math.round((o.minutos_disponiveis_periodo ?? 0) * 10) / 10,
    o.metros_meta_periodo ?? "",
    o.metros_reais_periodo ?? "",
    o.produtividade_metros_percent ?? "",
    o.produtividade_metros_setor_nome ?? "",
  ]);
  const ws = XLSX.utils.aoa_to_sheet([...meta, head, ...body]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Prod metros");
  const fn = `produtividade_metros_${fromDay}_${toDay}.xlsx`.replace(/[/\\?*[\]:]/g, "-");
  XLSX.writeFile(wb, fn);
}

function downloadOperatorDetailExcel(
  rows: ProductionLog[],
  operatorName: string,
  fromDay: string,
  toDay: string
) {
  const meta: (string | number)[][] = [
    ["Lotes por operador — detalhe"],
    ["Operador", operatorName],
    ["Data início (filtro)", fromDay],
    ["Data fim (filtro)", toDay],
    [],
  ];
  const head = [
    "Lote",
    "Setor",
    "Metros",
    "Painéis",
    "Plataforma",
    "Máquina",
    "Conserto",
    "Ocorrência",
    "Obs.",
    "Início",
    "Fim",
    "Duração (min no período)",
  ];
  const body = rows.map((r) => [
    r.lote,
    r.sector_name ?? "",
    r.metros,
    r.paineis,
    r.platform_name ?? "",
    r.machine_name ?? "",
    r.conserto ? "SIM" : "",
    r.occurrence_reason_name ?? "",
    r.occurrence_note ?? "",
    r.started_at,
    r.ended_at ?? "",
    r.minutes != null ? Math.round(r.minutes * 10) / 10 : "",
  ]);
  const ws = XLSX.utils.aoa_to_sheet([...meta, head, ...body]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Lotes");
  const safe = operatorName.replace(/[/\\?*[\]:]/g, "-").slice(0, 40);
  const fn = `lotes_${safe}_${fromDay}_${toDay}.xlsx`.replace(/[/\\?*[\]:]/g, "-");
  XLSX.writeFile(wb, fn);
}

export function Dashboard() {
  const [authed, setAuthed] = useState(() => !!getAdminToken());
  const [adminPass, setAdminPass] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [from, setFrom] = useState(() => startOfDay(new Date()).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => endOfDay(new Date()).toISOString().slice(0, 10));
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [dash, setDash] = useState<Awaited<ReturnType<typeof fetchDashboard>> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [adminTab, setAdminTab] = useState<"painel" | "manutencao">("painel");
  const [live, setLive] = useState<AdminStatusRow[]>([]);
  const [maintOps, setMaintOps] = useState<AdminOperator[]>([]);
  const [drafts, setDrafts] = useState<
    Record<number, { name: string; tempo: string; pin: string; minutos: string; prodSetorId: string }>
  >({});
  const [newOp, setNewOp] = useState({
    name: "",
    tempo: "8",
    pin: "",
    minutos: "",
    prodSetorId: "",
  });
  const [maintSectors, setMaintSectors] = useState<AdminSector[]>([]);
  const [sectorDrafts, setSectorDrafts] = useState<Record<number, { m: string; maq: string }>>({});
  const [maintErr, setMaintErr] = useState<string | null>(null);
  const [maintBusy, setMaintBusy] = useState(false);
  const [maintCatalogs, setMaintCatalogs] = useState<{
    platforms: CatalogItem[];
    machines: CatalogItem[];
    occurrences: CatalogItem[];
  }>({ platforms: [], machines: [], occurrences: [] });
  const [catalogDrafts, setCatalogDrafts] = useState<
    Record<AdminCatalogKind, Record<number, string>>
  >({
    platforms: {},
    machines: {},
    occurrences: {},
  });
  const [catalogNew, setCatalogNew] = useState<Record<AdminCatalogKind, string>>({
    platforms: "",
    machines: "",
    occurrences: "",
  });

  const [trajOpId, setTrajOpId] = useState<number | "">("");
  const [trajRows, setTrajRows] = useState<Session[] | null>(null);
  const [trajLoading, setTrajLoading] = useState(false);
  const [trajErr, setTrajErr] = useState<string | null>(null);
  const [prodLogs, setProdLogs] = useState<ProductionLog[] | null>(null);

  const [detOpId, setDetOpId] = useState<number | "">("");
  const [detLogs, setDetLogs] = useState<ProductionLog[] | null>(null);
  const [detLoading, setDetLoading] = useState(false);
  const [detErr, setDetErr] = useState<string | null>(null);

  const refreshMaint = useCallback(async () => {
    const [ops, catalogs, sectors] = await Promise.all([
      fetchAdminOperators(),
      fetchAdminCatalogs(),
      fetchAdminSectors(),
    ]);
    setMaintOps(ops);
    setMaintCatalogs(catalogs);
    setMaintSectors(sectors);
    setSectorDrafts(() => {
      const sd: Record<number, { m: string; maq: string }> = {};
      for (const s of sectors) {
        sd[s.id] = {
          m: s.prod_metros_por_minuto != null ? String(s.prod_metros_por_minuto) : "",
          maq: s.prod_maquinas_equiv != null ? String(s.prod_maquinas_equiv) : "",
        };
      }
      return sd;
    });
    setDrafts(() => {
      const d: Record<
        number,
        { name: string; tempo: string; pin: string; minutos: string; prodSetorId: string }
      > = {};
      for (const o of ops) {
        d[o.id] = {
          name: o.name,
          tempo: String(o.tempo_disponivel),
          pin: "",
          minutos:
            o.minutos_disponiveis_dia != null && o.minutos_disponiveis_dia !== undefined
              ? String(o.minutos_disponiveis_dia)
              : "",
          prodSetorId:
            o.produtividade_setor_id != null ? String(o.produtividade_setor_id) : "",
        };
      }
      return d;
    });
    setCatalogDrafts({
      platforms: Object.fromEntries(catalogs.platforms.map((x) => [x.id, x.name])),
      machines: Object.fromEntries(catalogs.machines.map((x) => [x.id, x.name])),
      occurrences: Object.fromEntries(catalogs.occurrences.map((x) => [x.id, x.name])),
    });
  }, []);

  const load = useCallback(async () => {
    if (!getAdminToken()) return;
    setErr(null);
    const fromIso = startOfDay(new Date(from + "T12:00:00")).toISOString();
    const toIso = endOfDay(new Date(to + "T12:00:00")).toISOString();
    try {
      const [s, d] = await Promise.all([
        fetchReportSummary(fromIso, toIso),
        fetchDashboard(fromIso, toIso),
      ]);
      setSummary(s);
      setDash(d);
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : "Não foi possível carregar o dashboard.";
      setErr(msg);
      if (msg.includes("expirada") || msg.includes("gestão") || msg.includes("401")) {
        clearAdminToken();
        setAuthed(false);
      }
    }
  }, [from, to]);

  async function handleAdminLogin(ev: React.FormEvent) {
    ev.preventDefault();
    setLoginErr(null);
    setLoginLoading(true);
    try {
      const { token } = await loginAdmin(adminPass);
      setAdminToken(token);
      setAdminPass("");
      setAuthed(true);
    } catch (e) {
      setLoginErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setLoginLoading(false);
    }
  }

  function handleLogout() {
    clearAdminToken();
    setAuthed(false);
    setSummary(null);
    setDash(null);
    setErr(null);
  }

  useEffect(() => {
    if (!authed) return;
    load();
  }, [load, authed]);

  useEffect(() => {
    if (!authed) return;
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load, authed]);

  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    const tick = () => {
      fetchAdminStatus()
        .then((rows) => {
          if (!cancelled) setLive(rows);
        })
        .catch(() => {});
    };
    tick();
    const iv = setInterval(tick, 12000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [authed]);

  useEffect(() => {
    if (!authed || adminTab !== "manutencao") return;
    setMaintErr(null);
    refreshMaint().catch((e) =>
      setMaintErr(e instanceof Error ? e.message : "Erro ao carregar operadores")
    );
  }, [authed, adminTab, refreshMaint]);

  useEffect(() => {
    if (!authed || adminTab !== "painel" || detOpId === "") {
      setDetLogs(null);
      setDetErr(null);
      setDetLoading(false);
      return;
    }
    let cancelled = false;
    const fromIso = startOfDay(new Date(from + "T12:00:00")).toISOString();
    const toIso = endOfDay(new Date(to + "T12:00:00")).toISOString();
    setDetLoading(true);
    setDetErr(null);
    fetchProductionLogs(fromIso, toIso, Number(detOpId))
      .then((rows) => {
        if (!cancelled) setDetLogs(rows);
      })
      .catch((e) => {
        if (!cancelled) {
          setDetErr(e instanceof Error ? e.message : "Erro ao carregar lotes");
          setDetLogs(null);
        }
      })
      .finally(() => {
        if (!cancelled) setDetLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authed, adminTab, detOpId, from, to]);

  const detOperatorSummary = useMemo(() => {
    if (detOpId === "" || !summary) return null;
    return summary.operators.find((o) => o.operator.id === detOpId) ?? null;
  }, [detOpId, summary]);

  const detTotals = useMemo(() => {
    if (!detLogs?.length) return { lotes: 0, metros: 0, paineis: 0 };
    return {
      lotes: detLogs.length,
      metros: Math.round(detLogs.reduce((a, r) => a + Number(r.metros), 0) * 100) / 100,
      paineis: detLogs.reduce((a, r) => a + r.paineis, 0),
    };
  }, [detLogs]);

  async function handleSaveOperator(id: number) {
    const dr = drafts[id];
    if (!dr) return;
    setMaintBusy(true);
    setMaintErr(null);
    try {
      const body: {
        name: string;
        tempo_disponivel: number;
        pin?: string;
        minutos_disponiveis_dia: number | null;
        produtividade_setor_id: number | null;
      } = {
        name: dr.name.trim(),
        tempo_disponivel: Number(dr.tempo),
        minutos_disponiveis_dia: null,
        produtividade_setor_id: dr.prodSetorId === "" ? null : Number(dr.prodSetorId),
      };
      if (!body.name) throw new Error("Nome não pode ficar vazio.");
      if (
        Number.isNaN(body.tempo_disponivel) ||
        body.tempo_disponivel < 0 ||
        body.tempo_disponivel > 24
      ) {
        throw new Error("Horas disponíveis por dia: use um valor entre 0 e 24.");
      }
      if (dr.minutos.trim() !== "") {
        const mm = Number(dr.minutos);
        if (Number.isNaN(mm) || mm <= 0 || mm > 1440) {
          throw new Error("Minutos/dia líquidos: use 1–1440 ou deixe vazio (usa horas × 60).");
        }
        body.minutos_disponiveis_dia = mm;
      }
      if (
        body.produtividade_setor_id != null &&
        (Number.isNaN(body.produtividade_setor_id) || body.produtividade_setor_id <= 0)
      ) {
        throw new Error("Setor para meta de metros inválido.");
      }
      if (dr.pin.length >= 4) body.pin = dr.pin;
      await updateAdminOperator(id, body);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleCreateOperator(ev: React.FormEvent) {
    ev.preventDefault();
    setMaintBusy(true);
    setMaintErr(null);
    try {
      const name = newOp.name.trim();
      if (!name) throw new Error("Nome é obrigatório.");
      const tempo = Number(newOp.tempo);
      if (Number.isNaN(tempo) || tempo < 0 || tempo > 24) {
        throw new Error("Horas/dia entre 0 e 24.");
      }
      if (newOp.pin.length < 4) throw new Error("PIN com mínimo 4 caracteres.");
      const createBody: Parameters<typeof createAdminOperator>[0] = {
        name,
        tempo_disponivel: tempo,
        pin: newOp.pin,
      };
      if (newOp.minutos.trim() !== "") {
        const mm = Number(newOp.minutos);
        if (Number.isNaN(mm) || mm <= 0 || mm > 1440) {
          throw new Error("Minutos/dia: 1–1440 ou vazio.");
        }
        createBody.minutos_disponiveis_dia = mm;
      }
      if (newOp.prodSetorId !== "") {
        createBody.produtividade_setor_id = Number(newOp.prodSetorId);
        if (Number.isNaN(createBody.produtividade_setor_id)) {
          throw new Error("Setor para meta inválido.");
        }
      }
      await createAdminOperator(createBody);
      setNewOp({ name: "", tempo: "8", pin: "", minutos: "", prodSetorId: "" });
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleDeleteOperator(id: number) {
    if (
      !confirm(
        "Excluir este operador? Só é possível se não existir histórico de sessões."
      )
    ) {
      return;
    }
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await deleteAdminOperator(id);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleCreateCatalog(kind: AdminCatalogKind) {
    const name = catalogNew[kind].trim();
    if (!name) {
      setMaintErr("Preencha o nome para criar o item.");
      return;
    }
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await createAdminCatalogItem(kind, name);
      setCatalogNew((p) => ({ ...p, [kind]: "" }));
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleSaveCatalog(kind: AdminCatalogKind, id: number) {
    const name = (catalogDrafts[kind]?.[id] ?? "").trim();
    if (!name) {
      setMaintErr("Nome não pode ficar vazio.");
      return;
    }
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await updateAdminCatalogItem(kind, id, name);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleSaveSector(sectorId: number) {
    const dr = sectorDrafts[sectorId];
    if (!dr) return;
    setMaintBusy(true);
    setMaintErr(null);
    try {
      const mRaw = dr.m.trim();
      const maqRaw = dr.maq.trim();
      let prod_metros_por_minuto: number | null = null;
      let prod_maquinas_equiv: number | null = null;
      if (mRaw !== "") {
        const v = Number(mRaw);
        if (Number.isNaN(v) || v < 0 || v > 500) {
          throw new Error("Metros por minuto: use 0–500 ou vazio (sem meta neste setor).");
        }
        prod_metros_por_minuto = v > 0 ? v : null;
      }
      if (maqRaw !== "") {
        const v = Number(maqRaw);
        if (Number.isNaN(v) || v < 0 || v > 50) {
          throw new Error("Máquinas equivalentes: use 0–50 ou vazio.");
        }
        prod_maquinas_equiv = v > 0 ? v : null;
      }
      await updateAdminSector(sectorId, {
        prod_metros_por_minuto,
        prod_maquinas_equiv,
      });
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleDeleteCatalog(kind: AdminCatalogKind, id: number, label: string) {
    if (!confirm(`Excluir "${label}"?`)) return;
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await deleteAdminCatalogItem(kind, id);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  const loadTrajectory = useCallback(async () => {
    if (trajOpId === "") return;
    setTrajErr(null);
    setTrajLoading(true);
    const fromIso = startOfDay(new Date(from + "T12:00:00")).toISOString();
    const toIso = endOfDay(new Date(to + "T12:00:00")).toISOString();
    try {
      const rows = await fetchAdminSessions(fromIso, toIso, Number(trajOpId));
      setTrajRows(rows);
    } catch (e) {
      setTrajRows(null);
      setTrajErr(e instanceof Error ? e.message : "Erro ao carregar trajetória");
    } finally {
      setTrajLoading(false);
    }
  }, [from, to, trajOpId]);

  const exportFicha = useCallback(async () => {
    const fromIso = startOfDay(new Date(from + "T12:00:00")).toISOString();
    const toIso = endOfDay(new Date(to + "T12:00:00")).toISOString();
    const rows = await fetchProductionLogs(fromIso, toIso);
    setProdLogs(rows);
    downloadFichaExcel(rows, from, to);
  }, [from, to]);

  const opChoices = useMemo(() => {
    if (summary?.operators?.length) return summary.operators.map((x) => x.operator);
    return live.map((x) => x.operator);
  }, [summary, live]);

  const barData = useMemo(() => {
    if (!summary) return [];
    return summary.operators.map((o) => ({
      name: o.operator.name,
      Produtivo: Math.round(o.productive * 10) / 10,
      "Parado sem serviço": Math.round(o.stoppedNoService * 10) / 10,
      "Parado problema": Math.round(o.stoppedProblem * 10) / 10,
      Deslocado: Math.round(o.travel * 10) / 10,
    }));
  }, [summary]);

  const pieSector = useMemo(() => {
    if (!summary) return [];
    return summary.sectors
      .filter((s) => s.total > 0)
      .map((s) => ({
        name: s.sector.name,
        value: Math.round(s.total * 10) / 10,
      }));
  }, [summary]);

  if (!authed) {
    return (
      <div className="layout">
        <header className="topbar">
          <h1>Acompanhamento (gestão)</h1>
        </header>
        <div className="card">
          <h2>Entrar</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Área só para quem acompanha indicadores. Operadores usam só a página inicial do sistema.
          </p>
          <form onSubmit={handleAdminLogin} className="choice-grid" style={{ marginTop: 16 }}>
            <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              Senha de gestão
              <input
                className="select-big"
                type="password"
                autoComplete="current-password"
                value={adminPass}
                onChange={(e) => setAdminPass(e.target.value)}
                placeholder="••••••••"
              />
            </label>
            <button
              type="submit"
              className="btn-action btn-work"
              disabled={loginLoading}
              style={{ minHeight: 56 }}
            >
              {loginLoading ? "Entrando…" : "Entrar"}
            </button>
          </form>
          {loginErr && <div className="msg err">{loginErr}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className="layout">
      <header className="topbar">
        <h1>Acompanhamento (gestão)</h1>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <nav className="dash-tabs" aria-label="Área de gestão">
            <button
              type="button"
              className={adminTab === "painel" ? "dash-tab active" : "dash-tab"}
              onClick={() => setAdminTab("painel")}
            >
              Painel
            </button>
            <button
              type="button"
              className={adminTab === "manutencao" ? "dash-tab active" : "dash-tab"}
              onClick={() => setAdminTab("manutencao")}
            >
              Manutenção
            </button>
          </nav>
          <button type="button" className="btn-ghost" onClick={handleLogout}>
            Sair
          </button>
        </div>
      </header>
      {adminTab === "painel" && (
        <>
      <div className="card">
        <h2>Período do relatório</h2>
        <div className="row">
          <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            De
            <input
              type="date"
              className="select-big"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            Até
            <input
              type="date"
              className="select-big"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn-action btn-work"
            style={{ alignSelf: "flex-end", minHeight: 52 }}
            onClick={() => load()}
          >
            Atualizar
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ alignSelf: "flex-end", minHeight: 52 }}
            onClick={() => void exportFicha()}
          >
            Exportar ficha (Excel)
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={{ alignSelf: "flex-end", minHeight: 52 }}
            disabled={!summary}
            onClick={() => summary && downloadProdMetrosExcel(summary, from, to)}
          >
            Exportar produtividade (metros)
          </button>
        </div>
        {err && <div className="msg err">{err}</div>}
        {prodLogs && (
          <p className="muted" style={{ marginTop: 10, marginBottom: 0 }}>
            Ficha exportada com {prodLogs.length} registros no período selecionado.
          </p>
        )}
      </div>

      <div className="card">
        <h2>Estado em tempo real</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Atualiza automaticamente a cada ~12 s. Posto = setor onde a sessão está registada; situação =
          trabalhando, parado ou deslocado.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Operador</th>
                <th>h/dia (cadastro)</th>
                <th>Posto (setor)</th>
                <th>Situação</th>
                <th>Desde</th>
                <th>Tempo neste estado</th>
              </tr>
            </thead>
            <tbody>
              {live.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted">
                    A carregar…
                  </td>
                </tr>
              ) : (
                live.map((row) => {
                  const cur = row.current;
                  return (
                    <tr key={row.operator.id}>
                      <td>{row.operator.name}</td>
                      <td className="pct">{row.operator.tempo_disponivel} h</td>
                      <td>{cur ? cur.sector_name : "—"}</td>
                      <td>{cur ? situacaoPt(cur) : "Sem atividade registada"}</td>
                      <td>{cur ? fmtDateTime(cur.started_at) : "—"}</td>
                      <td className="pct">
                        {cur?.minutesOpenSoFar != null ? fmtMin(cur.minutesOpenSoFar) : "—"}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2>Trajetória no período</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Sessões do operador entre as datas do relatório (duração já limitada a esse intervalo).
        </p>
        <div className="row" style={{ flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
          <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            Operador
            <select
              className="select-big"
              value={trajOpId === "" ? "" : String(trajOpId)}
              onChange={(e) => {
                const v = e.target.value;
                setTrajOpId(v === "" ? "" : Number(v));
                setTrajRows(null);
              }}
            >
              <option value="">Escolher…</option>
              {opChoices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn-action btn-work"
            style={{ minHeight: 52 }}
            disabled={trajOpId === "" || trajLoading}
            onClick={() => void loadTrajectory()}
          >
            {trajLoading ? "A carregar…" : "Carregar trajetória"}
          </button>
        </div>
        {trajErr && (
          <div className="msg err" style={{ marginTop: 12 }}>
            {trajErr}
          </div>
        )}
        {trajRows && trajRows.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>Início</th>
                  <th>Fim</th>
                  <th>Duração (no período)</th>
                  <th>Setor</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {trajRows.map((s) => (
                  <tr key={s.id}>
                    <td>{fmtDateTime(s.started_at)}</td>
                    <td>{s.ended_at ? fmtDateTime(s.ended_at) : "Em curso"}</td>
                    <td className="pct">{s.minutes != null ? fmtMin(s.minutes) : "—"}</td>
                    <td>{s.sector_name ?? "—"}</td>
                    <td>{situacaoPt(s)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {trajRows && trajRows.length === 0 && !trajLoading && (
          <p className="muted" style={{ marginTop: 12 }}>
            Nenhuma sessão neste intervalo.
          </p>
        )}
      </div>

      {summary && (
        <div className="card">
          <h2>Detalhe por operador — lotes e produtividade</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Todos os lotes da ficha digital no período (datas acima), com metros e painéis por lote. A
            produtividade em metros usa a mesma conta do resumo: meta = minutos disponíveis × m/min ×
            máquinas do setor; real = metros da ficha proporcionais ao tempo dentro do período.
          </p>
          <div className="row" style={{ flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
            <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              Operador
              <select
                className="select-big"
                style={{ minWidth: 220 }}
                value={detOpId === "" ? "" : String(detOpId)}
                onChange={(e) => setDetOpId(e.target.value ? Number(e.target.value) : "")}
              >
                <option value="">Escolher operador…</option>
                {summary.operators.map((o) => (
                  <option key={o.operator.id} value={o.operator.id}>
                    {o.operator.name}
                  </option>
                ))}
              </select>
            </label>
            {detOpId !== "" && detLogs && detLogs.length > 0 && (
              <button
                type="button"
                className="btn-ghost"
                style={{ minHeight: 52 }}
                onClick={() => {
                  const name =
                    summary.operators.find((o) => o.operator.id === detOpId)?.operator.name ?? "op";
                  downloadOperatorDetailExcel(detLogs, name, from, to);
                }}
              >
                Excel deste operador
              </button>
            )}
          </div>
          {detErr && (
            <div className="msg err" style={{ marginTop: 12 }}>
              {detErr}
            </div>
          )}
          {detOpId !== "" && detLoading && (
            <p className="muted" style={{ marginTop: 12 }}>
              A carregar lotes…
            </p>
          )}
          {detOpId !== "" && !detLoading && detLogs && (
            <>
              {detOperatorSummary && (
                <div
                  style={{
                    marginTop: 16,
                    padding: 16,
                    borderRadius: 8,
                    background: "#1e293b",
                    border: "1px solid #334155",
                  }}
                >
                  <h3 style={{ margin: "0 0 12px", fontSize: "1rem" }}>
                    Conta da produtividade ({detOperatorSummary.operator.name})
                  </h3>
                  <div
                    className="row"
                    style={{ flexWrap: "wrap", gap: "12px 24px", alignItems: "flex-start" }}
                  >
                    <div>
                      <span className="muted" style={{ fontSize: "0.8rem" }}>
                        Min. disponíveis (período)
                      </span>
                      <div style={{ fontWeight: 600 }}>
                        {fmtMin(detOperatorSummary.minutos_disponiveis_periodo)}
                      </div>
                    </div>
                    <div>
                      <span className="muted" style={{ fontSize: "0.8rem" }}>
                        Meta metros
                      </span>
                      <div style={{ fontWeight: 600 }}>{fmtMetros(detOperatorSummary.metros_meta_periodo)}</div>
                    </div>
                    <div>
                      <span className="muted" style={{ fontSize: "0.8rem" }}>
                        Real metros (no período)
                      </span>
                      <div style={{ fontWeight: 600 }}>
                        {fmtMetros(detOperatorSummary.metros_reais_periodo)}
                      </div>
                    </div>
                    <div>
                      <span className="muted" style={{ fontSize: "0.8rem" }}>
                        % produtividade (metros)
                      </span>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: "1.25rem",
                          color:
                            detOperatorSummary.produtividade_metros_percent != null
                              ? corEficienciaCad(detOperatorSummary.produtividade_metros_percent)
                              : "#94a3b8",
                        }}
                      >
                        {detOperatorSummary.produtividade_metros_percent != null
                          ? `${detOperatorSummary.produtividade_metros_percent}%`
                          : "— (configure setor / tempo trabalhando)"}
                      </div>
                    </div>
                    <div>
                      <span className="muted" style={{ fontSize: "0.8rem" }}>
                        Setor da fórmula
                      </span>
                      <div style={{ fontWeight: 600 }}>
                        {detOperatorSummary.produtividade_metros_setor_nome ?? "—"}
                      </div>
                    </div>
                  </div>
                  <p className="muted" style={{ margin: "12px 0 0", fontSize: "0.85rem" }}>
                    Tempo no período: {fmtMin(detOperatorSummary.productive)} produtivos ·{" "}
                    {fmtPct(detOperatorSummary.productivity)} do tempo em &quot;trabalhando&quot; vs
                    total registado.
                  </p>
                </div>
              )}
              <div className="table-wrap" style={{ marginTop: 16 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Lote</th>
                      <th>Setor</th>
                      <th>Máquina</th>
                      <th>Plataforma</th>
                      <th>Metros</th>
                      <th>Painéis</th>
                      <th>Conserto</th>
                      <th>Ocorrência</th>
                      <th>Início</th>
                      <th>Fim</th>
                      <th>Min. (período)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detLogs.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <strong>{r.lote}</strong>
                        </td>
                        <td>{r.sector_name ?? "—"}</td>
                        <td>{r.machine_name ?? "—"}</td>
                        <td>{r.platform_name ?? "—"}</td>
                        <td className="pct">{r.metros}</td>
                        <td className="pct">{r.paineis}</td>
                        <td>{r.conserto ? "Sim" : ""}</td>
                        <td>{r.occurrence_reason_name ?? "—"}</td>
                        <td style={{ fontSize: "0.85rem" }}>{fmtDateTime(r.started_at)}</td>
                        <td style={{ fontSize: "0.85rem" }}>
                          {r.ended_at ? fmtDateTime(r.ended_at) : "Em curso"}
                        </td>
                        <td className="pct">
                          {r.minutes != null ? Math.round(r.minutes * 10) / 10 : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
                <strong>Totais nos lotes listados:</strong> {detTotals.lotes} lotes ·{" "}
                {detTotals.metros} m (soma dos metros registados em cada linha) · {detTotals.paineis}{" "}
                painéis. O &quot;real metros&quot; da produtividade pode diferir ligeiramente porque usa
                só a parte do tempo de cada lote que cai dentro do período.
              </p>
            </>
          )}
          {detOpId !== "" && !detLoading && detLogs && detLogs.length === 0 && (
            <p className="muted" style={{ marginTop: 12 }}>
              Nenhum lote da ficha neste período para este operador.
            </p>
          )}
        </div>
      )}

      {dash && dash.stoppedAlerts.length > 0 && (
        <div className="alert-banner">
          <strong>Operadores parados agora</strong>
          {dash.stoppedAlerts.map((a) => (
            <div key={a.operator.id}>
              {a.operator.name} — {a.sector} —{" "}
              {a.reason === "falta_servico" ? "sem serviço" : "problema"} — há{" "}
              {a.minutesSoFar} min
            </div>
          ))}
        </div>
      )}

      {summary && (
        <div className="card">
          <h2>Resumo por operador</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Operador</th>
                  <th>Total</th>
                  <th>Trabalhando</th>
                  <th>Parado s/ serviço</th>
                  <th>Parado problema</th>
                  <th>Deslocado</th>
                  <th>Produtividade (tempo)</th>
                  <th>Efic. real (tempo)</th>
                  <th>Min. disponíveis (período)</th>
                  <th>Efic. vs carga (%)</th>
                  <th>Meta metros</th>
                  <th>Real metros</th>
                  <th>% prod. metros</th>
                  <th>Setor (fórmula)</th>
                </tr>
              </thead>
              <tbody>
                {summary.operators.map((o) => (
                  <tr key={o.operator.id}>
                    <td>{o.operator.name}</td>
                    <td className="pct">{fmtMin(o.total)}</td>
                    <td className="pct">{fmtMin(o.productive)}</td>
                    <td className="pct">{fmtMin(o.stoppedNoService)}</td>
                    <td className="pct">{fmtMin(o.stoppedProblem)}</td>
                    <td className="pct">{fmtMin(o.travel)}</td>
                    <td className="pct">{fmtPct(o.productivity)}</td>
                    <td className="pct">{fmtPct(o.realEfficiency)}</td>
                    <td className="pct">{fmtMin(o.minutos_disponiveis_periodo)}</td>
                    <td
                      className="pct"
                      style={{
                        color: corEficienciaCad(o.eficiencia_carga_percent),
                        fontWeight: 600,
                      }}
                    >
                      {o.eficiencia_carga_percent}%
                    </td>
                    <td className="pct">{fmtMetros(o.metros_meta_periodo)}</td>
                    <td className="pct">{fmtMetros(o.metros_reais_periodo)}</td>
                    <td
                      className="pct"
                      style={{
                        color:
                          o.produtividade_metros_percent != null
                            ? corEficienciaCad(o.produtividade_metros_percent)
                            : undefined,
                        fontWeight: 600,
                      }}
                    >
                      {o.produtividade_metros_percent != null
                        ? `${o.produtividade_metros_percent}%`
                        : "—"}
                    </td>
                    <td className="muted" style={{ fontSize: "0.85rem" }}>
                      {o.produtividade_metros_setor_nome ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
            <strong>Tempo:</strong> produtividade = trabalhando ÷ total; efic. real = trabalhando ÷
            (total − parado sem serviço).
            <br />
            <strong>Efic. vs carga:</strong> minutos a trabalhar no período ÷ minutos disponíveis
            (horas/dia cadastradas na Manutenção × dias do período). Pode ultrapassar 100% se houver
            horas além da carga.
            <br />
            <span style={{ color: "#f87171" }}>■</span> efic. vs carga &lt; 70% ·{" "}
            <span style={{ color: "#fb923c" }}>■</span> 70–90% ·{" "}
            <span style={{ color: "#4ade80" }}>■</span> &gt; 90%
            <br />
            <strong>Produtividade em metros:</strong> meta = minutos disponíveis no período × metros/min
            do setor × máquinas equivalentes (definidos em Manutenção). Real = soma dos metros da ficha
            digital, proporcional ao tempo do lote dentro do período. % = real ÷ meta. Se não houver
            parâmetros no setor, escolha o setor no operador ou registe tempo &quot;trabalhando&quot;
            num setor já configurado.
          </p>
        </div>
      )}

      {summary && (
        <div className="card">
          <h2>Tempo por setor (no período)</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Setor</th>
                  <th>Total</th>
                  <th>Trabalhando</th>
                  <th>Parado</th>
                  <th>Deslocado</th>
                </tr>
              </thead>
              <tbody>
                {summary.sectors.map((s) => (
                  <tr key={s.sector.id}>
                    <td>{s.sector.name}</td>
                    <td className="pct">{fmtMin(s.total)}</td>
                    <td className="pct">{fmtMin(s.productive)}</td>
                    <td className="pct">
                      {fmtMin(s.stoppedNoService + s.stoppedProblem + s.stoppedOther)}
                    </td>
                    <td className="pct">{fmtMin(s.travel)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {dash && (
        <div className="card">
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 12,
              marginBottom: 12,
            }}
          >
            <h2 style={{ margin: 0 }}>Ranking (tempo produtivo no período)</h2>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => downloadRankingExcel(dash, from, to)}
            >
              Descarregar Excel
            </button>
          </div>
          <p className="muted" style={{ marginTop: 0, marginBottom: 12 }}>
            “Min. disponíveis” = tempo cadastrado por dia × número de dias do intervalo (só minutos, por
            operador).
          </p>
          <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.8 }}>
            {dash.ranking.map((r, i) => (
              <li key={r.operator.id}>
                <strong>{r.operator.name}</strong> —{" "}
                <strong>{Math.round((r.minutos_disponiveis_periodo ?? 0) * 10) / 10} min</strong>{" "}
                disponíveis (período) — {fmtMin(r.productiveMinutes)} produtivos —{" "}
                <span style={{ color: corEficienciaCad(r.eficiencia_carga_percent) }}>
                  {r.eficiencia_carga_percent}%
                </span>{" "}
                efic. vs carga — part. tempo {fmtPct(r.productivity)} — efic. real{" "}
                {fmtPct(r.realEfficiency)}
                {i === 0 && " 🥇"}
              </li>
            ))}
          </ol>
        </div>
      )}

      {dash && dash.bottleneckSectors.length > 0 && (
        <div className="card">
          <h2>Gargalo por setor (% do tempo em parada no setor)</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Setor</th>
                  <th>% parado</th>
                  <th>% deslocado</th>
                  <th>% trabalhando</th>
                </tr>
              </thead>
              <tbody>
                {dash.bottleneckSectors.map((b) => (
                  <tr key={b.sector.id}>
                    <td>{b.sector.name}</td>
                    <td className="pct">{b.stopRatio.toFixed(1)}%</td>
                    <td className="pct">{b.travelRatio.toFixed(1)}%</td>
                    <td className="pct">{b.productiveRatio.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {barData.length > 0 && (
        <div className="card">
          <h2>Distribuição por operador</h2>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={barData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="name" tick={{ fill: "#94a3b8", fontSize: 12 }} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ background: "#1e293b", border: "1px solid #334155" }}
                  labelStyle={{ color: "#f8fafc" }}
                />
                <Legend />
                <Bar dataKey="Produtivo" stackId="a" fill="#22c55e" />
                <Bar dataKey="Parado sem serviço" stackId="a" fill="#eab308" />
                <Bar dataKey="Parado problema" stackId="a" fill="#ef4444" />
                <Bar dataKey="Deslocado" stackId="a" fill="#a78bfa" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {pieSector.length > 0 && (
        <div className="card">
          <h2>Volume de tempo por setor</h2>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieSector}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={100}
                  label={({ name, percent }) =>
                    `${name} ${((percent ?? 0) * 100).toFixed(0)}%`
                  }
                >
                  {pieSector.map((_, i) => (
                    <Cell key={i} fill={COLORS[i % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: number) => fmtMin(v)} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
        </>
      )}

      {adminTab === "manutencao" && (
        <div className="card">
          <h2>Manutenção de operadores</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Horas/dia entram na carga; se preencher <strong>min/dia</strong>, esse valor líquido (já
            descontando almoço/intervalos, como na planilha) substitui horas×60. O setor &quot;meta
            metros&quot; fixa qual fórmula (m/min × máquinas) usar; se vazio, o sistema usa o setor
            onde o operador teve mais tempo em &quot;trabalhando&quot; no período. PIN obrigatório
            para novo utilizador.
          </p>
          {maintErr && <div className="msg err">{maintErr}</div>}

          <h3 style={{ marginTop: 20, fontSize: "1rem" }}>Novo operador</h3>
          <form
            onSubmit={(e) => void handleCreateOperator(e)}
            className="row"
            style={{ flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}
          >
            <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              Nome
              <input
                className="select-big"
                value={newOp.name}
                onChange={(e) => setNewOp((p) => ({ ...p, name: e.target.value }))}
                placeholder="Nome completo"
              />
            </label>
            <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              Horas/dia
              <input
                type="number"
                min={0}
                max={24}
                step={0.5}
                className="select-big"
                style={{ width: 100 }}
                value={newOp.tempo}
                onChange={(e) => setNewOp((p) => ({ ...p, tempo: e.target.value }))}
              />
            </label>
            <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              Min/dia (opcional)
              <input
                type="number"
                min={1}
                max={1440}
                className="select-big"
                style={{ width: 110 }}
                value={newOp.minutos}
                onChange={(e) => setNewOp((p) => ({ ...p, minutos: e.target.value }))}
                placeholder="ex.: 390"
              />
            </label>
            <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              Meta metros — setor
              <select
                className="select-big"
                style={{ minWidth: 160 }}
                value={newOp.prodSetorId}
                onChange={(e) => setNewOp((p) => ({ ...p, prodSetorId: e.target.value }))}
              >
                <option value="">Automático</option>
                {maintSectors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              PIN inicial
              <input
                type="password"
                autoComplete="new-password"
                className="select-big"
                value={newOp.pin}
                onChange={(e) => setNewOp((p) => ({ ...p, pin: e.target.value }))}
                placeholder="mín. 4 caracteres"
              />
            </label>
            <button
              type="submit"
              className="btn-action btn-work"
              style={{ minHeight: 52 }}
              disabled={maintBusy}
            >
              Criar
            </button>
          </form>

          <h3 style={{ marginTop: 28, fontSize: "1rem" }}>Operadores existentes</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>h/dia</th>
                  <th>Min/dia</th>
                  <th>Meta metros</th>
                  <th>PIN</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {maintOps.map((op) => {
                  const d = drafts[op.id];
                  if (!d) return null;
                  return (
                    <tr key={op.id}>
                      <td>
                        <input
                          className="select-big"
                          style={{ minWidth: 140 }}
                          value={d.name}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [op.id]: { ...p[op.id], name: e.target.value },
                            }))
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={0}
                          max={24}
                          step={0.5}
                          className="select-big"
                          style={{ width: 88 }}
                          value={d.tempo}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [op.id]: { ...p[op.id], tempo: e.target.value },
                            }))
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          min={1}
                          max={1440}
                          className="select-big"
                          style={{ width: 88 }}
                          placeholder="—"
                          value={d.minutos}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [op.id]: { ...p[op.id], minutos: e.target.value },
                            }))
                          }
                        />
                      </td>
                      <td>
                        <select
                          className="select-big"
                          style={{ minWidth: 130 }}
                          value={d.prodSetorId}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [op.id]: { ...p[op.id], prodSetorId: e.target.value },
                            }))
                          }
                        >
                          <option value="">Auto</option>
                          {maintSectors.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          type="password"
                          autoComplete="new-password"
                          className="select-big"
                          style={{ minWidth: 100 }}
                          placeholder="••••"
                          value={d.pin}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [op.id]: { ...p[op.id], pin: e.target.value },
                            }))
                          }
                        />
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button
                          type="button"
                          className="btn-action btn-work"
                          disabled={maintBusy}
                          onClick={() => void handleSaveOperator(op.id)}
                        >
                          Guardar
                        </button>{" "}
                        <button
                          type="button"
                          className="btn-ghost"
                          disabled={maintBusy}
                          onClick={() => void handleDeleteOperator(op.id)}
                        >
                          Excluir
                        </button>
                        {!op.hasPin && (
                          <span className="muted" style={{ marginLeft: 8, fontSize: "0.85rem" }}>
                            sem PIN
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <hr style={{ borderColor: "#334155", margin: "24px 0" }} />
          <h2 style={{ marginTop: 0 }}>Produtividade em metros por setor</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Para cada setor, defina <strong>metros por minuto</strong> e <strong>máquinas
            equivalentes</strong> (ex.: impressão 1,2 m/min e 2 máquinas). Deixe vazio se o setor não
            usar esta meta. O setor &quot;Impressão&quot; vem com 1,2 e 2 por defeito.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Setor</th>
                  <th>m/min</th>
                  <th>Máq. equiv.</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {maintSectors.map((s) => {
                  const sd = sectorDrafts[s.id];
                  if (!sd) return null;
                  return (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>
                        <input
                          className="select-big"
                          style={{ width: 90 }}
                          inputMode="decimal"
                          value={sd.m}
                          onChange={(e) =>
                            setSectorDrafts((p) => ({
                              ...p,
                              [s.id]: { ...p[s.id], m: e.target.value },
                            }))
                          }
                          placeholder="—"
                        />
                      </td>
                      <td>
                        <input
                          className="select-big"
                          style={{ width: 90 }}
                          inputMode="decimal"
                          value={sd.maq}
                          onChange={(e) =>
                            setSectorDrafts((p) => ({
                              ...p,
                              [s.id]: { ...p[s.id], maq: e.target.value },
                            }))
                          }
                          placeholder="—"
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-action btn-work"
                          disabled={maintBusy}
                          onClick={() => void handleSaveSector(s.id)}
                        >
                          Guardar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <hr style={{ borderColor: "#334155", margin: "24px 0" }} />
          <h2 style={{ marginTop: 0 }}>Catálogos da ficha digital</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Itens disponíveis no login do operador para Plataforma, Máquina e Ocorrência.
          </p>
          {(
            [
              ["platforms", "Plataformas"],
              ["machines", "Máquinas"],
              ["occurrences", "Ocorrências"],
            ] as [AdminCatalogKind, string][]
          ).map(([kind, title]) => (
            <div key={kind} style={{ marginTop: 16 }}>
              <h3 style={{ marginBottom: 8, fontSize: "1rem" }}>{title}</h3>
              <div className="row" style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <input
                  className="select-big"
                  style={{ minWidth: 220 }}
                  placeholder={`Nova ${title.slice(0, -1).toLowerCase()}`}
                  value={catalogNew[kind]}
                  onChange={(e) => setCatalogNew((p) => ({ ...p, [kind]: e.target.value }))}
                />
                <button
                  type="button"
                  className="btn-action btn-work"
                  disabled={maintBusy}
                  onClick={() => void handleCreateCatalog(kind)}
                >
                  Adicionar
                </button>
              </div>
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Nome</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {maintCatalogs[kind].map((item) => (
                      <tr key={item.id}>
                        <td>
                          <input
                            className="select-big"
                            value={catalogDrafts[kind]?.[item.id] ?? item.name}
                            onChange={(e) =>
                              setCatalogDrafts((p) => ({
                                ...p,
                                [kind]: { ...p[kind], [item.id]: e.target.value },
                              }))
                            }
                          />
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <button
                            type="button"
                            className="btn-action btn-work"
                            disabled={maintBusy}
                            onClick={() => void handleSaveCatalog(kind, item.id)}
                          >
                            Guardar
                          </button>{" "}
                          <button
                            type="button"
                            className="btn-ghost"
                            disabled={maintBusy}
                            onClick={() => void handleDeleteCatalog(kind, item.id, item.name)}
                          >
                            Excluir
                          </button>
                        </td>
                      </tr>
                    ))}
                    {maintCatalogs[kind].length === 0 && (
                      <tr>
                        <td colSpan={2} className="muted">
                          Sem itens.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
