import { useCallback, useEffect, useState } from "react";

const MSG_SEM_API =
  "O servidor da API não respondeu. No PC, abra a pasta do projeto no terminal e rode: npm run dev — deixe as duas linhas [srv] e [web] abertas. Depois atualize esta página (F5). Site: porta 5173 · API: 3847.";
import {
  clearOperatorToken,
  endProductionLog,
  endActivity,
  fetchCatalogs,
  fetchMe,
  fetchOperators,
  fetchSectors,
  getOperatorToken,
  loginOperator,
  setOperatorToken,
  startActivity,
  startProductionLog,
  type CatalogItem,
  type Operator,
  type ProductionLog,
  type Sector,
  type Session,
  type StopReason,
} from "./api";

function formatElapsedSince(isoStart: string): string {
  const t0 = new Date(isoStart).getTime();
  if (!Number.isFinite(t0)) return "—";
  let ms = Date.now() - t0;
  if (ms < 0) ms = 0;
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

function labelSituation(s: Session | null): { text: string; className: string } {
  if (!s) return { text: "Sem atividade aberta", className: "status-pill idle" };
  if (s.situation === "trabalhando")
    return { text: `Trabalhando — ${s.sector_name}`, className: "status-pill work" };
  if (s.situation === "parado") {
    const r =
      s.stop_reason === "falta_servico"
        ? "sem serviço"
        : s.stop_reason === "problema"
          ? "problema"
          : "";
    return {
      text: `Parado (${r}) — ${s.sector_name}`,
      className: "status-pill stop",
    };
  }
  return {
    text: `Deslocando → ${s.destination_name || "?"} (de ${s.sector_name})`,
    className: "status-pill move",
  };
}

type ModalKind = "parado" | "deslocado" | null;

export function OperatorView() {
  const [operators, setOperators] = useState<Operator[]>([]);
  const [sectors, setSectors] = useState<Sector[]>([]);
  const [loggedOperator, setLoggedOperator] = useState<Operator | null>(null);

  const [loginOpId, setLoginOpId] = useState<number | "">("");
  const [pin, setPin] = useState("");
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [sectorId, setSectorId] = useState<number | "">("");
  const [current, setCurrent] = useState<Session | null>(null);
  const [openProductionLogs, setOpenProductionLogs] = useState<ProductionLog[]>([]);
  const [modal, setModal] = useState<ModalKind>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [platforms, setPlatforms] = useState<CatalogItem[]>([]);
  const [machines, setMachines] = useState<CatalogItem[]>([]);
  const [occurrences, setOccurrences] = useState<CatalogItem[]>([]);
  const [prodMsg, setProdMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [prodLoading, setProdLoading] = useState(false);
  /** Atualiza a cada 1 s para os cronómetros dos lotes abertos. */
  const [, setLotTimeTick] = useState(0);
  const [prodForm, setProdForm] = useState({
    lote: "",
    metros: "",
    paineis: "",
    platformId: "",
    machineId: "",
    conserto: false,
    occurrenceReasonId: "",
    occurrenceNote: "",
  });

  const loadLists = useCallback(() => {
    setLoginErr(null);
    Promise.all([fetchOperators(), fetchSectors()])
      .then(([ops, secs]) => {
        setOperators(ops);
        setSectors(secs);
        setSectorId((prev) => (prev === "" && secs.length ? secs[0].id : prev));
      })
      .catch(() => setLoginErr(MSG_SEM_API));
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists]);

  useEffect(() => {
    if (!getOperatorToken()) return;
    fetchMe()
      .then((me) => {
        setLoggedOperator(me.operator);
      })
      .catch(() => clearOperatorToken());
  }, []);

  const refresh = useCallback(async () => {
    if (!loggedOperator) return;
    const me = await fetchMe();
    setLoggedOperator(me.operator);
    setCurrent(me.current);
    const open = me.openProductionLogs?.length
      ? me.openProductionLogs
      : me.currentProduction
        ? [me.currentProduction]
        : [];
    setOpenProductionLogs(open);
    if (sectorId === "" && sectors.length) setSectorId(sectors[0].id);
  }, [loggedOperator, sectorId, sectors.length]);

  useEffect(() => {
    if (!loggedOperator) return;
    refresh().catch(() => setMsg({ type: "err", text: "Sessão inválida. Entre de novo." }));
  }, [loggedOperator, refresh]);

  useEffect(() => {
    if (!loggedOperator) return;
    const t = setInterval(() => {
      refresh().catch(() => {});
    }, 15000);
    return () => clearInterval(t);
  }, [loggedOperator, refresh]);

  useEffect(() => {
    if (!loggedOperator) return;
    fetchCatalogs()
      .then((c) => {
        setPlatforms(c.platforms);
        setMachines(c.machines);
        setOccurrences(c.occurrences);
      })
      .catch(() => {});
  }, [loggedOperator]);

  useEffect(() => {
    if (openProductionLogs.length === 0) return;
    const id = window.setInterval(() => setLotTimeTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [openProductionLogs.length]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (loginOpId === "") {
      setLoginErr("Escolha seu nome.");
      return;
    }
    if (pin.length < 4) {
      setLoginErr("PIN com pelo menos 4 caracteres.");
      return;
    }
    setLoginLoading(true);
    setLoginErr(null);
    try {
      const { token, operator } = await loginOperator(loginOpId as number, pin);
      setOperatorToken(token);
      setLoggedOperator(operator);
      setPin("");
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : "Erro no login");
    } finally {
      setLoginLoading(false);
    }
  }

  function handleLogout() {
    clearOperatorToken();
    setLoggedOperator(null);
    setCurrent(null);
    setMsg(null);
    setPin("");
  }

  const secSelected = typeof sectorId === "number";

  async function doStart(
    situation: "trabalhando" | "parado" | "deslocado",
    extra?: { stopReason?: StopReason; destinationSectorId?: number }
  ) {
    if (!secSelected) {
      setMsg({ type: "err", text: "Selecione o setor atual." });
      return;
    }
    setLoading(true);
    setMsg(null);
    try {
      await startActivity({
        sectorId: sectorId as number,
        situation,
        stopReason: extra?.stopReason,
        destinationSectorId: extra?.destinationSectorId,
      });
      setMsg({ type: "ok", text: "Registrado com sucesso." });
      await refresh();
    } catch (e) {
      setMsg({ type: "err", text: e instanceof Error ? e.message : "Erro" });
    } finally {
      setLoading(false);
      setModal(null);
    }
  }

  async function doEnd() {
    setLoading(true);
    setMsg(null);
    try {
      await endActivity();
      setMsg({ type: "ok", text: "Atividade finalizada." });
      await refresh();
    } catch (e) {
      setMsg({ type: "err", text: e instanceof Error ? e.message : "Erro" });
    } finally {
      setLoading(false);
    }
  }

  async function doStartLote() {
    if (!secSelected) {
      setProdMsg({ type: "err", text: "Selecione o setor atual." });
      return;
    }
    const lote = prodForm.lote.trim();
    const metros = Number(prodForm.metros);
    const paineis = Number(prodForm.paineis);
    if (!lote) return setProdMsg({ type: "err", text: "Informe o lote." });
    if (Number.isNaN(metros) || metros <= 0) {
      return setProdMsg({ type: "err", text: "Metros deve ser maior que zero." });
    }
    if (!Number.isInteger(paineis) || paineis <= 0) {
      return setProdMsg({ type: "err", text: "Painéis deve ser inteiro maior que zero." });
    }
    if (!prodForm.machineId) {
      return setProdMsg({ type: "err", text: "Selecione a máquina (obrigatório)." });
    }
    const machineIdNum = Number(prodForm.machineId);
    if (!machineIdNum) {
      return setProdMsg({ type: "err", text: "Máquina inválida." });
    }
    setProdLoading(true);
    setProdMsg(null);
    try {
      const started = await startProductionLog({
        sectorId: sectorId as number,
        lote,
        metros,
        paineis,
        machineId: machineIdNum,
        platformId: prodForm.platformId ? Number(prodForm.platformId) : undefined,
        conserto: prodForm.conserto,
        occurrenceReasonId: prodForm.occurrenceReasonId
          ? Number(prodForm.occurrenceReasonId)
          : undefined,
        occurrenceNote: prodForm.occurrenceNote.trim() || undefined,
      });
      setProdMsg({
        type: "ok",
        text: started.sessionAutoStarted
          ? "Lote iniciado. «Trabalhando» foi registado automaticamente neste setor."
          : "Lote iniciado. Pode iniciar outro numa máquina diferente.",
      });
      setProdForm((p) => ({ ...p, lote: "", metros: "", paineis: "" }));
      await refresh();
    } catch (e) {
      setProdMsg({ type: "err", text: e instanceof Error ? e.message : "Erro" });
    } finally {
      setProdLoading(false);
    }
  }

  async function doEndLote(logId: number) {
    setProdLoading(true);
    setProdMsg(null);
    try {
      await endProductionLog(logId);
      setProdMsg({ type: "ok", text: "Lote finalizado com sucesso." });
      await refresh();
    } catch (e) {
      setProdMsg({ type: "err", text: e instanceof Error ? e.message : "Erro" });
    } finally {
      setProdLoading(false);
    }
  }

  if (!loggedOperator) {
    return (
      <div className="card">
        <h2>Entrar</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Cada operador usa o próprio PIN. Assim ninguém altera o registro de outra pessoa.
        </p>
        <form onSubmit={handleLogin} className="choice-grid" style={{ marginTop: 16 }}>
          <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            Operador
            <select
              className="select-big"
              value={loginOpId === "" ? "" : String(loginOpId)}
              onChange={(e) => setLoginOpId(e.target.value ? Number(e.target.value) : "")}
              required
            >
              <option value="">Quem é você?</option>
              {operators.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            PIN
            <input
              className="select-big"
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              minLength={4}
            />
          </label>
          <button
            type="submit"
            className="btn-action btn-work"
            disabled={loginLoading}
            style={{ minHeight: 56 }}
          >
            {loginLoading ? "Entrando…" : "Entrar"}
          </button>
        </form>
        {loginErr && (
          <>
            <div className="msg err">{loginErr}</div>
            <button
              type="button"
              className="choice-btn"
              style={{ marginTop: 12, width: "100%" }}
              onClick={() => loadLists()}
            >
              Tentar novamente
            </button>
          </>
        )}
      </div>
    );
  }

  const pill = labelSituation(current);

  return (
    <>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 style={{ margin: 0 }}>Olá, {loggedOperator.name}</h2>
            <p className="muted" style={{ margin: "8px 0 0" }}>
              Setor atual e botões abaixo. Para trocar de pessoa, saia e entre com outro PIN.
            </p>
            {loggedOperator.minutos_carga_dia != null && (
              <p className="muted" style={{ margin: "8px 0 0", fontSize: "0.9rem" }}>
                Minutos disponíveis por dia (cadastro):{" "}
                <strong>{loggedOperator.minutos_carga_dia} min</strong>
                {loggedOperator.minutos_disponiveis_dia != null
                  ? " — tempo líquido, já com almoço e intervalos descontados."
                  : ""}
              </p>
            )}
          </div>
          <button type="button" className="btn-ghost" onClick={handleLogout}>
            Sair
          </button>
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6, flex: 1 }}>
            Setor onde estou agora
            <select
              className="select-big"
              value={sectorId === "" ? "" : String(sectorId)}
              onChange={(e) => setSectorId(e.target.value ? Number(e.target.value) : "")}
            >
              <option value="">Setor…</option>
              {sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="card">
        <h2>Situação agora</h2>
        <div className="status-card">
          <span className={`${pill.className} status-main`}>{pill.text}</span>
          <span className="status-help muted">Atualiza automaticamente a cada ~15 segundos.</span>
        </div>
        {current && (
          <div className="status-meta">
            <p className="muted" style={{ marginTop: 10, marginBottom: 4 }}>
              Início: {new Date(current.started_at).toLocaleString("pt-BR")}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              Tempo em curso: <strong>{formatElapsedSince(current.started_at)}</strong>
            </p>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Ficha digital do lote</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          <strong>Máquina é obrigatória.</strong> Pode ter vários lotes abertos ao mesmo tempo — cada um
          numa máquina diferente. Não é permitido dois lotes abertos na mesma máquina.
          <br />
          Se <strong>não</strong> tiver nenhuma atividade aberta em &quot;Situação agora&quot;, ao
          carregar em <strong>Iniciar lote</strong> o sistema regista automaticamente{" "}
          <strong>Trabalhando</strong> neste setor — não precisa tocar em &quot;Iniciar trabalho&quot;
          antes.
        </p>
        <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
          <input
            className="select-big"
            style={{ flex: "1 1 140px" }}
            placeholder="Lote"
            value={prodForm.lote}
            onChange={(e) => setProdForm((p) => ({ ...p, lote: e.target.value }))}
          />
          <input
            className="select-big"
            style={{ width: 120 }}
            placeholder="Metros"
            inputMode="decimal"
            value={prodForm.metros}
            onChange={(e) => setProdForm((p) => ({ ...p, metros: e.target.value }))}
          />
          <input
            className="select-big"
            style={{ width: 120 }}
            placeholder="Painéis"
            inputMode="numeric"
            value={prodForm.paineis}
            onChange={(e) => setProdForm((p) => ({ ...p, paineis: e.target.value }))}
          />
          <select
            className="select-big"
            style={{ flex: "1 1 160px" }}
            value={prodForm.platformId}
            onChange={(e) => setProdForm((p) => ({ ...p, platformId: e.target.value }))}
          >
            <option value="">Plataforma</option>
            {platforms.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <select
            className="select-big"
            style={{ width: 140 }}
            value={prodForm.machineId}
            onChange={(e) => setProdForm((p) => ({ ...p, machineId: e.target.value }))}
            aria-label="Máquina (obrigatório)"
          >
            <option value="">Máquina *</option>
            {machines.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
        <div className="row" style={{ marginTop: 10, flexWrap: "wrap", gap: 10 }}>
          <label className="muted" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input
              type="checkbox"
              checked={prodForm.conserto}
              onChange={(e) => setProdForm((p) => ({ ...p, conserto: e.target.checked }))}
            />
            Conserto
          </label>
          <select
            className="select-big"
            style={{ flex: "1 1 200px" }}
            value={prodForm.occurrenceReasonId}
            onChange={(e) => setProdForm((p) => ({ ...p, occurrenceReasonId: e.target.value }))}
          >
            <option value="">Ocorrência</option>
            {occurrences.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <input
            className="select-big"
            style={{ flex: "2 1 260px" }}
            placeholder="Observação (opcional)"
            value={prodForm.occurrenceNote}
            onChange={(e) => setProdForm((p) => ({ ...p, occurrenceNote: e.target.value }))}
          />
        </div>
        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          <button
            type="button"
            className="btn-action btn-work"
            disabled={prodLoading}
            onClick={() => void doStartLote()}
          >
            INICIAR LOTE
          </button>
        </div>
        {openProductionLogs.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <h3 style={{ margin: "0 0 8px", fontSize: "1rem" }}>Lotes em aberto</h3>
            <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none" }}>
              {openProductionLogs.map((log) => (
                <li
                  key={log.id}
                  style={{
                    padding: "12px 0",
                    borderBottom: "1px solid #334155",
                  }}
                >
                  <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}>
                    <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                      <strong>{log.lote}</strong>
                      {log.machine_name ? ` · Máq. ${log.machine_name}` : ""}
                      {log.platform_name ? ` · ${log.platform_name}` : ""}
                      <span className="muted" style={{ display: "block", fontSize: "0.85rem", marginTop: 4 }}>
                        Início {new Date(log.started_at).toLocaleString("pt-BR")} · {log.metros} m ·{" "}
                        {log.paineis} painéis
                      </span>
                    </div>
                    <div
                      className="row"
                      style={{
                        flexWrap: "nowrap",
                        alignItems: "center",
                        gap: 12,
                        flex: "0 1 auto",
                      }}
                    >
                      <div style={{ textAlign: "right" }}>
                        <span className="muted" style={{ display: "block", fontSize: "0.75rem" }}>
                          Tempo em curso
                        </span>
                        <span
                          style={{
                            fontSize: "1.5rem",
                            fontWeight: 700,
                            fontVariantNumeric: "tabular-nums",
                            letterSpacing: "0.02em",
                            color: "#4ade80",
                            lineHeight: 1.2,
                          }}
                        >
                          {formatElapsedSince(log.started_at)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn-action btn-end"
                        disabled={prodLoading}
                        style={{ minHeight: 52, alignSelf: "center" }}
                        onClick={() => void doEndLote(log.id)}
                      >
                        FINALIZAR LOTE
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {prodMsg && <div className={`msg ${prodMsg.type === "err" ? "err" : "ok"}`}>{prodMsg.text}</div>}
      </div>

      <div className="card">
        <h2>Ações (toque grande)</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Estes botões mudam a <strong>situação</strong> (trabalhando, parado, deslocado). Se já tiver
          sessão aberta, use-os normalmente. Só precisa de <strong>Iniciar trabalho</strong> no início
          do turno se <strong>não</strong> for começar direto por <strong>Iniciar lote</strong> (a ficha
          pode abrir &quot;Trabalhando&quot; sozinha).
        </p>
        <div className="btn-grid action-grid">
          <button
            type="button"
            className="btn-action btn-work"
            disabled={loading || !secSelected}
            onClick={() => doStart("trabalhando")}
          >
            INICIAR TRABALHO
          </button>
          <button
            type="button"
            className="btn-action btn-stop"
            disabled={loading || !secSelected}
            onClick={() => setModal("parado")}
          >
            PARADO
          </button>
          <button
            type="button"
            className="btn-action btn-move"
            disabled={loading || !secSelected}
            onClick={() => setModal("deslocado")}
          >
            DESLOCAR
          </button>
          <button
            type="button"
            className="btn-action btn-end"
            disabled={loading || !current}
            onClick={() => doEnd()}
          >
            FINALIZAR
          </button>
        </div>
        {msg && (
          <div
            className={`msg ${msg.type === "err" ? "err" : "ok"}`}
            role="status"
            aria-live="polite"
          >
            {msg.text}
          </div>
        )}
      </div>

      {modal === "parado" && (
        <div className="modal-backdrop" role="dialog" aria-modal onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Motivo da parada</h3>
            <div className="choice-grid">
              <button
                type="button"
                className="choice-btn primary"
                disabled={loading}
                onClick={() => doStart("parado", { stopReason: "falta_servico" })}
              >
                Falta de serviço (não penaliza)
              </button>
              <button
                type="button"
                className="choice-btn"
                disabled={loading}
                onClick={() => doStart("parado", { stopReason: "problema" })}
              >
                Problema (improdutivo)
              </button>
              <button type="button" className="choice-btn" onClick={() => setModal(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === "deslocado" && (
        <div className="modal-backdrop" role="dialog" aria-modal onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Destino do deslocamento</h3>
            <div className="choice-grid">
              {sectors
                .filter((s) => s.id !== sectorId)
                .map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="choice-btn"
                    disabled={loading}
                    onClick={() => doStart("deslocado", { destinationSectorId: s.id })}
                  >
                    {s.name}
                  </button>
                ))}
              <button type="button" className="choice-btn" onClick={() => setModal(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
