import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("Configure JWT_SECRET com pelo menos 16 caracteres.");
  }
  return "dev-salon-secret-change-me";
}

function getBearerToken(req) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) return null;
  return auth.slice(7);
}

export function setupAuth(app, db) {
  const secret = getJwtSecret();

  function issueToken(user) {
    return jwt.sign(
      { id: user.id, role: user.role, email: user.email, name: user.name },
      secret,
      { expiresIn: "12h" }
    );
  }

  function requireAuth(req, res, next) {
    const token = getBearerToken(req);
    if (!token) return res.status(401).json({ error: "Autenticação necessária." });
    try {
      req.user = jwt.verify(token, secret);
      return next();
    } catch {
      return res.status(401).json({ error: "Sessão expirada. Faça login novamente." });
    }
  }

  function requireAdmin(req, res, next) {
    return requireAuth(req, res, () => {
      if (req.user.role !== "admin") {
        return res.status(403).json({ error: "Área restrita ao administrador." });
      }
      return next();
    });
  }

  app.post("/api/auth/register", (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!name || !email || password.length < 6) {
      return res.status(400).json({
        error: "Informe nome, e-mail válido e senha com pelo menos 6 caracteres.",
      });
    }

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
    if (existing) return res.status(409).json({ error: "E-mail já cadastrado." });

    const createdAt = new Date().toISOString();
    const insert = db
      .prepare(
        "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'client', ?)"
      )
      .run(name, email, bcrypt.hashSync(password, 10), createdAt);

    const user = db
      .prepare("SELECT id, name, email, role FROM users WHERE id = ?")
      .get(insert.lastInsertRowid);
    return res.status(201).json({ token: issueToken(user), user });
  });

  app.post("/api/auth/login", (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");
    if (!email || !password) {
      return res.status(400).json({ error: "E-mail e senha são obrigatórios." });
    }

    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: "Credenciais inválidas." });
    }

    const safeUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    return res.json({ token: issueToken(safeUser), user: safeUser });
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    const user = db
      .prepare("SELECT id, name, email, role FROM users WHERE id = ?")
      .get(Number(req.user.id));
    if (!user) return res.status(404).json({ error: "Usuário não encontrado." });
    return res.json({ user });
  });

  return { requireAuth, requireAdmin };
}
