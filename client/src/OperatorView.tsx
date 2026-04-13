import { useCallback, useEffect, useState } from "react";

const MSG_SEM_API =
  "O servidor da API não respondeu. No PC, abra a pasta do projeto no terminal e rode: npm run dev — deixe as duas linhas [srv] e [web] abertas. Depois atualize esta página (F5). Site: porta 5173 · API: 3847.";
import {
  clearOperatorToken,
  endActivity,
  fetchMe,
  fetchOperators,
  fetchSectors,
  getOperatorToken,
  loginOperator,
  setOperatorToken,
  startActivity,
  type Operator,
  type Sector,
  type Session,
  type StopReason,
} from "./api";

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
  const [modal, setModal] = useState<ModalKind>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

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
      .then((me) => setLoggedOperator(me.operator))
      .catch(() => clearOperatorToken());
  }, []);

  const refresh = useCallback(async () => {
    if (!loggedOperator) return;
    const me = await fetchMe();
    setCurrent(me.current);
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
        <span className={pill.className}>{pill.text}</span>
        {current && (
          <p className="muted" style={{ marginTop: 10 }}>
            Início: {new Date(current.started_at).toLocaleString("pt-BR")}
          </p>
        )}
      </div>

      <div className="card">
        <h2>Ações (toque grande)</h2>
        <div className="btn-grid">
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
        {msg && <div className={`msg ${msg.type === "err" ? "err" : "ok"}`}>{msg.text}</div>}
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
