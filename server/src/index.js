import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import { existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { initDb } from "./db.js";
import { setupAuth } from "./auth.js";
import {
  minutesBetween,
  nowIso,
  overlapMinutes,
  classifySession,
  productivityRatio,
  realEfficiencyRatio,
} from "./metrics.js";
import {
  minutosDisponiveisPorDiaEfetivo,
  cargaOperadorNoPeriodo,
  eficienciaVsCargaOperador,
} from "./operatorMetrics.js";
import {
  metaMetrosPeriodo,
  metrosReaisProrataNoPeriodo,
  trabalhandoMinutosPorOperadorSetor,
  resolverSetorMetaMetros,
} from "./produtividadeMetros.js";

const db = await initDb();

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

const { requireAdmin, requireOperator } = setupAuth(app, db);

const SITUATIONS = ["trabalhando", "parado", "deslocado"];
const STOP_REASONS = ["falta_servico", "problema"];
const CATALOG_TABLES = {
  platforms: {
    table: "platforms",
    label: "Plataforma",
    usageColumn: "platform_id",
  },
  machines: {
    table: "machines",
    label: "Máquina",
    usageColumn: "machine_id",
  },
  occurrences: {
    table: "occurrence_reasons",
    label: "Ocorrência",
    usageColumn: "occurrence_reason_id",
  },
};
const LOTE_FLOW = ["Impressão", "Calandra", "Corte", "Costura", "Expedição"];

function normalizeText(v) {
  return String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function loteStageIndexBySectorName(name) {
  const n = normalizeText(name);
  return LOTE_FLOW.findIndex((x) => normalizeText(x) === n);
}

function getOpenSession(operatorId) {
  return db
    .prepare(
      `SELECT s.*, o.name AS operator_name, sec.name AS sector_name,
              ds.name AS destination_name
       FROM sessions s
       JOIN operators o ON o.id = s.operator_id
       JOIN sectors sec ON sec.id = s.sector_id
       LEFT JOIN sectors ds ON ds.id = s.destination_sector_id
       WHERE s.operator_id = ? AND s.ended_at IS NULL
       ORDER BY s.id DESC LIMIT 1`
    )
    .get(operatorId);
}

function closeSession(sessionId, endIso) {
  const row = db.prepare("SELECT started_at FROM sessions WHERE id = ?").get(sessionId);
  if (!row) return null;
  const dur = minutesBetween(row.started_at, endIso);
  db.prepare(
    `UPDATE sessions SET ended_at = ?, duration_minutes = ? WHERE id = ?`
  ).run(endIso, dur, sessionId);
  return dur;
}

function productionLogSelectSql() {
  return `SELECT p.*, o.name AS operator_name, s.name AS sector_name,
              pl.name AS platform_name, m.name AS machine_name,
              orr.name AS occurrence_reason_name
       FROM production_logs p
       JOIN operators o ON o.id = p.operator_id
       JOIN sectors s ON s.id = p.sector_id
       LEFT JOIN platforms pl ON pl.id = p.platform_id
       LEFT JOIN machines m ON m.id = p.machine_id
       LEFT JOIN occurrence_reasons orr ON orr.id = p.occurrence_reason_id`;
}

/** Lotes em aberto do operador (vários em paralelo, ex.: uma máquina cada). */
function getOpenProductionLogs(operatorId) {
  return db
    .prepare(
      `${productionLogSelectSql()}
       WHERE p.operator_id = ? AND p.ended_at IS NULL
       ORDER BY p.started_at ASC, p.id ASC`
    )
    .all(operatorId);
}

/** Último lote aberto (retrocompatibilidade com clientes antigos). */
function getOpenProductionLog(operatorId) {
  return db
    .prepare(
      `${productionLogSelectSql()}
       WHERE p.operator_id = ? AND p.ended_at IS NULL
       ORDER BY p.id DESC LIMIT 1`
    )
    .get(operatorId);
}

/** Fecha sessão aberta do operador e abre nova (mudança de atividade) */
app.post("/api/activity/start", requireOperator, (req, res) => {
  const opId = req.operatorId;
  const { sectorId, situation, stopReason, destinationSectorId } = req.body || {};

  const secId = Number(sectorId);
  if (!secId || !SITUATIONS.includes(situation)) {
    return res.status(400).json({ error: "sectorId e situation válidos são obrigatórios." });
  }

  if (situation === "parado") {
    if (!STOP_REASONS.includes(stopReason)) {
      return res.status(400).json({ error: "Parado exige motivo: falta_servico ou problema." });
    }
  } else if (stopReason) {
    return res.status(400).json({ error: "Motivo só aplica quando situação é parado." });
  }

  if (situation === "deslocado") {
    const dest = Number(destinationSectorId);
    if (!dest) {
      return res.status(400).json({ error: "Deslocado exige destinationSectorId." });
    }
    if (dest === secId) {
      return res.status(400).json({ error: "Destino deve ser diferente do setor atual." });
    }
  } else if (destinationSectorId) {
    return res.status(400).json({ error: "Destino só aplica quando situação é deslocado." });
  }

  const op = db.prepare("SELECT id FROM operators WHERE id = ?").get(opId);
  const sec = db.prepare("SELECT id FROM sectors WHERE id = ?").get(secId);
  if (!op || !sec) return res.status(404).json({ error: "Operador ou setor inválido." });

  if (situation === "deslocado") {
    const dest = Number(destinationSectorId);
    const dsec = db.prepare("SELECT id FROM sectors WHERE id = ?").get(dest);
    if (!dsec) return res.status(404).json({ error: "Setor destino inválido." });
  }

  const t = nowIso();
  const open = getOpenSession(opId);
  if (open) closeSession(open.id, t);

  const destId =
    situation === "deslocado" ? Number(destinationSectorId) : null;
  const reason = situation === "parado" ? stopReason : null;

  const info = db
    .prepare(
      `INSERT INTO sessions (operator_id, sector_id, situation, stop_reason, destination_sector_id, started_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(opId, secId, situation, reason, destId, t);

  const created = db
    .prepare(
      `SELECT s.*, o.name AS operator_name, sec.name AS sector_name,
              ds.name AS destination_name
       FROM sessions s
       JOIN operators o ON o.id = s.operator_id
       JOIN sectors sec ON sec.id = s.sector_id
       LEFT JOIN sectors ds ON ds.id = s.destination_sector_id
       WHERE s.id = ?`
    )
    .get(info.lastInsertRowid);

  res.json({ closedPreviousId: open?.id ?? null, session: created });
});

app.post("/api/activity/end", requireOperator, (req, res) => {
  const operatorId = req.operatorId;

  const open = getOpenSession(operatorId);
  if (!open) return res.status(400).json({ error: "Não há atividade aberta para este operador." });

  const t = nowIso();
  closeSession(open.id, t);
  const updated = db
    .prepare(
      `SELECT s.*, o.name AS operator_name, sec.name AS sector_name,
              ds.name AS destination_name
       FROM sessions s
       JOIN operators o ON o.id = s.operator_id
       JOIN sectors sec ON sec.id = s.sector_id
       LEFT JOIN sectors ds ON ds.id = s.destination_sector_id
       WHERE s.id = ?`
    )
    .get(open.id);

  res.json({ session: updated });
});

/** Lista mínima para login do operador (público). */
app.get("/api/operators", (_req, res) => {
  const rows = db.prepare(`SELECT id, name FROM operators ORDER BY name`).all();
  res.json(rows);
});

/** Lista completa para gestão: carga horária diária e se tem PIN. */
app.get("/api/admin/operators", requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT o.id, o.name, o.tempo_disponivel, o.minutos_disponiveis_dia, o.produtividade_setor_id,
              ps.name AS produtividade_setor_name
       FROM operators o
       LEFT JOIN sectors ps ON ps.id = o.produtividade_setor_id
       ORDER BY o.name`
    )
    .all();
  const out = rows.map((r) => {
    const pin = db
      .prepare("SELECT operator_id FROM operator_pin WHERE operator_id = ?")
      .get(r.id);
    return {
      id: r.id,
      name: r.name,
      tempo_disponivel: r.tempo_disponivel ?? 8,
      minutos_disponiveis_dia:
        r.minutos_disponiveis_dia != null ? Number(r.minutos_disponiveis_dia) : null,
      produtividade_setor_id:
        r.produtividade_setor_id != null ? Number(r.produtividade_setor_id) : null,
      produtividade_setor_name: r.produtividade_setor_name ?? null,
      hasPin: !!pin,
    };
  });
  res.json(out);
});

app.post("/api/operators", requireAdmin, (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  if (!name) return res.status(400).json({ error: "Nome é obrigatório." });
  const pin = typeof req.body?.pin === "string" ? req.body.pin : "";
  if (pin.length < 4) {
    return res.status(400).json({ error: "PIN com mínimo 4 caracteres é obrigatório." });
  }
  if (req.body?.minutos_disponiveis_dia == null || req.body?.minutos_disponiveis_dia === "") {
    return res.status(400).json({
      error: "Minutos disponíveis por dia são obrigatórios (1–1440).",
    });
  }
  const m = Number(req.body.minutos_disponiveis_dia);
  if (Number.isNaN(m) || m <= 0 || m > 1440) {
    return res.status(400).json({
      error: "minutos_disponiveis_dia: use um valor entre 1 e 1440.",
    });
  }
  const minutosDia = m;
  const tempo = Math.round((minutosDia / 60) * 1000) / 1000;
  let produtividade_setor_id = null;
  if (req.body?.produtividade_setor_id != null && req.body?.produtividade_setor_id !== "") {
    const sid = Number(req.body.produtividade_setor_id);
    if (!sid || !db.prepare("SELECT id FROM sectors WHERE id = ?").get(sid)) {
      return res.status(400).json({ error: "Setor de produtividade (metros) inválido." });
    }
    produtividade_setor_id = sid;
  }
  let ins;
  try {
    ins = db
      .prepare(
        `INSERT INTO operators (name, tempo_disponivel, tempo_produzido, pecas_produzidas, minutos_disponiveis_dia, produtividade_setor_id)
         VALUES (?, ?, 0, 0, ?, ?)`
      )
      .run(name, tempo, minutosDia, produtividade_setor_id);
  } catch (e) {
    if (String(e.message || e).includes("UNIQUE")) {
      return res.status(409).json({ error: "Já existe operador com este nome." });
    }
    throw e;
  }
  const id = ins.lastInsertRowid;
  const hash = bcrypt.hashSync(pin, 10);
  db.prepare(`INSERT INTO operator_pin (operator_id, pin_hash) VALUES (?, ?)`).run(id, hash);
  const psName = produtividade_setor_id
    ? db.prepare("SELECT name FROM sectors WHERE id = ?").get(produtividade_setor_id)?.name ?? null
    : null;
  res.status(201).json({
    id,
    name,
    tempo_disponivel: tempo,
    minutos_disponiveis_dia: minutosDia,
    produtividade_setor_id,
    produtividade_setor_name: psName,
    hasPin: true,
  });
});

/** Atualiza nome, minutos/dia (obrigatório se enviado), PIN (gestão). tempo_disponivel é derivado de minutos÷60. */
app.patch("/api/operators/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "ID inválido." });
  const row = db
    .prepare(
      `SELECT id, name, tempo_disponivel, minutos_disponiveis_dia, produtividade_setor_id FROM operators WHERE id = ?`
    )
    .get(id);
  if (!row) return res.status(404).json({ error: "Operador não encontrado." });

  const b = req.body || {};
  const name =
    b.name !== undefined && b.name !== null ? String(b.name).trim() : row.name;
  if (!name) return res.status(400).json({ error: "Nome inválido." });

  let minutos_disponiveis_dia = row.minutos_disponiveis_dia;
  if (Object.prototype.hasOwnProperty.call(b, "minutos_disponiveis_dia")) {
    const raw = b.minutos_disponiveis_dia;
    if (raw === null || raw === "") {
      return res.status(400).json({
        error: "Minutos disponíveis por dia é obrigatório (1–1440).",
      });
    }
    const m = Number(raw);
    if (Number.isNaN(m) || m <= 0 || m > 1440) {
      return res.status(400).json({
        error: "minutos_disponiveis_dia: use um valor entre 1 e 1440.",
      });
    }
    minutos_disponiveis_dia = m;
  }

  let tempo_disponivel = row.tempo_disponivel ?? 8;
  if (minutos_disponiveis_dia != null && Number(minutos_disponiveis_dia) > 0) {
    tempo_disponivel = Math.round((Number(minutos_disponiveis_dia) / 60) * 1000) / 1000;
  }

  let produtividade_setor_id = row.produtividade_setor_id;
  if (Object.prototype.hasOwnProperty.call(b, "produtividade_setor_id")) {
    const raw = b.produtividade_setor_id;
    if (raw === null || raw === "") {
      produtividade_setor_id = null;
    } else {
      const sid = Number(raw);
      if (!sid || !db.prepare("SELECT id FROM sectors WHERE id = ?").get(sid)) {
        return res.status(400).json({ error: "Setor de produtividade (metros) inválido." });
      }
      produtividade_setor_id = sid;
    }
  }

  try {
    db.prepare(
      `UPDATE operators SET name = ?, tempo_disponivel = ?, minutos_disponiveis_dia = ?, produtividade_setor_id = ? WHERE id = ?`
    ).run(name, tempo_disponivel, minutos_disponiveis_dia, produtividade_setor_id, id);
  } catch (e) {
    if (String(e.message || e).includes("UNIQUE")) {
      return res.status(409).json({ error: "Já existe outro operador com este nome." });
    }
    throw e;
  }

  if (typeof b.pin === "string" && b.pin.length >= 4) {
    const hash = bcrypt.hashSync(b.pin, 10);
    const exists = db.prepare("SELECT operator_id FROM operator_pin WHERE operator_id = ?").get(id);
    if (exists) {
      db.prepare(`UPDATE operator_pin SET pin_hash = ? WHERE operator_id = ?`).run(hash, id);
    } else {
      db.prepare(`INSERT INTO operator_pin (operator_id, pin_hash) VALUES (?, ?)`).run(id, hash);
    }
  }

  const updated = db
    .prepare(
      `SELECT o.id, o.name, o.tempo_disponivel, o.minutos_disponiveis_dia, o.produtividade_setor_id,
              ps.name AS produtividade_setor_name
       FROM operators o
       LEFT JOIN sectors ps ON ps.id = o.produtividade_setor_id
       WHERE o.id = ?`
    )
    .get(id);
  const pinRow = db.prepare("SELECT operator_id FROM operator_pin WHERE operator_id = ?").get(id);
  res.json({
    id: updated.id,
    name: updated.name,
    tempo_disponivel: updated.tempo_disponivel ?? 8,
    minutos_disponiveis_dia:
      updated.minutos_disponiveis_dia != null ? Number(updated.minutos_disponiveis_dia) : null,
    produtividade_setor_id:
      updated.produtividade_setor_id != null ? Number(updated.produtividade_setor_id) : null,
    produtividade_setor_name: updated.produtividade_setor_name ?? null,
    hasPin: !!pinRow,
  });
});

app.delete("/api/operators/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "ID inválido." });
  const row = db.prepare("SELECT id FROM operators WHERE id = ?").get(id);
  if (!row) return res.status(404).json({ error: "Operador não encontrado." });
  if (getOpenSession(id)) {
    return res.status(400).json({
      error:
        "Não é possível excluir: há sessão aberta. Peça ao operador para encerrar a atividade.",
    });
  }
  const c = db.prepare("SELECT COUNT(*) AS c FROM sessions WHERE operator_id = ?").get(id);
  if (c && Number(c.c) > 0) {
    return res.status(400).json({
      error: "Não é possível excluir: existe histórico de sessões para este operador.",
    });
  }
  db.prepare("DELETE FROM operator_pin WHERE operator_id = ?").run(id);
  db.prepare("DELETE FROM operators WHERE id = ?").run(id);
  res.json({ ok: true });
});

app.get("/api/sectors", (_req, res) => {
  res.json(db.prepare("SELECT id, name FROM sectors ORDER BY name").all());
});

app.get("/api/admin/sectors", requireAdmin, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT id, name, prod_metros_por_minuto, prod_maquinas_equiv FROM sectors ORDER BY name`
    )
    .all();
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      prod_metros_por_minuto:
        r.prod_metros_por_minuto != null ? Number(r.prod_metros_por_minuto) : null,
      prod_maquinas_equiv: r.prod_maquinas_equiv != null ? Number(r.prod_maquinas_equiv) : null,
    }))
  );
});

app.patch("/api/admin/sectors/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "ID inválido." });
  const row = db.prepare("SELECT id FROM sectors WHERE id = ?").get(id);
  if (!row) return res.status(404).json({ error: "Setor não encontrado." });
  const b = req.body || {};
  let prod_metros_por_minuto = null;
  let prod_maquinas_equiv = null;
  if (Object.prototype.hasOwnProperty.call(b, "prod_metros_por_minuto")) {
    const raw = b.prod_metros_por_minuto;
    if (raw === null || raw === "") {
      prod_metros_por_minuto = null;
    } else {
      const v = Number(raw);
      if (Number.isNaN(v) || v < 0 || v > 500) {
        return res.status(400).json({
          error: "prod_metros_por_minuto: use 0–500 ou vazio para não calcular meta neste setor.",
        });
      }
      prod_metros_por_minuto = v > 0 ? v : null;
    }
  } else {
    const cur = db.prepare("SELECT prod_metros_por_minuto FROM sectors WHERE id = ?").get(id);
    prod_metros_por_minuto =
      cur?.prod_metros_por_minuto != null ? Number(cur.prod_metros_por_minuto) : null;
  }
  if (Object.prototype.hasOwnProperty.call(b, "prod_maquinas_equiv")) {
    const raw = b.prod_maquinas_equiv;
    if (raw === null || raw === "") {
      prod_maquinas_equiv = null;
    } else {
      const v = Number(raw);
      if (Number.isNaN(v) || v < 0 || v > 50) {
        return res.status(400).json({
          error: "prod_maquinas_equiv: use 0–50 ou vazio.",
        });
      }
      prod_maquinas_equiv = v > 0 ? v : null;
    }
  } else {
    const cur = db.prepare("SELECT prod_maquinas_equiv FROM sectors WHERE id = ?").get(id);
    prod_maquinas_equiv = cur?.prod_maquinas_equiv != null ? Number(cur.prod_maquinas_equiv) : null;
  }
  db.prepare(
    `UPDATE sectors SET prod_metros_por_minuto = ?, prod_maquinas_equiv = ? WHERE id = ?`
  ).run(prod_metros_por_minuto, prod_maquinas_equiv, id);
  const updated = db
    .prepare(
      `SELECT id, name, prod_metros_por_minuto, prod_maquinas_equiv FROM sectors WHERE id = ?`
    )
    .get(id);
  res.json({
    id: updated.id,
    name: updated.name,
    prod_metros_por_minuto:
      updated.prod_metros_por_minuto != null ? Number(updated.prod_metros_por_minuto) : null,
    prod_maquinas_equiv:
      updated.prod_maquinas_equiv != null ? Number(updated.prod_maquinas_equiv) : null,
  });
});

app.get("/api/catalogs", requireOperator, (_req, res) => {
  const platforms = db.prepare("SELECT id, name FROM platforms ORDER BY name").all();
  const machines = db.prepare("SELECT id, name FROM machines ORDER BY name").all();
  const occurrences = db
    .prepare("SELECT id, name FROM occurrence_reasons ORDER BY name")
    .all();
  res.json({ platforms, machines, occurrences });
});

app.get("/api/admin/catalogs", requireAdmin, (_req, res) => {
  const platforms = db.prepare("SELECT id, name FROM platforms ORDER BY name").all();
  const machines = db.prepare("SELECT id, name FROM machines ORDER BY name").all();
  const occurrences = db
    .prepare("SELECT id, name FROM occurrence_reasons ORDER BY name")
    .all();
  res.json({ platforms, machines, occurrences });
});

app.post("/api/admin/catalogs/:kind", requireAdmin, (req, res) => {
  const kind = String(req.params.kind || "");
  const spec = CATALOG_TABLES[kind];
  if (!spec) return res.status(400).json({ error: "Catálogo inválido." });
  const name = String(req.body?.name ?? "").trim();
  if (!name) return res.status(400).json({ error: "Nome é obrigatório." });
  try {
    const ins = db
      .prepare(`INSERT INTO ${spec.table} (name) VALUES (?)`)
      .run(name);
    const created = db
      .prepare(`SELECT id, name FROM ${spec.table} WHERE id = ?`)
      .get(ins.lastInsertRowid);
    return res.status(201).json(created);
  } catch (e) {
    if (String(e.message || e).includes("UNIQUE")) {
      return res.status(409).json({ error: `Já existe ${spec.label.toLowerCase()} com este nome.` });
    }
    throw e;
  }
});

app.patch("/api/admin/catalogs/:kind/:id", requireAdmin, (req, res) => {
  const kind = String(req.params.kind || "");
  const spec = CATALOG_TABLES[kind];
  if (!spec) return res.status(400).json({ error: "Catálogo inválido." });
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "ID inválido." });
  const row = db.prepare(`SELECT id, name FROM ${spec.table} WHERE id = ?`).get(id);
  if (!row) return res.status(404).json({ error: `${spec.label} não encontrada.` });
  const name = String(req.body?.name ?? "").trim();
  if (!name) return res.status(400).json({ error: "Nome é obrigatório." });
  try {
    db.prepare(`UPDATE ${spec.table} SET name = ? WHERE id = ?`).run(name, id);
    const updated = db.prepare(`SELECT id, name FROM ${spec.table} WHERE id = ?`).get(id);
    return res.json(updated);
  } catch (e) {
    if (String(e.message || e).includes("UNIQUE")) {
      return res.status(409).json({ error: `Já existe ${spec.label.toLowerCase()} com este nome.` });
    }
    throw e;
  }
});

app.delete("/api/admin/catalogs/:kind/:id", requireAdmin, (req, res) => {
  const kind = String(req.params.kind || "");
  const spec = CATALOG_TABLES[kind];
  if (!spec) return res.status(400).json({ error: "Catálogo inválido." });
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "ID inválido." });
  const row = db.prepare(`SELECT id FROM ${spec.table} WHERE id = ?`).get(id);
  if (!row) return res.status(404).json({ error: `${spec.label} não encontrada.` });
  const usage = db
    .prepare(`SELECT COUNT(*) AS c FROM production_logs WHERE ${spec.usageColumn} = ?`)
    .get(id);
  if (usage && Number(usage.c) > 0) {
    return res.status(400).json({
      error: `Não é possível excluir: ${spec.label.toLowerCase()} já está em uso na ficha de lotes.`,
    });
  }
  db.prepare(`DELETE FROM ${spec.table} WHERE id = ?`).run(id);
  return res.json({ ok: true });
});

app.post("/api/production/start", requireOperator, (req, res) => {
  const operatorId = req.operatorId;
  const b = req.body || {};
  const sectorId = Number(b.sectorId);
  const lote = String(b.lote ?? "").trim();
  const metros = Number(b.metros);
  const paineis = Number(b.paineis);
  const platformId = b.platformId ? Number(b.platformId) : null;
  const machineId = b.machineId ? Number(b.machineId) : null;
  const occurrenceReasonId = b.occurrenceReasonId ? Number(b.occurrenceReasonId) : null;
  const conserto = b.conserto ? 1 : 0;
  const occurrenceNote = b.occurrenceNote ? String(b.occurrenceNote).trim() : null;

  if (!sectorId) return res.status(400).json({ error: "Setor é obrigatório." });
  if (!lote) return res.status(400).json({ error: "Lote é obrigatório." });
  if (Number.isNaN(metros) || metros <= 0) {
    return res.status(400).json({ error: "Metros deve ser maior que zero." });
  }
  if (!Number.isInteger(paineis) || paineis <= 0) {
    return res.status(400).json({ error: "Painéis deve ser inteiro maior que zero." });
  }
  const sectorRow = db.prepare("SELECT id, name FROM sectors WHERE id = ?").get(sectorId);
  if (!sectorRow) {
    return res.status(404).json({ error: "Setor inválido." });
  }
  if (platformId && !db.prepare("SELECT id FROM platforms WHERE id = ?").get(platformId)) {
    return res.status(404).json({ error: "Plataforma inválida." });
  }
  if (!machineId) {
    return res.status(400).json({ error: "Máquina é obrigatória para iniciar o lote." });
  }
  if (!db.prepare("SELECT id FROM machines WHERE id = ?").get(machineId)) {
    return res.status(404).json({ error: "Máquina inválida." });
  }
  if (
    occurrenceReasonId &&
    !db.prepare("SELECT id FROM occurrence_reasons WHERE id = ?").get(occurrenceReasonId)
  ) {
    return res.status(404).json({ error: "Ocorrência inválida." });
  }
  const dup = db
    .prepare(
      `SELECT id FROM production_logs WHERE operator_id = ? AND machine_id = ? AND ended_at IS NULL`
    )
    .get(operatorId, machineId);
  if (dup) {
    return res.status(400).json({
      error:
        "Já existe lote aberto nesta máquina. Finalize esse lote ou escolha outra máquina.",
    });
  }

  // Regra de fluxo do lote: Impressão -> Calandra -> Corte -> Costura -> Expedição.
  // Não permite iniciar o mesmo lote duas vezes no mesmo posto.
  const currentStage = loteStageIndexBySectorName(sectorRow.name);
  if (currentStage < 0) {
    return res.status(400).json({
      error: `O setor "${sectorRow.name}" não faz parte do fluxo padrão do lote.`,
    });
  }
  const loteHistory = db
    .prepare(
      `SELECT DISTINCT p.sector_id, s.name AS sector_name
       FROM production_logs p
       JOIN sectors s ON s.id = p.sector_id
       WHERE p.lote = ?`
    )
    .all(lote);
  const usedStages = loteHistory
    .map((x) => loteStageIndexBySectorName(x.sector_name))
    .filter((x) => x >= 0);
  const alreadyUsed = usedStages.includes(currentStage);
  if (alreadyUsed) {
    return res.status(400).json({
      error: `O lote "${lote}" já passou por ${sectorRow.name}. Avance para o próximo posto.`,
    });
  }
  if (usedStages.length === 0) {
    if (currentStage !== 0) {
      return res.status(400).json({
        error: `O lote "${lote}" deve iniciar em ${LOTE_FLOW[0]}.`,
      });
    }
  } else {
    const highestStage = Math.max(...usedStages);
    const expectedStage = highestStage + 1;
    if (expectedStage >= LOTE_FLOW.length) {
      return res.status(400).json({
        error: `O lote "${lote}" já concluiu o fluxo até ${LOTE_FLOW[LOTE_FLOW.length - 1]}.`,
      });
    }
    if (currentStage !== expectedStage) {
      return res.status(400).json({
        error: `O lote "${lote}" deve seguir para ${LOTE_FLOW[expectedStage]}.`,
      });
    }
  }

  const t = nowIso();
  const openSessionBefore = getOpenSession(operatorId);
  const ins = db
    .prepare(
      `INSERT INTO production_logs
       (operator_id, sector_id, lote, metros, paineis, platform_id, machine_id, conserto,
        occurrence_reason_id, occurrence_note, started_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      operatorId,
      sectorId,
      lote,
      metros,
      paineis,
      platformId,
      machineId,
      conserto,
      occurrenceReasonId,
      occurrenceNote,
      t
    );
  if (!openSessionBefore) {
    db.prepare(
      `INSERT INTO sessions (operator_id, sector_id, situation, stop_reason, destination_sector_id, started_at)
       VALUES (?, ?, 'trabalhando', NULL, NULL, ?)`
    ).run(operatorId, sectorId, t);
  }
  const created = db.prepare(`${productionLogSelectSql()} WHERE p.id = ?`).get(ins.lastInsertRowid);
  res.status(201).json({
    log: created,
    sessionAutoStarted: !openSessionBefore,
  });
});

app.post("/api/production/end", requireOperator, (req, res) => {
  const operatorId = req.operatorId;
  const logId = Number(req.body?.logId);
  if (!logId) {
    return res.status(400).json({ error: "Informe qual lote finalizar (cada lote tem botão próprio)." });
  }
  const open = db
    .prepare(`${productionLogSelectSql()} WHERE p.id = ? AND p.operator_id = ? AND p.ended_at IS NULL`)
    .get(logId, operatorId);
  if (!open) {
    return res
      .status(400)
      .json({ error: "Lote não encontrado, já finalizado ou não pertence a você." });
  }
  const t = nowIso();
  const dur = minutesBetween(open.started_at, t);
  db.prepare("UPDATE production_logs SET ended_at = ?, duration_minutes = ? WHERE id = ?").run(
    t,
    dur,
    open.id
  );
  const updated = db.prepare(`${productionLogSelectSql()} WHERE p.id = ?`).get(open.id);
  res.json({ log: updated });
});

app.get("/api/production/logs", requireAdmin, (req, res) => {
  const { from, to, operatorId } = req.query;
  if (!from || !to) {
    return res.status(400).json({ error: "Query from e to (ISO) são obrigatórios." });
  }
  let sql = `
    SELECT p.*, o.name AS operator_name, s.name AS sector_name,
           pl.name AS platform_name, m.name AS machine_name,
           orr.name AS occurrence_reason_name
    FROM production_logs p
    JOIN operators o ON o.id = p.operator_id
    JOIN sectors s ON s.id = p.sector_id
    LEFT JOIN platforms pl ON pl.id = p.platform_id
    LEFT JOIN machines m ON m.id = p.machine_id
    LEFT JOIN occurrence_reasons orr ON orr.id = p.occurrence_reason_id
    WHERE p.started_at < ? AND (p.ended_at IS NULL OR p.ended_at > ?)
  `;
  const params = [to, from];
  if (operatorId) {
    sql += " AND p.operator_id = ?";
    params.push(Number(operatorId));
  }
  sql += " ORDER BY p.started_at ASC";
  const rows = db.prepare(sql).all(...params);
  const out = rows.map((r) => {
    const minutes = overlapMinutes(r.started_at, r.ended_at, from, to, to);
    return { ...r, minutes };
  });
  res.json(out);
});

app.get("/api/me", requireOperator, (req, res) => {
  const op = db
    .prepare(
      "SELECT id, name, tempo_disponivel, minutos_disponiveis_dia FROM operators WHERE id = ?"
    )
    .get(req.operatorId);
  if (!op) {
    return res.status(404).json({ error: "Operador não encontrado." });
  }
  const current = getOpenSession(req.operatorId);
  const openProductionLogs = getOpenProductionLogs(req.operatorId);
  const currentProduction = getOpenProductionLog(req.operatorId);
  const minutosCargaDia =
    Math.round(
      minutosDisponiveisPorDiaEfetivo(
        op.minutos_disponiveis_dia,
        op.tempo_disponivel ?? 8
      ) * 10
    ) / 10;
  res.json({
    operator: {
      id: op.id,
      name: op.name,
      minutos_disponiveis_dia:
        op.minutos_disponiveis_dia != null ? Number(op.minutos_disponiveis_dia) : null,
      minutos_carga_dia: minutosCargaDia,
    },
    current: current || null,
    openProductionLogs,
    currentProduction: currentProduction || null,
  });
});

app.get("/api/status", requireAdmin, (_req, res) => {
  const operators = db
    .prepare(
      `SELECT id, name, tempo_disponivel, minutos_disponiveis_dia FROM operators ORDER BY name`
    )
    .all();
  const t = nowIso();
  const list = operators.map((o) => {
    const open = getOpenSession(o.id);
    const minutosCargaDia = minutosDisponiveisPorDiaEfetivo(
      o.minutos_disponiveis_dia,
      o.tempo_disponivel ?? 8
    );
    return {
      operator: {
        id: o.id,
        name: o.name,
        tempo_disponivel: o.tempo_disponivel ?? 8,
        minutos_disponiveis_dia:
          o.minutos_disponiveis_dia != null ? Number(o.minutos_disponiveis_dia) : null,
        minutos_carga_dia: Math.round(minutosCargaDia * 10) / 10,
      },
      current: open
        ? { ...open, minutesOpenSoFar: minutesBetween(open.started_at, t) }
        : null,
    };
  });
  res.json(list);
});

function sessionRowToMinutes(row, asOfIso) {
  const end = row.ended_at || asOfIso;
  const m =
    row.duration_minutes != null && row.ended_at
      ? row.duration_minutes
      : minutesBetween(row.started_at, end);
  return { ...row, minutes: m };
}

function sessionMinutesInRange(row, fromIso, toIso, asOfIso) {
  const m = overlapMinutes(row.started_at, row.ended_at, fromIso, toIso, asOfIso);
  return { ...row, minutes: m };
}

/** Lista sessões no intervalo [from, to] ISO; inclui abertas cortadas em `to` */
app.get("/api/sessions", requireAdmin, (req, res) => {
  const { from, to, operatorId } = req.query;
  if (!from || !to) {
    return res.status(400).json({ error: "Query from e to (ISO) são obrigatórios." });
  }
  let sql = `
    SELECT s.*, o.name AS operator_name, sec.name AS sector_name,
           ds.name AS destination_name
    FROM sessions s
    JOIN operators o ON o.id = s.operator_id
    JOIN sectors sec ON sec.id = s.sector_id
    LEFT JOIN sectors ds ON ds.id = s.destination_sector_id
    WHERE s.started_at < ? AND (s.ended_at IS NULL OR s.ended_at > ?)
  `;
  const params = [to, from];
  if (operatorId) {
    sql += " AND s.operator_id = ?";
    params.push(Number(operatorId));
  }
  sql += " ORDER BY s.started_at ASC";
  const rows = db.prepare(sql).all(...params);
  const asOf = to;
  res.json(rows.map((r) => sessionMinutesInRange(r, from, to, asOf)));
});

app.get("/api/reports/summary", requireAdmin, (req, res) => {
  const { from, to } = req.query;
  if (!from || !to) {
    return res.status(400).json({ error: "Query from e to (ISO) são obrigatórios." });
  }

  const rows = db
    .prepare(
      `SELECT s.*, o.name AS operator_name, sec.name AS sector_name,
              ds.name AS destination_name
       FROM sessions s
       JOIN operators o ON o.id = s.operator_id
       JOIN sectors sec ON sec.id = s.sector_id
       LEFT JOIN sectors ds ON ds.id = s.destination_sector_id
       WHERE s.started_at < ? AND (s.ended_at IS NULL OR s.ended_at > ?)
       ORDER BY s.started_at ASC`
    )
    .all(to, from);

  const asOf = to;
  const operators = db
    .prepare(
      `SELECT id, name, tempo_disponivel, minutos_disponiveis_dia, produtividade_setor_id FROM operators ORDER BY name`
    )
    .all();
  const sectors = db.prepare("SELECT id, name FROM sectors ORDER BY name").all();
  const sectorsFull = db
    .prepare(
      `SELECT id, name, prod_metros_por_minuto, prod_maquinas_equiv FROM sectors ORDER BY name`
    )
    .all();
  const sectorsById = Object.fromEntries(
    sectorsFull.map((s) => [
      s.id,
      {
        id: s.id,
        name: s.name,
        prod_metros_por_minuto:
          s.prod_metros_por_minuto != null ? Number(s.prod_metros_por_minuto) : null,
        prod_maquinas_equiv: s.prod_maquinas_equiv != null ? Number(s.prod_maquinas_equiv) : null,
      },
    ])
  );

  const prodLogs = db
    .prepare(
      `SELECT id, operator_id, metros, started_at, ended_at, duration_minutes
       FROM production_logs
       WHERE started_at < ? AND (ended_at IS NULL OR ended_at > ?)`
    )
    .all(to, from);

  const metrosReaisPorOp = {};
  for (const log of prodLogs) {
    const add = metrosReaisProrataNoPeriodo(log, from, to, asOf);
    metrosReaisPorOp[log.operator_id] = (metrosReaisPorOp[log.operator_id] || 0) + add;
  }

  const trabalhandoByOpSec = trabalhandoMinutosPorOperadorSetor(rows, from, to, asOf);

  const byOperator = {};
  for (const o of operators) {
    byOperator[o.id] = {
      operator: { id: o.id, name: o.name },
      produtividade_setor_id:
        o.produtividade_setor_id != null ? Number(o.produtividade_setor_id) : null,
      tempo_disponivel_h_dia: o.tempo_disponivel ?? 8,
      minutos_disponiveis_dia:
        o.minutos_disponiveis_dia != null ? Number(o.minutos_disponiveis_dia) : null,
      productive: 0,
      stoppedNoService: 0,
      stoppedProblem: 0,
      stoppedOther: 0,
      travel: 0,
      total: 0,
    };
  }

  const bySector = {};
  for (const s of sectors) {
    bySector[s.id] = {
      sector: s,
      productive: 0,
      stoppedNoService: 0,
      stoppedProblem: 0,
      stoppedOther: 0,
      travel: 0,
      total: 0,
    };
  }

  for (const r of rows) {
    const m = sessionMinutesInRange(r, from, to, asOf);
    const c = classifySession(m);
    const oid = r.operator_id;
    const sid = r.sector_id;
    if (byOperator[oid]) {
      byOperator[oid].productive += c.productive;
      byOperator[oid].stoppedNoService += c.stoppedNoPenalty;
      byOperator[oid].stoppedProblem += c.stoppedProblem;
      byOperator[oid].stoppedOther += c.stoppedOther;
      byOperator[oid].travel += c.travel;
      byOperator[oid].total += c.total;
    }
    if (bySector[sid]) {
      bySector[sid].productive += c.productive;
      bySector[sid].stoppedNoService += c.stoppedNoPenalty;
      bySector[sid].stoppedProblem += c.stoppedProblem;
      bySector[sid].stoppedOther += c.stoppedOther;
      bySector[sid].travel += c.travel;
      bySector[sid].total += c.total;
    }
  }

  const operatorSummaries = Object.values(byOperator).map((x) => {
    const opCad = {
      tempo_disponivel: x.tempo_disponivel_h_dia,
      minutos_disponiveis_dia: x.minutos_disponiveis_dia,
    };
    const carga = cargaOperadorNoPeriodo(opCad, from, to);
    const eficiencia_carga_percent = eficienciaVsCargaOperador(x.productive, opCad, from, to);
    const opRow = {
      id: x.operator.id,
      produtividade_setor_id: x.produtividade_setor_id,
    };
    const { sector: secMeta } = resolverSetorMetaMetros(
      opRow,
      trabalhandoByOpSec,
      sectorsById
    );
    const metrosMeta =
      secMeta != null
        ? metaMetrosPeriodo(
            carga.minutos_disponiveis_periodo,
            secMeta.prod_metros_por_minuto,
            secMeta.prod_maquinas_equiv
          )
        : null;
    const metrosReal = Math.round((metrosReaisPorOp[x.operator.id] || 0) * 100) / 100;
    const produtividade_metros_percent =
      metrosMeta != null && metrosMeta > 0
        ? Number(((metrosReal / metrosMeta) * 100).toFixed(2))
        : null;
    return {
      operator: x.operator,
      productive: x.productive,
      stoppedNoService: x.stoppedNoService,
      stoppedProblem: x.stoppedProblem,
      stoppedOther: x.stoppedOther,
      travel: x.travel,
      total: x.total,
      tempo_disponivel_h_dia: x.tempo_disponivel_h_dia,
      minutos_disponiveis_dia_cadastro: x.minutos_disponiveis_dia,
      minutos_disponiveis_por_dia: carga.minutos_disponiveis_por_dia,
      minutos_disponiveis_periodo: carga.minutos_disponiveis_periodo,
      eficiencia_carga_percent,
      productivity: productivityRatio(x.productive, x.total),
      realEfficiency: realEfficiencyRatio(
        x.productive,
        x.total,
        x.stoppedNoService
      ),
      metros_meta_periodo: metrosMeta != null ? Math.round(metrosMeta * 100) / 100 : null,
      metros_reais_periodo: metrosReal,
      produtividade_metros_percent,
      produtividade_metros_setor_id: secMeta?.id ?? null,
      produtividade_metros_setor_nome: secMeta?.name ?? null,
    };
  });

  const sectorSummaries = Object.values(bySector).map((x) => ({
    ...x,
    productivity: productivityRatio(x.productive, x.total),
  }));

  res.json({
    from,
    to,
    operators: operatorSummaries,
    sectors: sectorSummaries,
  });
});

/** Dashboard: alertas parado, ranking, gargalos */
app.get("/api/dashboard", requireAdmin, (req, res) => {
  const { from, to } = req.query;
  const end = to || nowIso();
  const start =
    from ||
    new Date(new Date(end).getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const summary = db
    .prepare(
      `SELECT s.*, o.name AS operator_name, sec.name AS sector_name,
              ds.name AS destination_name
       FROM sessions s
       JOIN operators o ON o.id = s.operator_id
       JOIN sectors sec ON sec.id = s.sector_id
       LEFT JOIN sectors ds ON ds.id = s.destination_sector_id
       WHERE s.started_at < ? AND (s.ended_at IS NULL OR s.ended_at > ?)
       ORDER BY s.started_at ASC`
    )
    .all(end, start);

  const operators = db
    .prepare(
      `SELECT id, name, tempo_disponivel, minutos_disponiveis_dia FROM operators ORDER BY name`
    )
    .all();
  const sectors = db.prepare("SELECT id, name FROM sectors ORDER BY name").all();

  const byOperator = {};
  for (const o of operators) {
    byOperator[o.id] = {
      operator: { id: o.id, name: o.name },
      tempo_disponivel_h_dia: o.tempo_disponivel ?? 8,
      minutos_disponiveis_dia:
        o.minutos_disponiveis_dia != null ? Number(o.minutos_disponiveis_dia) : null,
      productive: 0,
      stoppedNoService: 0,
      stoppedProblem: 0,
      travel: 0,
      total: 0,
    };
  }

  const bySector = {};
  for (const s of sectors) {
    bySector[s.id] = { sector: s, productive: 0, stopped: 0, travel: 0, total: 0 };
  }

  for (const r of summary) {
    const m = sessionMinutesInRange(r, start, end, end);
    const c = classifySession(m);
    const oid = r.operator_id;
    const sid = r.sector_id;
    if (byOperator[oid]) {
      byOperator[oid].productive += c.productive;
      byOperator[oid].stoppedNoService += c.stoppedNoPenalty;
      byOperator[oid].stoppedProblem += c.stoppedProblem;
      byOperator[oid].travel += c.travel;
      byOperator[oid].total += c.total;
    }
    if (bySector[sid]) {
      bySector[sid].productive += c.productive;
      bySector[sid].stopped +=
        c.stoppedNoPenalty + c.stoppedProblem + c.stoppedOther;
      bySector[sid].travel += c.travel;
      bySector[sid].total += c.total;
    }
  }

  const ranking = Object.values(byOperator)
    .map((x) => {
      const opCad = {
        tempo_disponivel: x.tempo_disponivel_h_dia,
        minutos_disponiveis_dia: x.minutos_disponiveis_dia,
      };
      const carga = cargaOperadorNoPeriodo(opCad, start, end);
      const eficiencia_carga_percent = eficienciaVsCargaOperador(x.productive, opCad, start, end);
      return {
        operator: x.operator,
        productiveMinutes: x.productive,
        productivity: productivityRatio(x.productive, x.total),
        realEfficiency: realEfficiencyRatio(
          x.productive,
          x.total,
          x.stoppedNoService
        ),
        totalMinutes: x.total,
        tempo_disponivel_h_dia: x.tempo_disponivel_h_dia,
        minutos_disponiveis_dia_cadastro: x.minutos_disponiveis_dia,
        minutos_disponiveis_por_dia: carga.minutos_disponiveis_por_dia,
        minutos_disponiveis_periodo: carga.minutos_disponiveis_periodo,
        eficiencia_carga_percent,
      };
    })
    .sort((a, b) => (b.productiveMinutes || 0) - (a.productiveMinutes || 0));

  const bottleneckSectors = Object.values(bySector)
    .map((x) => ({
      sector: x.sector,
      stopRatio: x.total > 0 ? (x.stopped / x.total) * 100 : 0,
      travelRatio: x.total > 0 ? (x.travel / x.total) * 100 : 0,
      productiveRatio: x.total > 0 ? (x.productive / x.total) * 100 : 0,
      totalMinutes: x.total,
    }))
    .sort((a, b) => b.stopRatio - a.stopRatio);

  const status = db.prepare("SELECT id, name FROM operators ORDER BY name").all();
  const stoppedAlerts = [];
  for (const o of status) {
    const open = getOpenSession(o.id);
    if (open && open.situation === "parado") {
      const mins = minutesBetween(open.started_at, end);
      stoppedAlerts.push({
        operator: { id: o.id, name: o.name },
        since: open.started_at,
        minutesSoFar: Math.round(mins * 10) / 10,
        reason: open.stop_reason,
        sector: open.sector_name,
      });
    }
  }

  res.json({
    from: start,
    to: end,
    ranking,
    bottleneckSectors,
    stoppedAlerts,
  });
});

const __dirname = dirname(fileURLToPath(import.meta.url));
const clientDist = join(__dirname, "..", "..", "client", "dist");
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.sendFile(join(clientDist, "index.html"));
  });
}

const PORT = Number(process.env.PORT) || 3847;
const HOST = process.env.HOST || "0.0.0.0";
const server = app.listen(PORT, HOST, () => {
  console.log(`API em http://127.0.0.1:${PORT} (também escuta na rede local)`);
  if (existsSync(clientDist)) {
    console.log(`Interface em http://localhost:${PORT} (build do client em client/dist)`);
  }
});
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\n[ERRO] Porta ${PORT} já está em uso. Provavelmente há outro "npm run dev" aberto.\n` +
        `       Feche o outro terminal ou mate o processo Node, ou use outra porta:\n` +
        `       PowerShell:  $env:PORT=3848; npm run dev --prefix server\n`
    );
    process.exit(1);
  }
  throw err;
});
