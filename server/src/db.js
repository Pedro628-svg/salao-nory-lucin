// Build "asm" = sem ficheiro .wasm (o pacote npm não inclui sql-wasm.wasm)
import initSqlJs from "sql.js/dist/sql-asm.js";
import bcrypt from "bcryptjs";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR
  ? process.env.DATA_DIR
  : join(__dirname, "..", "data");
const dbPath = join(dataDir, "producao.sqlite");

function persistDb(native) {
  writeFileSync(dbPath, Buffer.from(native.export()));
}

function normalizeRow(obj) {
  if (!obj) return undefined;
  const o = {};
  for (const k of Object.keys(obj)) {
    let v = obj[k];
    if (typeof v === "bigint") v = Number(v);
    o[k] = v;
  }
  return o;
}

function createDbApi(native) {
  return {
    prepare(sql) {
      return {
        get(...params) {
          const stmt = native.prepare(sql);
          try {
            if (params.length) stmt.bind(params);
            if (!stmt.step()) return undefined;
            return normalizeRow(stmt.getAsObject());
          } finally {
            stmt.free();
          }
        },
        all(...params) {
          const stmt = native.prepare(sql);
          const rows = [];
          try {
            if (params.length) stmt.bind(params);
            while (stmt.step()) rows.push(normalizeRow(stmt.getAsObject()));
            return rows;
          } finally {
            stmt.free();
          }
        },
        run(...params) {
          if (params.length) native.run(sql, params);
          else native.run(sql);
          persistDb(native);
          const r = native.exec("SELECT last_insert_rowid() AS id");
          const id =
            r.length && r[0].values?.length ? r[0].values[0][0] : 0;
          return { lastInsertRowid: Number(id) };
        },
      };
    },
  };
}

export async function initDb() {
  if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });

  const SQL = await initSqlJs();

  const buffer = existsSync(dbPath) ? readFileSync(dbPath) : null;
  const native = buffer ? new SQL.Database(buffer) : new SQL.Database();

  native.run("PRAGMA foreign_keys = ON");

  native.exec(`
    CREATE TABLE IF NOT EXISTS operators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS sectors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER NOT NULL,
      sector_id INTEGER NOT NULL,
      situation TEXT NOT NULL CHECK (situation IN ('trabalhando', 'parado', 'deslocado')),
      stop_reason TEXT CHECK (stop_reason IS NULL OR stop_reason IN ('falta_servico', 'problema')),
      destination_sector_id INTEGER,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      duration_minutes REAL,
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (sector_id) REFERENCES sectors(id),
      FOREIGN KEY (destination_sector_id) REFERENCES sectors(id)
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_operator_started ON sessions(operator_id, started_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_ended ON sessions(ended_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_sector ON sessions(sector_id);

    CREATE TABLE IF NOT EXISTS platforms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS machines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS occurrence_reasons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS production_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operator_id INTEGER NOT NULL,
      sector_id INTEGER NOT NULL,
      lote TEXT NOT NULL,
      metros REAL NOT NULL,
      paineis INTEGER NOT NULL,
      platform_id INTEGER,
      machine_id INTEGER,
      conserto INTEGER NOT NULL DEFAULT 0,
      occurrence_reason_id INTEGER,
      occurrence_note TEXT,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      duration_minutes REAL,
      FOREIGN KEY (operator_id) REFERENCES operators(id),
      FOREIGN KEY (sector_id) REFERENCES sectors(id),
      FOREIGN KEY (platform_id) REFERENCES platforms(id),
      FOREIGN KEY (machine_id) REFERENCES machines(id),
      FOREIGN KEY (occurrence_reason_id) REFERENCES occurrence_reasons(id)
    );

    CREATE INDEX IF NOT EXISTS idx_prodlog_operator_started ON production_logs(operator_id, started_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_prodlog_open_op_machine
      ON production_logs(operator_id, machine_id)
      WHERE ended_at IS NULL AND machine_id IS NOT NULL;
  `);

  const countRes = native.exec("SELECT COUNT(*) AS c FROM operators");
  const count =
    countRes.length && countRes[0].values?.length
      ? Number(countRes[0].values[0][0])
      : 0;

  if (count === 0) {
    for (const n of ["Tayza", "Brayan", "Kauã", "Felipe"]) {
      native.run("INSERT INTO operators (name) VALUES (?)", [n]);
    }
    for (const n of ["Impressão", "Calandra", "Corte", "Costura", "Expedição"]) {
      native.run("INSERT INTO sectors (name) VALUES (?)", [n]);
    }
    persistDb(native);
  }

  const platformCount = native.exec("SELECT COUNT(*) AS c FROM platforms");
  const pc =
    platformCount.length && platformCount[0].values?.length
      ? Number(platformCount[0].values[0][0])
      : 0;
  if (pc === 0) {
    for (const n of ["CONS", "RDP ML", "ML", "BORA ML", "SHOPEE", "CONS LONA"]) {
      native.run("INSERT INTO platforms (name) VALUES (?)", [n]);
    }
    persistDb(native);
  }

  const machineCount = native.exec("SELECT COUNT(*) AS c FROM machines");
  const mc =
    machineCount.length && machineCount[0].values?.length
      ? Number(machineCount[0].values[0][0])
      : 0;
  if (mc === 0) {
    for (const n of ["5", "6"]) {
      native.run("INSERT INTO machines (name) VALUES (?)", [n]);
    }
    persistDb(native);
  }

  const occCount = native.exec("SELECT COUNT(*) AS c FROM occurrence_reasons");
  const oc =
    occCount.length && occCount[0].values?.length
      ? Number(occCount[0].values[0][0])
      : 0;
  if (oc === 0) {
    for (const n of ["Início", "Parou", "Voltou", "Ajuste", "Retrabalho", "Outro"]) {
      native.run("INSERT INTO occurrence_reasons (name) VALUES (?)", [n]);
    }
    persistDb(native);
  }

  native.exec(`
    CREATE TABLE IF NOT EXISTS admin_auth (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS operator_pin (
      operator_id INTEGER PRIMARY KEY,
      pin_hash TEXT NOT NULL,
      FOREIGN KEY (operator_id) REFERENCES operators(id)
    );
  `);

  const db = createDbApi(native);

  const opCols = db.prepare("PRAGMA table_info(operators)").all();
  const opColNames = new Set(opCols.map((c) => c.name));
  if (!opColNames.has("tempo_disponivel")) {
    db.prepare("ALTER TABLE operators ADD COLUMN tempo_disponivel REAL DEFAULT 8").run();
  }
  if (!opColNames.has("tempo_produzido")) {
    db.prepare("ALTER TABLE operators ADD COLUMN tempo_produzido REAL DEFAULT 0").run();
  }
  if (!opColNames.has("pecas_produzidas")) {
    db.prepare("ALTER TABLE operators ADD COLUMN pecas_produzidas INTEGER DEFAULT 0").run();
  }
  if (!opColNames.has("minutos_disponiveis_dia")) {
    db.prepare("ALTER TABLE operators ADD COLUMN minutos_disponiveis_dia REAL").run();
  }
  if (!opColNames.has("produtividade_setor_id")) {
    db.prepare(
      "ALTER TABLE operators ADD COLUMN produtividade_setor_id INTEGER REFERENCES sectors(id)"
    ).run();
  }

  const secCols = db.prepare("PRAGMA table_info(sectors)").all();
  const secColNames = new Set(secCols.map((c) => c.name));
  if (!secColNames.has("prod_metros_por_minuto")) {
    db.prepare("ALTER TABLE sectors ADD COLUMN prod_metros_por_minuto REAL").run();
  }
  if (!secColNames.has("prod_maquinas_equiv")) {
    db.prepare("ALTER TABLE sectors ADD COLUMN prod_maquinas_equiv REAL").run();
  }

  db.prepare(
    `UPDATE sectors SET prod_metros_por_minuto = 1.2, prod_maquinas_equiv = 2
     WHERE name = 'Impressão'
       AND prod_metros_por_minuto IS NULL
       AND prod_maquinas_equiv IS NULL`
  ).run();

  const adminCount = db.prepare("SELECT COUNT(*) AS c FROM admin_auth").get();
  if (!adminCount || adminCount.c === 0) {
    const pw = process.env.ADMIN_PASSWORD || "admin123";
    const hash = bcrypt.hashSync(String(pw), 10);
    db.prepare("INSERT INTO admin_auth (id, password_hash) VALUES (1, ?)").run(hash);
  }

  const opList = db.prepare("SELECT id FROM operators").all();
  const defaultPin = process.env.OPERATOR_DEFAULT_PIN || "1234";
  for (const op of opList) {
    const hasPin = db
      .prepare("SELECT operator_id FROM operator_pin WHERE operator_id = ?")
      .get(op.id);
    if (!hasPin) {
      const ph = bcrypt.hashSync(String(defaultPin), 10);
      db
        .prepare("INSERT INTO operator_pin (operator_id, pin_hash) VALUES (?, ?)")
        .run(op.id, ph);
    }
  }

  return db;
}
