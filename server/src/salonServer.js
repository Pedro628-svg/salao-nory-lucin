import express from "express";
import cors from "cors";
import multer from "multer";
import { existsSync, mkdirSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { initDb } from "./db.js";
import { setupAuth } from "./auth.js";
import {
  addMinutes,
  computeAvailableSlots,
  getSlotCount,
  hasConflict,
  isPastDateTime,
} from "./scheduler.js";
import {
  queueWhatsAppNotification,
  sendEmailConfirmation,
  sendReminder,
} from "./notifications.js";

const db = await initDb();
const app = express();
app.use(cors());
app.use(express.json());

const { requireAuth, requireAdmin } = setupAuth(app, db);
const __dirname = dirname(fileURLToPath(import.meta.url));
const uploadsDir = join(__dirname, "..", "uploads");
if (!existsSync(uploadsDir)) mkdirSync(uploadsDir, { recursive: true });
app.use("/uploads", express.static(uploadsDir));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = String(file.originalname || "").split(".").pop() || "jpg";
    cb(null, `${file.fieldname}-${Date.now()}.${ext.toLowerCase()}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) return cb(new Error("Envie apenas imagens."));
    return cb(null, true);
  },
});

function getBusinessHours() {
  return db
    .prepare("SELECT open_time, close_time FROM business_hours WHERE id = 1")
    .get();
}

function getSiteSettings() {
  return db
    .prepare(
      "SELECT salon_name, phone, whatsapp, location, logo_url, cover_url FROM site_settings WHERE id = 1"
    )
    .get();
}

function getScheduledAppointmentsByDate(date) {
  return db
    .prepare(
      "SELECT * FROM appointments WHERE date = ? AND status = 'scheduled' ORDER BY start_time"
    )
    .all(date);
}

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.get("/api/services", (_req, res) => {
  const items = db
    .prepare("SELECT id, name, duration_minutes, price FROM services ORDER BY name")
    .all();
  res.json(items);
});

app.post("/api/admin/services", requireAdmin, (req, res) => {
  const name = String(req.body?.name || "").trim();
  const duration = Number(req.body?.duration_minutes);
  const price =
    req.body?.price === null || req.body?.price === undefined || req.body?.price === ""
      ? null
      : Number(req.body.price);

  if (!name || Number.isNaN(duration) || duration < 30) {
    return res
      .status(400)
      .json({ error: "Nome e duração (mínimo 30 min) são obrigatórios." });
  }

  try {
    const inserted = db
      .prepare("INSERT INTO services (name, duration_minutes, price) VALUES (?, ?, ?)")
      .run(name, duration, Number.isNaN(price) ? null : price);
    const created = db.prepare("SELECT * FROM services WHERE id = ?").get(inserted.lastInsertRowid);
    return res.status(201).json(created);
  } catch (error) {
    if (String(error.message || error).includes("UNIQUE")) {
      return res.status(409).json({ error: "Já existe um serviço com este nome." });
    }
    throw error;
  }
});

app.put("/api/admin/services/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare("SELECT * FROM services WHERE id = ?").get(id);
  if (!row) return res.status(404).json({ error: "Serviço não encontrado." });

  const name = String(req.body?.name ?? row.name).trim();
  const duration = Number(req.body?.duration_minutes ?? row.duration_minutes);
  const price =
    req.body?.price === null || req.body?.price === ""
      ? null
      : Number(req.body?.price ?? row.price);
  if (!name || Number.isNaN(duration) || duration < 30) {
    return res.status(400).json({ error: "Dados do serviço inválidos." });
  }

  db.prepare("UPDATE services SET name = ?, duration_minutes = ?, price = ? WHERE id = ?").run(
    name,
    duration,
    Number.isNaN(price) ? null : price,
    id
  );
  return res.json(db.prepare("SELECT * FROM services WHERE id = ?").get(id));
});

app.delete("/api/admin/services/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const inUse = db
    .prepare("SELECT COUNT(*) AS total FROM appointments WHERE service_id = ?")
    .get(id);
  if (inUse && Number(inUse.total) > 0) {
    return res.status(400).json({ error: "Serviço já possui agendamentos vinculados." });
  }
  db.prepare("DELETE FROM services WHERE id = ?").run(id);
  return res.json({ ok: true });
});

app.get("/api/settings/hours", (_req, res) => res.json(getBusinessHours()));
app.get("/api/settings/site", (_req, res) => res.json(getSiteSettings()));

app.put("/api/admin/settings/hours", requireAdmin, (req, res) => {
  const open = String(req.body?.open_time || "");
  const close = String(req.body?.close_time || "");
  if (!/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close) || open >= close) {
    return res.status(400).json({ error: "Horário de funcionamento inválido." });
  }
  db.prepare("UPDATE business_hours SET open_time = ?, close_time = ? WHERE id = 1").run(
    open,
    close
  );
  return res.json(getBusinessHours());
});

app.put("/api/admin/settings/site", requireAdmin, (req, res) => {
  const salonName = String(req.body?.salon_name || "").trim();
  const phone = String(req.body?.phone || "").trim();
  const whatsapp = String(req.body?.whatsapp || "").trim();
  const location = String(req.body?.location || "").trim();

  if (!salonName || !phone || !whatsapp || !location) {
    return res.status(400).json({
      error: "Preencha nome do salão, telefone, WhatsApp e localização.",
    });
  }

  db.prepare(
    "UPDATE site_settings SET salon_name = ?, phone = ?, whatsapp = ?, location = ? WHERE id = 1"
  ).run(salonName, phone, whatsapp, location);
  return res.json(getSiteSettings());
});

app.post(
  "/api/admin/settings/media",
  requireAdmin,
  upload.fields([
    { name: "logo", maxCount: 1 },
    { name: "cover", maxCount: 1 },
  ]),
  (req, res) => {
    const files = req.files || {};
    const logo = files.logo?.[0];
    const cover = files.cover?.[0];
    const current = getSiteSettings();
    const logoUrl = logo ? `/uploads/${logo.filename}` : current.logo_url ?? null;
    const coverUrl = cover ? `/uploads/${cover.filename}` : current.cover_url ?? null;
    db.prepare("UPDATE site_settings SET logo_url = ?, cover_url = ? WHERE id = 1").run(
      logoUrl,
      coverUrl
    );
    return res.json(getSiteSettings());
  }
);

app.get("/api/appointments/availability", (req, res) => {
  const serviceId = Number(req.query.serviceId);
  const date = String(req.query.date || "");
  if (!serviceId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: "Informe serviceId e date (YYYY-MM-DD)." });
  }

  const service = db
    .prepare("SELECT id, duration_minutes FROM services WHERE id = ?")
    .get(serviceId);
  if (!service) return res.status(404).json({ error: "Serviço não encontrado." });

  const hours = getBusinessHours();
  const scheduled = getScheduledAppointmentsByDate(date);
  const slots = computeAvailableSlots({
    openTime: hours.open_time,
    closeTime: hours.close_time,
    serviceDurationMinutes: service.duration_minutes,
    appointments: scheduled,
  }).filter((slot) => !isPastDateTime(date, slot.startTime));

  return res.json({
    date,
    serviceId,
    durationMinutes: service.duration_minutes,
    slotMinutes: 30,
    occupiedSlots: getSlotCount(service.duration_minutes),
    slots,
  });
});

app.post("/api/appointments", requireAuth, (req, res) => {
  if (req.user.role !== "client") {
    return res.status(403).json({ error: "Apenas clientes podem criar agendamentos." });
  }

  const serviceId = Number(req.body?.service_id);
  const date = String(req.body?.date || "");
  const startTime = String(req.body?.start_time || "");
  const notes = req.body?.notes ? String(req.body.notes).trim() : null;

  if (!serviceId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(startTime)) {
    return res.status(400).json({ error: "Dados do agendamento inválidos." });
  }
  if (isPastDateTime(date, startTime)) {
    return res.status(400).json({ error: "Não é possível agendar em horário passado." });
  }

  const service = db
    .prepare("SELECT id, name, duration_minutes FROM services WHERE id = ?")
    .get(serviceId);
  if (!service) return res.status(404).json({ error: "Serviço não encontrado." });

  const hours = getBusinessHours();
  const endTime = addMinutes(startTime, getSlotCount(service.duration_minutes) * 30);
  if (startTime < hours.open_time || endTime > hours.close_time) {
    return res.status(400).json({ error: "Horário fora do funcionamento do salão." });
  }

  const scheduled = getScheduledAppointmentsByDate(date);
  if (hasConflict(scheduled, startTime, endTime)) {
    return res.status(409).json({ error: "Conflito: horário já ocupado." });
  }

  const createdAt = new Date().toISOString();
  const insert = db
    .prepare(
      `INSERT INTO appointments
      (user_id, service_id, date, start_time, end_time, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, serviceId, date, startTime, endTime, notes, createdAt);

  const created = db
    .prepare(
      `SELECT a.*, s.name AS service_name, s.duration_minutes, u.name AS user_name, u.email AS user_email
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN users u ON u.id = a.user_id
       WHERE a.id = ?`
    )
    .get(insert.lastInsertRowid);

  sendEmailConfirmation(created);
  queueWhatsAppNotification({
    channel: "whatsapp",
    type: "booking_confirmation",
    appointmentId: created.id,
    to: created.user_email,
  });
  db.prepare("UPDATE appointments SET confirmation_sent_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    created.id
  );

  return res.status(201).json(created);
});

app.get("/api/my-appointments", requireAuth, (req, res) => {
  if (req.user.role !== "client") return res.status(403).json({ error: "Acesso negado." });
  const rows = db
    .prepare(
      `SELECT a.*, s.name AS service_name, s.duration_minutes, s.price
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE a.user_id = ?
       ORDER BY a.date DESC, a.start_time DESC`
    )
    .all(req.user.id);
  return res.json(rows);
});

app.get("/api/admin/appointments", requireAdmin, (req, res) => {
  const date = req.query.date ? String(req.query.date) : null;
  const sql = `
    SELECT a.*, s.name AS service_name, s.duration_minutes, u.name AS user_name, u.email AS user_email
    FROM appointments a
    JOIN services s ON s.id = a.service_id
    JOIN users u ON u.id = a.user_id
    ${date ? "WHERE a.date = ?" : ""}
    ORDER BY a.date ASC, a.start_time ASC
  `;
  const rows = date ? db.prepare(sql).all(date) : db.prepare(sql).all();
  return res.json(rows);
});

setInterval(() => {
  const now = new Date();
  const in60 = new Date(now.getTime() + 60 * 60 * 1000);
  const today = now.toISOString().slice(0, 10);
  const currentTime = now.toTimeString().slice(0, 5);
  const limitTime = in60.toTimeString().slice(0, 5);

  const rows = db
    .prepare(
      `SELECT a.*, s.name AS service_name, u.name AS user_name, u.email AS user_email
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN users u ON u.id = a.user_id
       WHERE a.status = 'scheduled'
         AND a.date = ?
         AND a.reminder_sent_at IS NULL
         AND a.start_time BETWEEN ? AND ?`
    )
    .all(today, currentTime, limitTime);

  for (const appointment of rows) {
    sendReminder(appointment);
    db.prepare("UPDATE appointments SET reminder_sent_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      appointment.id
    );
  }
}, 60 * 1000);

const clientDist = join(__dirname, "..", "..", "client", "dist");
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    return res.sendFile(join(clientDist, "index.html"));
  });
}

const PORT = Number(process.env.PORT || 3847);
const HOST = process.env.HOST || "0.0.0.0";
app.listen(PORT, HOST, () => {
  console.log(`API salão em http://127.0.0.1:${PORT}`);
});
