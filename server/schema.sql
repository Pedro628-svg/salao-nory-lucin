-- Estrutura lógica (SQLite). Dados em server/data/producao.sqlite após primeira execução.

CREATE TABLE operators (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  tempo_disponivel REAL DEFAULT 8,
  tempo_produzido REAL DEFAULT 0,
  pecas_produzidas INTEGER DEFAULT 0
);

CREATE TABLE sectors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

-- Cada linha = um bloco INICIAR→FINALIZAR (ended_at NULL = aberto)
CREATE TABLE sessions (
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

CREATE INDEX idx_sessions_operator_started ON sessions(operator_id, started_at);
CREATE INDEX idx_sessions_ended ON sessions(ended_at);
CREATE INDEX idx_sessions_sector ON sessions(sector_id);

-- Senha de gestão (dashboard): uma linha id=1
CREATE TABLE admin_auth (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL
);

-- PIN por operador (hash bcrypt)
CREATE TABLE operator_pin (
  operator_id INTEGER PRIMARY KEY,
  pin_hash TEXT NOT NULL,
  FOREIGN KEY (operator_id) REFERENCES operators(id)
);
