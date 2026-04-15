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
const dbPath = join(dataDir, "salon.sqlite");

function persistDb(native) {
  writeFileSync(dbPath, Buffer.from(native.export()));
}

function normalizeRow(obj) {
  if (!obj) return undefined;
  const normalized = {};
  for (const key of Object.keys(obj)) {
    const value = obj[key];
    normalized[key] = typeof value === "bigint" ? Number(value) : value;
  }
  return normalized;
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
          const result = native.exec("SELECT last_insert_rowid() AS id");
          const id =
            result.length && result[0].values?.length ? result[0].values[0][0] : 0;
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
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'client')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
      price REAL
    );

    CREATE TABLE IF NOT EXISTS business_hours (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      open_time TEXT NOT NULL,
      close_time TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      salon_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      whatsapp TEXT NOT NULL,
      location TEXT NOT NULL,
      logo_url TEXT,
      cover_url TEXT
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
      notes TEXT,
      confirmation_sent_at TEXT,
      reminder_sent_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (service_id) REFERENCES services(id)
    );

    CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(date);
    CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments(status);
  `);

  const db = createDbApi(native);

  const now = new Date().toISOString();
  const adminExists = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get();
  if (!adminExists) {
    db.prepare(
      "INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'admin', ?)"
    ).run(
      "Admin Salão",
      process.env.ADMIN_EMAIL || "admin@salao.local",
      bcrypt.hashSync(process.env.ADMIN_PASSWORD || "admin123", 10),
      now
    );
  }

  const hours = db.prepare("SELECT id FROM business_hours WHERE id = 1").get();
  if (!hours) {
    db.prepare(
      "INSERT INTO business_hours (id, open_time, close_time) VALUES (1, '08:00', '18:00')"
    ).run();
  }

  const siteSettings = db.prepare("SELECT id FROM site_settings WHERE id = 1").get();
  if (!siteSettings) {
    db.prepare(
      `INSERT INTO site_settings (id, salon_name, phone, whatsapp, location, logo_url, cover_url)
       VALUES (1, 'Salao Nory e Luci-n', '(18) 99646-7127', '(18) 99646-7127', 'Centro, Birigui - SP', NULL, NULL)`
    ).run();
  }

  const siteCols = db.prepare("PRAGMA table_info(site_settings)").all();
  const siteColNames = new Set(siteCols.map((column) => column.name));
  if (!siteColNames.has("logo_url")) {
    db.prepare("ALTER TABLE site_settings ADD COLUMN logo_url TEXT").run();
  }
  if (!siteColNames.has("cover_url")) {
    db.prepare("ALTER TABLE site_settings ADD COLUMN cover_url TEXT").run();
  }

  const serviceCount = db.prepare("SELECT COUNT(*) AS count FROM services").get();
  if (!serviceCount || Number(serviceCount.count) === 0) {
    db.prepare(
      "INSERT INTO services (name, duration_minutes, price) VALUES (?, ?, ?)"
    ).run("Escova", 60, 70);
    db.prepare(
      "INSERT INTO services (name, duration_minutes, price) VALUES (?, ?, ?)"
    ).run("Progressiva", 120, 250);
    db.prepare(
      "INSERT INTO services (name, duration_minutes, price) VALUES (?, ?, ?)"
    ).run("Manicure", 45, 45);
  }

  return db;
}
