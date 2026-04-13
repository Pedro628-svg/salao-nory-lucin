import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { minutosDisponiveisPorDiaEfetivo } from "./operatorMetrics.js";

export function getJwtSecret() {
  const s = process.env.JWT_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Defina JWT_SECRET com pelo menos 16 caracteres (variável de ambiente)."
    );
  }
  return "dev-insecure-jwt-secret-change-me";
}

/** Regista rotas de login e devolve middlewares Express. */
export function setupAuth(app, db) {
  const secret = () => getJwtSecret();

  function requireAdmin(req, res, next) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      return res
        .status(401)
        .json({ error: "Faça login no dashboard com a senha de gestão." });
    }
    try {
      const p = jwt.verify(auth.slice(7), secret());
      if (p.role !== "admin") {
        return res.status(403).json({ error: "Acesso restrito à gestão." });
      }
      next();
    } catch {
      return res
        .status(401)
        .json({ error: "Sessão expirada. Entre novamente no dashboard." });
    }
  }

  function requireOperator(req, res, next) {
    const auth = req.headers.authorization;
    if (!auth?.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Faça login com seu PIN." });
    }
    try {
      const p = jwt.verify(auth.slice(7), secret());
      if (p.role !== "operator") {
        return res.status(403).json({ error: "Use o aplicativo de operador." });
      }
      const oid = Number(p.operatorId);
      if (!oid) {
        return res.status(403).json({ error: "Token de operador inválido." });
      }
      req.operatorId = oid;
      next();
    } catch {
      return res.status(401).json({ error: "Sessão expirada. Entre novamente." });
    }
  }

  app.post("/api/auth/admin", (req, res) => {
    const password = req.body?.password;
    const row = db.prepare("SELECT password_hash FROM admin_auth WHERE id = 1").get();
    if (
      !row ||
      !bcrypt.compareSync(String(password ?? ""), row.password_hash)
    ) {
      return res.status(401).json({ error: "Senha incorreta." });
    }
    const token = jwt.sign({ role: "admin" }, secret(), { expiresIn: "8h" });
    res.json({ token });
  });

  app.post("/api/auth/operator", (req, res) => {
    const operatorId = Number(req.body?.operatorId);
    const pin = req.body?.pin;
    if (!operatorId || typeof pin !== "string" || pin.length < 4) {
      return res.status(400).json({
        error: "Escolha o operador e informe o PIN (mínimo 4 caracteres).",
      });
    }
    const row = db
      .prepare("SELECT pin_hash FROM operator_pin WHERE operator_id = ?")
      .get(operatorId);
    if (!row) {
      return res.status(401).json({ error: "PIN não configurado para este operador." });
    }
    if (!bcrypt.compareSync(pin, row.pin_hash)) {
      return res.status(401).json({ error: "PIN incorreto." });
    }
    const op = db
      .prepare(
        "SELECT id, name, tempo_disponivel, minutos_disponiveis_dia FROM operators WHERE id = ?"
      )
      .get(operatorId);
    if (!op) return res.status(404).json({ error: "Operador inválido." });
    const token = jwt.sign(
      { role: "operator", operatorId },
      secret(),
      { expiresIn: "12h" }
    );
    const minutosCargaDia =
      Math.round(
        minutosDisponiveisPorDiaEfetivo(
          op.minutos_disponiveis_dia,
          op.tempo_disponivel ?? 8
        ) * 10
      ) / 10;
    res.json({
      token,
      operator: {
        id: op.id,
        name: op.name,
        minutos_disponiveis_dia:
          op.minutos_disponiveis_dia != null ? Number(op.minutos_disponiveis_dia) : null,
        minutos_carga_dia: minutosCargaDia,
      },
    });
  });

  return { requireAdmin, requireOperator };
}
