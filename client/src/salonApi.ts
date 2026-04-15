const base = "";
const TOKEN_KEY = "salon_token";

export type User = {
  id: number;
  name: string;
  email: string;
  role: "admin" | "client";
};

export type Service = {
  id: number;
  name: string;
  duration_minutes: number;
  price: number | null;
};

export type Appointment = {
  id: number;
  date: string;
  start_time: string;
  end_time: string;
  status: string;
  service_name: string;
  user_name?: string;
  user_email?: string;
};

export type Availability = {
  slots: Array<{ startTime: string; endTime: string; occupiedSlots: number }>;
};

export type SiteSettings = {
  salon_name: string;
  phone: string;
  whatsapp: string;
  location: string;
  logo_url?: string | null;
  cover_url?: string | null;
};

function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
}

function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || {});
  if (!headers.has("Content-Type") && init?.body) {
    headers.set("Content-Type", "application/json");
  }
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${base}${path}`, { ...init, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Erro de requisição");
  return data as T;
}

export async function register(name: string, email: string, password: string) {
  const result = await request<{ token: string; user: User }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ name, email, password }),
  });
  setToken(result.token);
  return result.user;
}

export async function login(email: string, password: string) {
  const result = await request<{ token: string; user: User }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  setToken(result.token);
  return result.user;
}

export function me() {
  return request<{ user: User }>("/api/auth/me").then((r) => r.user);
}

export function listServices() {
  return request<Service[]>("/api/services");
}

export function listAvailability(serviceId: number, date: string) {
  return request<Availability>(`/api/appointments/availability?serviceId=${serviceId}&date=${date}`);
}

export function createAppointment(serviceId: number, date: string, startTime: string) {
  return request<Appointment>("/api/appointments", {
    method: "POST",
    body: JSON.stringify({ service_id: serviceId, date, start_time: startTime }),
  });
}

export function listMyAppointments() {
  return request<Appointment[]>("/api/my-appointments");
}

export function listAdminAppointments(date?: string) {
  return request<Appointment[]>(`/api/admin/appointments${date ? `?date=${date}` : ""}`);
}

export function listHours() {
  return request<{ open_time: string; close_time: string }>("/api/settings/hours");
}

export function listSiteSettings() {
  return request<SiteSettings>("/api/settings/site");
}

export function updateHours(open_time: string, close_time: string) {
  return request<{ open_time: string; close_time: string }>("/api/admin/settings/hours", {
    method: "PUT",
    body: JSON.stringify({ open_time, close_time }),
  });
}

export function updateSiteSettings(payload: SiteSettings) {
  return request<SiteSettings>("/api/admin/settings/site", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export async function uploadSiteMedia(payload: { logo?: File | null; cover?: File | null }) {
  const formData = new FormData();
  if (payload.logo) formData.append("logo", payload.logo);
  if (payload.cover) formData.append("cover", payload.cover);

  const headers = new Headers();
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${base}/api/admin/settings/media`, {
    method: "POST",
    headers,
    body: formData,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Erro ao enviar imagens");
  return data as SiteSettings;
}

export function createService(payload: { name: string; duration_minutes: number; price?: number }) {
  return request<Service>("/api/admin/services", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateService(id: number, payload: { name: string; duration_minutes: number; price?: number }) {
  return request<Service>(`/api/admin/services/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function deleteService(id: number) {
  return request<{ ok: true }>(`/api/admin/services/${id}`, { method: "DELETE" });
}
