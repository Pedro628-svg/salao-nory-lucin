import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  Appointment,
  Service,
  SiteSettings,
  User,
  clearSession,
  createAppointment,
  createService,
  deleteService,
  listAdminAppointments,
  listAvailability,
  listHours,
  listSiteSettings,
  listMyAppointments,
  listServices,
  login,
  me,
  register,
  updateHours,
  updateSiteSettings,
  uploadSiteMedia,
  updateService,
} from "./salonApi";

type Feedback = { type: "ok" | "error"; text: string } | null;

const today = new Date().toISOString().slice(0, 10);

export default function App() {
  const [services, setServices] = useState<Service[]>([]);
  const [hours, setHours] = useState({ open_time: "08:00", close_time: "18:00" });
  const [siteSettings, setSiteSettings] = useState<SiteSettings>({
    salon_name: "Salao Nory e Luci-n",
    phone: "(18) 99646-7127",
    whatsapp: "(18) 99646-7127",
    location: "Centro, Birigui - SP",
  });
  const [user, setUser] = useState<User | null>(null);
  const [myAppointments, setMyAppointments] = useState<Appointment[]>([]);
  const [adminAppointments, setAdminAppointments] = useState<Appointment[]>([]);
  const [availability, setAvailability] = useState<{
    startTime: string;
    endTime: string;
    occupiedSlots: number;
  }[]>([]);
  const [selectedServiceId, setSelectedServiceId] = useState<number>(0);
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedTime, setSelectedTime] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [loading, setLoading] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");

  useEffect(() => {
    boot();
  }, []);

  const selectedService = useMemo(
    () => services.find((service) => service.id === selectedServiceId),
    [services, selectedServiceId]
  );

  async function boot() {
    try {
      const [srv, hrs, site] = await Promise.all([listServices(), listHours(), listSiteSettings()]);
      setServices(srv);
      if (srv.length > 0) setSelectedServiceId(srv[0].id);
      setHours(hrs);
      setSiteSettings(site);
      try {
        const currentUser = await me();
        setUser(currentUser);
      } catch {
        setUser(null);
      }
    } catch (error) {
      setFeedback({ type: "error", text: String((error as Error).message) });
    }
  }

  async function loadAvailability(serviceId: number, date: string) {
    if (!serviceId || !date) return;
    setLoading(true);
    try {
      const data = await listAvailability(serviceId, date);
      setAvailability(data.slots);
      setSelectedTime("");
    } catch (error) {
      setFeedback({ type: "error", text: String((error as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAvailability(selectedServiceId, selectedDate);
  }, [selectedServiceId, selectedDate]);

  useEffect(() => {
    if (user?.role === "client") {
      listMyAppointments().then(setMyAppointments).catch(() => setMyAppointments([]));
    }
    if (user?.role === "admin") {
      listAdminAppointments().then(setAdminAppointments).catch(() => setAdminAppointments([]));
    }
  }, [user]);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") || "");
    const password = String(formData.get("password") || "");
    const name = String(formData.get("name") || "");
    setLoading(true);
    setFeedback(null);
    try {
      const authUser =
        authMode === "register"
          ? await register(name, email, password)
          : await login(email, password);
      setUser(authUser);
      setFeedback({ type: "ok", text: `Bem-vindo(a), ${authUser.name}.` });
    } catch (error) {
      setFeedback({ type: "error", text: String((error as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  async function handleSchedule() {
    if (!selectedServiceId || !selectedDate || !selectedTime) return;
    setLoading(true);
    setFeedback(null);
    try {
      await createAppointment(selectedServiceId, selectedDate, selectedTime);
      setFeedback({ type: "ok", text: "Agendamento confirmado! Verifique sua confirmação." });
      setSelectedTime("");
      await loadAvailability(selectedServiceId, selectedDate);
      if (user?.role === "client") setMyAppointments(await listMyAppointments());
    } catch (error) {
      setFeedback({ type: "error", text: String((error as Error).message) });
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    clearSession();
    setUser(null);
    setMyAppointments([]);
    setAdminAppointments([]);
  }

  function goToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-950 via-slate-900 to-black px-4 py-8 text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="sticky top-3 z-20 rounded-2xl border border-slate-800 bg-slate-900/85 p-5 shadow-xl backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {siteSettings.logo_url ? (
                <img
                  src={siteSettings.logo_url}
                  alt="Logo do salão"
                  className="h-14 w-14 rounded-full border border-slate-700 object-cover"
                />
              ) : null}
              <div>
              <h1 className="text-2xl font-bold tracking-wide">{siteSettings.salon_name}</h1>
              <p className="text-sm text-slate-400">
                Agendamento profissional com controle completo de agenda.
              </p>
              </div>
            </div>
            <nav className="hidden items-center gap-2 md:flex">
              <button onClick={() => goToSection("inicio")} className="rounded-lg px-3 py-2 text-sm hover:bg-slate-800">Início</button>
              <button onClick={() => goToSection("servicos")} className="rounded-lg px-3 py-2 text-sm hover:bg-slate-800">Serviços</button>
              <button onClick={() => goToSection("agendar")} className="rounded-lg px-3 py-2 text-sm hover:bg-slate-800">Agenda</button>
              <button onClick={() => goToSection("sobre")} className="rounded-lg px-3 py-2 text-sm hover:bg-slate-800">Sobre</button>
              <button onClick={() => goToSection("contato")} className="rounded-lg px-3 py-2 text-sm hover:bg-slate-800">Contato</button>
            </nav>
            <div className="flex items-center gap-3 text-sm">
              {user ? (
                <>
                  <span className="rounded-full bg-emerald-600/20 px-3 py-1 text-emerald-300">
                    {user.name} ({user.role})
                  </span>
                  <button
                    onClick={handleLogout}
                    className="rounded-lg border border-slate-700 px-4 py-2 hover:bg-slate-800"
                  >
                    Sair
                  </button>
                </>
              ) : (
                <span className="text-slate-400">Faça login para agendar</span>
              )}
            </div>
          </div>
        </header>

        <section
          id="inicio"
          className="relative overflow-hidden rounded-2xl border border-amber-700/30 bg-gradient-to-br from-amber-900/30 via-slate-900 to-slate-950 p-8 shadow-2xl"
          style={
            siteSettings.cover_url
              ? {
                  backgroundImage: `linear-gradient(rgba(2,6,23,.72), rgba(2,6,23,.82)), url(${siteSettings.cover_url})`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }
              : undefined
          }
        >
          <div className="absolute -right-14 -top-14 h-44 w-44 rounded-full bg-amber-500/10 blur-3xl" />
          <p className="text-xs uppercase tracking-[0.35em] text-amber-300">Salão Premium</p>
          <h2 className="mt-3 max-w-2xl text-3xl font-bold leading-tight md:text-4xl">
            O estilo que transforma com atendimento profissional e agendamento fácil.
          </h2>
          <p className="mt-3 max-w-2xl text-slate-300">
            Escolha seu serviço, data e horário em poucos cliques. Uma experiência elegante,
            rápida e feita para funcionar no celular.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              onClick={() => goToSection("agendar")}
              className="rounded-xl bg-amber-500 px-5 py-3 font-semibold text-slate-900 hover:bg-amber-400"
            >
              Agendar agora
            </button>
            <button
              onClick={() => goToSection("sobre")}
              className="rounded-xl border border-slate-700 px-5 py-3 font-semibold hover:bg-slate-800"
            >
              Conhecer o salão
            </button>
          </div>
        </section>

        {feedback && (
          <div
            className={`rounded-lg border p-3 text-sm ${
              feedback.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/10 text-rose-300"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <section id="servicos" className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <h2 className="mb-3 text-xl font-semibold">Serviços</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {services.map((service) => (
                  <button
                    key={service.id}
                    onClick={() => setSelectedServiceId(service.id)}
                    className={`rounded-xl border p-4 text-left transition ${
                      selectedServiceId === service.id
                        ? "border-cyan-500 bg-cyan-500/10"
                        : "border-slate-700 hover:border-slate-500"
                    }`}
                  >
                    <p className="font-medium">{service.name}</p>
                    <p className="text-sm text-slate-400">
                      {service.duration_minutes} min
                      {service.price ? ` • R$ ${service.price.toFixed(2)}` : ""}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div id="agendar" className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
              <h2 className="mb-4 text-xl font-semibold">Agendar horário</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  Data
                  <input
                    type="date"
                    value={selectedDate}
                    min={today}
                    onChange={(event) => setSelectedDate(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                  />
                </label>
                <div className="text-sm">
                  <p>Funcionamento</p>
                  <p className="mt-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2">
                    {hours.open_time} às {hours.close_time}
                  </p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {loading && <p className="col-span-full text-sm text-slate-400">Carregando horários...</p>}
                {!loading &&
                  availability.map((slot) => (
                    <button
                      key={slot.startTime}
                      onClick={() => setSelectedTime(slot.startTime)}
                      className={`rounded-lg border px-2 py-2 text-sm ${
                        selectedTime === slot.startTime
                          ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                          : "border-slate-700 hover:border-slate-500"
                      }`}
                    >
                      {slot.startTime}
                    </button>
                  ))}
              </div>
              <button
                onClick={handleSchedule}
                disabled={!user || user.role !== "client" || !selectedTime || loading}
                className="mt-4 w-full rounded-xl bg-cyan-600 px-4 py-3 font-semibold hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-slate-700"
              >
                Confirmar agendamento
              </button>
              {!user && (
                <p className="mt-2 text-sm text-amber-300">
                  Faça login como cliente para concluir o agendamento.
                </p>
              )}
              {selectedService && selectedTime && (
                <p className="mt-2 text-sm text-slate-300">
                  {selectedService.name} em {selectedDate} às {selectedTime}
                </p>
              )}
            </div>

            {user?.role === "client" && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
                <h2 className="mb-3 text-xl font-semibold">Meus agendamentos</h2>
                <ul className="space-y-2 text-sm">
                  {myAppointments.map((item) => (
                    <li key={item.id} className="rounded-lg border border-slate-700 p-3">
                      {item.date} • {item.start_time} - {item.end_time} • {item.service_name}
                    </li>
                  ))}
                  {!myAppointments.length && (
                    <li className="text-slate-400">Você ainda não possui agendamentos.</li>
                  )}
                </ul>
              </div>
            )}
          </div>

          <div className="space-y-6">
            {!user && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
                <div className="mb-4 flex gap-2">
                  <button
                    onClick={() => setAuthMode("login")}
                    className={`rounded-lg px-3 py-2 text-sm ${
                      authMode === "login" ? "bg-cyan-600" : "bg-slate-800"
                    }`}
                  >
                    Login
                  </button>
                  <button
                    onClick={() => setAuthMode("register")}
                    className={`rounded-lg px-3 py-2 text-sm ${
                      authMode === "register" ? "bg-cyan-600" : "bg-slate-800"
                    }`}
                  >
                    Cadastro
                  </button>
                </div>
                <form onSubmit={handleAuth} className="space-y-3">
                  {authMode === "register" && (
                    <input
                      name="name"
                      placeholder="Nome completo"
                      required
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                    />
                  )}
                  <input
                    name="email"
                    type="email"
                    placeholder="E-mail"
                    required
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                  />
                  <input
                    name="password"
                    type="password"
                    placeholder="Senha"
                    required
                    minLength={6}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold hover:bg-emerald-500"
                  >
                    {authMode === "login" ? "Entrar" : "Criar conta"}
                  </button>
                </form>
                <p className="mt-3 text-xs text-slate-400">
                  Admin inicial: admin@salao.local / admin123
                </p>
              </div>
            )}

            {user?.role === "admin" && (
              <AdminPanel
                services={services}
                onRefresh={boot}
                appointments={adminAppointments}
                hours={hours}
                siteSettings={siteSettings}
              />
            )}
          </div>
        </section>

        <section id="sobre" className="grid gap-6 md:grid-cols-2">
          <article className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <p className="text-xs uppercase tracking-[0.25em] text-amber-300">Sobre</p>
            <h3 className="mt-2 text-2xl font-semibold">Visagismo e técnica para valorizar seu estilo</h3>
            <p className="mt-3 text-sm leading-6 text-slate-300">
              Nosso atendimento combina análise de perfil, precisão técnica e foco total na
              experiência do cliente. O ambiente é moderno, confortável e preparado para cortes,
              tratamentos e finalizações com padrão profissional.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-slate-300">
              <li>- Atendimento personalizado para cada perfil</li>
              <li>- Profissionais atualizados com técnicas modernas</li>
              <li>- Qualidade de execução com pontualidade</li>
            </ul>
          </article>
          <article className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
            <p className="text-xs uppercase tracking-[0.25em] text-amber-300">Qualificação</p>
            <h3 className="mt-2 text-2xl font-semibold">Evolução contínua da equipe</h3>
            <div className="mt-4 grid gap-2 text-sm text-slate-300">
              <div className="rounded-lg border border-slate-700 p-3">Imersões de visagismo</div>
              <div className="rounded-lg border border-slate-700 p-3">Cursos de atendimento e experiência</div>
              <div className="rounded-lg border border-slate-700 p-3">Treinamentos de gestão e operação</div>
              <div className="rounded-lg border border-slate-700 p-3">Aprimoramento de tendências de corte</div>
            </div>
          </article>
        </section>

        <section id="contato" className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
          <p className="text-xs uppercase tracking-[0.25em] text-amber-300">Contato</p>
          <h3 className="mt-2 text-2xl font-semibold">Canais de atendimento</h3>
          <div className="mt-4 grid gap-4 text-sm text-slate-300 md:grid-cols-3">
            <div className="rounded-lg border border-slate-700 p-4">
              <p className="font-medium text-slate-100">Localização</p>
              <p className="mt-2">{siteSettings.location}</p>
            </div>
            <div className="rounded-lg border border-slate-700 p-4">
              <p className="font-medium text-slate-100">Telefone e WhatsApp</p>
              <p className="mt-2">
                Telefone: {siteSettings.phone}
                <br />
                WhatsApp: {siteSettings.whatsapp}
              </p>
            </div>
            <div className="rounded-lg border border-slate-700 p-4">
              <p className="font-medium text-slate-100">Horário</p>
              <p className="mt-2">
                {hours.open_time} às {hours.close_time}
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function AdminPanel({
  services,
  onRefresh,
  appointments,
  hours,
  siteSettings,
}: {
  services: Service[];
  onRefresh: () => Promise<void>;
  appointments: Appointment[];
  hours: { open_time: string; close_time: string };
  siteSettings: SiteSettings;
}) {
  const [dateFilter, setDateFilter] = useState(today);
  const [name, setName] = useState("");
  const [duration, setDuration] = useState(30);
  const [price, setPrice] = useState<number | "">("");
  const [open, setOpen] = useState(hours.open_time);
  const [close, setClose] = useState(hours.close_time);
  const [salonName, setSalonName] = useState(siteSettings.salon_name);
  const [phone, setPhone] = useState(siteSettings.phone);
  const [whatsapp, setWhatsapp] = useState(siteSettings.whatsapp);
  const [location, setLocation] = useState(siteSettings.location);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [adminAppointments, setAdminAppointments] = useState(appointments);

  useEffect(() => {
    setOpen(hours.open_time);
    setClose(hours.close_time);
  }, [hours]);

  useEffect(() => {
    setSalonName(siteSettings.salon_name);
    setPhone(siteSettings.phone);
    setWhatsapp(siteSettings.whatsapp);
    setLocation(siteSettings.location);
  }, [siteSettings]);

  async function loadAppointments() {
    setAdminAppointments(await listAdminAppointments(dateFilter));
  }

  useEffect(() => {
    loadAppointments();
  }, [dateFilter]);

  async function saveService() {
    if (!name) return;
    await createService({
      name,
      duration_minutes: duration,
      ...(price === "" ? {} : { price: Number(price) }),
    });
    setName("");
    setPrice("");
    await onRefresh();
  }

  async function saveHours() {
    await updateHours(open, close);
    await onRefresh();
  }

  async function saveSiteSettings() {
    await updateSiteSettings({
      salon_name: salonName,
      phone,
      whatsapp,
      location,
      logo_url: siteSettings.logo_url ?? null,
      cover_url: siteSettings.cover_url ?? null,
    });
    if (logoFile || coverFile) {
      await uploadSiteMedia({ logo: logoFile, cover: coverFile });
      setLogoFile(null);
      setCoverFile(null);
    }
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="mb-3 text-lg font-semibold">Gestão de serviços</h3>
        <div className="grid gap-2">
          {services.map((service) => (
            <div key={service.id} className="flex items-center justify-between rounded-lg border border-slate-700 p-2 text-sm">
              <span>
                {service.name} ({service.duration_minutes} min)
              </span>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    const nextName = prompt("Nome do serviço", service.name);
                    if (!nextName) return;
                    await updateService(service.id, {
                      name: nextName,
                      duration_minutes: service.duration_minutes,
                      price: service.price || undefined,
                    });
                    await onRefresh();
                  }}
                  className="rounded bg-slate-700 px-2 py-1"
                >
                  Editar
                </button>
                <button
                  onClick={async () => {
                    await deleteService(service.id);
                    await onRefresh();
                  }}
                  className="rounded bg-rose-700 px-2 py-1"
                >
                  Excluir
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 grid gap-2">
          <input
            placeholder="Novo serviço"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            type="number"
            min={30}
            step={30}
            value={duration}
            onChange={(e) => setDuration(Number(e.target.value))}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            type="number"
            step={0.01}
            value={price}
            onChange={(e) => setPrice(e.target.value ? Number(e.target.value) : "")}
            placeholder="Preço (opcional)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <button onClick={saveService} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold">
            Adicionar serviço
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="mb-3 text-lg font-semibold">Horário de funcionamento</h3>
        <div className="grid grid-cols-2 gap-2">
          <input type="time" value={open} onChange={(e) => setOpen(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          <input type="time" value={close} onChange={(e) => setClose(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
        </div>
        <button onClick={saveHours} className="mt-3 rounded-lg bg-cyan-600 px-3 py-2 text-sm font-semibold">
          Salvar horários
        </button>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="mb-3 text-lg font-semibold">Dados públicos do salão</h3>
        <div className="grid gap-2">
          <input
            value={salonName}
            onChange={(event) => setSalonName(event.target.value)}
            placeholder="Nome do salão"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="Telefone"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            value={whatsapp}
            onChange={(event) => setWhatsapp(event.target.value)}
            placeholder="WhatsApp"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <input
            value={location}
            onChange={(event) => setLocation(event.target.value)}
            placeholder="Localização"
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <label className="rounded-lg border border-dashed border-slate-600 p-3 text-sm text-slate-300">
            Logo (imagem)
            <input
              type="file"
              accept="image/*"
              onChange={(event) => setLogoFile(event.target.files?.[0] || null)}
              className="mt-2 block w-full text-xs"
            />
          </label>
          <label className="rounded-lg border border-dashed border-slate-600 p-3 text-sm text-slate-300">
            Foto de capa (imagem)
            <input
              type="file"
              accept="image/*"
              onChange={(event) => setCoverFile(event.target.files?.[0] || null)}
              className="mt-2 block w-full text-xs"
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Dica: envie imagens leves (até 4MB cada) para manter o site rápido.
        </p>
        <button
          onClick={saveSiteSettings}
          className="mt-3 rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-slate-900"
        >
          Salvar dados do salão
        </button>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-semibold">Agenda do dia</h3>
          <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
        </div>
        <ul className="space-y-2 text-sm">
          {adminAppointments.map((item) => (
            <li key={item.id} className="rounded-lg border border-slate-700 p-3">
              {item.start_time}-{item.end_time} • {item.service_name} • {item.user_name}
            </li>
          ))}
          {!adminAppointments.length && <li className="text-slate-400">Sem agendamentos para este dia.</li>}
        </ul>
      </div>
    </div>
  );
}
