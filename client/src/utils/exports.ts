import * as XLSX from "xlsx";
import type { DashboardData, ProductionLog, ReportSummary } from "../api";

export function downloadRankingExcel(dash: DashboardData, fromDay: string, toDay: string) {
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

export function downloadFichaExcel(rows: ProductionLog[], fromDay: string, toDay: string) {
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

export function downloadProdMetrosExcel(summary: ReportSummary, fromDay: string, toDay: string) {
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

export function downloadOperatorDetailExcel(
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
