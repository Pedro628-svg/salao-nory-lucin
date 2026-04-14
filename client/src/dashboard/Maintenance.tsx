import { useCallback, useEffect, useState } from "react";
import {
  createAdminCatalogItem,
  createAdminOperator,
  deleteAdminCatalogItem,
  deleteAdminOperator,
  fetchAdminCatalogs,
  fetchAdminOperators,
  fetchAdminSectors,
  updateAdminCatalogItem,
  updateAdminOperator,
  updateAdminSector,
  type AdminCatalogKind,
  type AdminOperator,
  type AdminSector,
  type CatalogItem,
} from "../api";
import { parseLocaleNumber } from "../utils/formatters";

export function Maintenance() {
  const [maintOps, setMaintOps] = useState<AdminOperator[]>([]);
  const [drafts, setDrafts] = useState<
    Record<number, { name: string; pin: string; minutos: string; prodSetorId: string }>
  >({});
  const [newOp, setNewOp] = useState({ name: "", pin: "", minutos: "", prodSetorId: "" });
  const [maintSectors, setMaintSectors] = useState<AdminSector[]>([]);
  const [sectorDrafts, setSectorDrafts] = useState<Record<number, { m: string; maq: string }>>({});
  const [maintErr, setMaintErr] = useState<string | null>(null);
  const [maintBusy, setMaintBusy] = useState(false);
  const [maintCatalogs, setMaintCatalogs] = useState<{
    platforms: CatalogItem[];
    machines: CatalogItem[];
    occurrences: CatalogItem[];
  }>({ platforms: [], machines: [], occurrences: [] });
  const [catalogDrafts, setCatalogDrafts] = useState<
    Record<AdminCatalogKind, Record<number, string>>
  >({ platforms: {}, machines: {}, occurrences: {} });
  const [catalogNew, setCatalogNew] = useState<Record<AdminCatalogKind, string>>({
    platforms: "",
    machines: "",
    occurrences: "",
  });

  const refreshMaint = useCallback(async () => {
    const [ops, catalogs, sectors] = await Promise.all([
      fetchAdminOperators(),
      fetchAdminCatalogs(),
      fetchAdminSectors(),
    ]);
    setMaintOps(ops);
    setMaintCatalogs(catalogs);
    setMaintSectors(sectors);
    setSectorDrafts(() => {
      const sd: Record<number, { m: string; maq: string }> = {};
      for (const s of sectors) {
        sd[s.id] = {
          m: s.prod_metros_por_minuto != null ? String(s.prod_metros_por_minuto) : "",
          maq: s.prod_maquinas_equiv != null ? String(s.prod_maquinas_equiv) : "",
        };
      }
      return sd;
    });
    setDrafts(() => {
      const d: Record<number, { name: string; pin: string; minutos: string; prodSetorId: string }> = {};
      for (const o of ops) {
        const minCad =
          o.minutos_disponiveis_dia != null && o.minutos_disponiveis_dia !== undefined
            ? Number(o.minutos_disponiveis_dia)
            : Math.round((o.tempo_disponivel ?? 8) * 60);
        d[o.id] = {
          name: o.name,
          pin: "",
          minutos: String(minCad),
          prodSetorId: o.produtividade_setor_id != null ? String(o.produtividade_setor_id) : "",
        };
      }
      return d;
    });
    setCatalogDrafts({
      platforms: Object.fromEntries(catalogs.platforms.map((x) => [x.id, x.name])),
      machines: Object.fromEntries(catalogs.machines.map((x) => [x.id, x.name])),
      occurrences: Object.fromEntries(catalogs.occurrences.map((x) => [x.id, x.name])),
    });
  }, []);

  useEffect(() => {
    setMaintErr(null);
    refreshMaint().catch((e) =>
      setMaintErr(e instanceof Error ? e.message : "Erro ao carregar dados de manutenção")
    );
  }, [refreshMaint]);

  async function handleSaveOperator(id: number) {
    const dr = drafts[id];
    if (!dr) return;
    setMaintBusy(true);
    setMaintErr(null);
    try {
      const mm = Number(dr.minutos);
      if (Number.isNaN(mm) || mm <= 0 || mm > 1440) {
        throw new Error("Minutos disponíveis por dia: use 1–1440 (valor líquido, após intervalos).");
      }
      const body: {
        name: string;
        pin?: string;
        minutos_disponiveis_dia: number;
        produtividade_setor_id: number | null;
      } = {
        name: dr.name.trim(),
        minutos_disponiveis_dia: mm,
        produtividade_setor_id: dr.prodSetorId === "" ? null : Number(dr.prodSetorId),
      };
      if (!body.name) throw new Error("Nome não pode ficar vazio.");
      if (
        body.produtividade_setor_id != null &&
        (Number.isNaN(body.produtividade_setor_id) || body.produtividade_setor_id <= 0)
      ) {
        throw new Error("Setor para meta de metros inválido.");
      }
      if (dr.pin.length >= 4) body.pin = dr.pin;
      await updateAdminOperator(id, body);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleCreateOperator(ev: React.FormEvent) {
    ev.preventDefault();
    setMaintBusy(true);
    setMaintErr(null);
    try {
      const name = newOp.name.trim();
      if (!name) throw new Error("Nome é obrigatório.");
      if (newOp.pin.length < 4) throw new Error("PIN com mínimo 4 caracteres.");
      const mm = Number(newOp.minutos);
      if (Number.isNaN(mm) || mm <= 0 || mm > 1440) {
        throw new Error("Minutos disponíveis por dia: use 1–1440.");
      }
      const createBody: Parameters<typeof createAdminOperator>[0] = {
        name,
        pin: newOp.pin,
        minutos_disponiveis_dia: mm,
      };
      if (newOp.prodSetorId !== "") {
        createBody.produtividade_setor_id = Number(newOp.prodSetorId);
        if (Number.isNaN(createBody.produtividade_setor_id)) {
          throw new Error("Setor para meta inválido.");
        }
      }
      await createAdminOperator(createBody);
      setNewOp({ name: "", pin: "", minutos: "", prodSetorId: "" });
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleDeleteOperator(id: number) {
    if (!confirm("Excluir este operador? Só é possível se não existir histórico de sessões.")) return;
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await deleteAdminOperator(id);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleSaveSector(sectorId: number) {
    const dr = sectorDrafts[sectorId];
    if (!dr) return;
    setMaintBusy(true);
    setMaintErr(null);
    try {
      const mRaw = dr.m.trim();
      const maqRaw = dr.maq.trim();
      let prod_metros_por_minuto: number | null = null;
      let prod_maquinas_equiv: number | null = null;
      if (mRaw !== "") {
        const v = parseLocaleNumber(mRaw);
        if (Number.isNaN(v) || v < 0 || v > 500) {
          throw new Error("Metros por minuto: use 0–500 ou vazio (sem meta neste setor).");
        }
        prod_metros_por_minuto = v > 0 ? v : null;
      }
      if (maqRaw !== "") {
        const v = parseLocaleNumber(maqRaw);
        if (Number.isNaN(v) || v < 0 || v > 50) {
          throw new Error("Máquinas equivalentes: use 0–50 ou vazio.");
        }
        prod_maquinas_equiv = v > 0 ? v : null;
      }
      await updateAdminSector(sectorId, { prod_metros_por_minuto, prod_maquinas_equiv });
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleCreateCatalog(kind: AdminCatalogKind) {
    const name = catalogNew[kind].trim();
    if (!name) {
      setMaintErr("Preencha o nome para criar o item.");
      return;
    }
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await createAdminCatalogItem(kind, name);
      setCatalogNew((p) => ({ ...p, [kind]: "" }));
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleSaveCatalog(kind: AdminCatalogKind, id: number) {
    const name = (catalogDrafts[kind]?.[id] ?? "").trim();
    if (!name) {
      setMaintErr("Nome não pode ficar vazio.");
      return;
    }
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await updateAdminCatalogItem(kind, id, name);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  async function handleDeleteCatalog(kind: AdminCatalogKind, id: number, label: string) {
    if (!confirm(`Excluir "${label}"?`)) return;
    setMaintBusy(true);
    setMaintErr(null);
    try {
      await deleteAdminCatalogItem(kind, id);
      await refreshMaint();
    } catch (e) {
      setMaintErr(e instanceof Error ? e.message : "Erro");
    } finally {
      setMaintBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Manutenção de operadores</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        <strong>Minutos/dia</strong> é o tempo líquido disponível (já descontando almoço e intervalos).
        O setor "meta metros" fixa qual fórmula (m/min × máquinas) usar; se vazio, o sistema usa o setor
        com mais tempo em "trabalhando". PIN obrigatório para novo operador.
      </p>
      {maintErr && <div className="msg err">{maintErr}</div>}

      {/* Novo operador */}
      <h3 style={{ marginTop: 20, fontSize: "1rem" }}>Novo operador</h3>
      <form
        onSubmit={(e) => void handleCreateOperator(e)}
        className="row"
        style={{ flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}
      >
        <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          Nome
          <input
            className="select-big"
            value={newOp.name}
            onChange={(e) => setNewOp((p) => ({ ...p, name: e.target.value }))}
            placeholder="Nome completo"
          />
        </label>
        <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          Minutos/dia disponíveis
          <input
            type="number"
            min={1}
            max={1440}
            className="select-big"
            style={{ width: 120 }}
            value={newOp.minutos}
            onChange={(e) => setNewOp((p) => ({ ...p, minutos: e.target.value }))}
            placeholder="ex.: 390"
            required
          />
        </label>
        <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          Meta metros — setor
          <select
            className="select-big"
            style={{ minWidth: 160 }}
            value={newOp.prodSetorId}
            onChange={(e) => setNewOp((p) => ({ ...p, prodSetorId: e.target.value }))}
          >
            <option value="">Automático</option>
            {maintSectors.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="muted" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          PIN inicial
          <input
            type="password"
            autoComplete="new-password"
            className="select-big"
            value={newOp.pin}
            onChange={(e) => setNewOp((p) => ({ ...p, pin: e.target.value }))}
            placeholder="mín. 4 caracteres"
          />
        </label>
        <button type="submit" className="btn-action btn-work" style={{ minHeight: 52 }} disabled={maintBusy}>
          Criar
        </button>
      </form>

      {/* Operadores existentes */}
      <h3 style={{ marginTop: 28, fontSize: "1rem" }}>Operadores existentes</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Min/dia</th>
              <th>Meta metros</th>
              <th>PIN</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {maintOps.map((op) => {
              const d = drafts[op.id];
              if (!d) return null;
              return (
                <tr key={op.id}>
                  <td>
                    <input
                      className="select-big"
                      style={{ minWidth: 140 }}
                      value={d.name}
                      onChange={(e) =>
                        setDrafts((p) => ({ ...p, [op.id]: { ...p[op.id], name: e.target.value } }))
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      className="select-big"
                      style={{ width: 100 }}
                      value={d.minutos}
                      onChange={(e) =>
                        setDrafts((p) => ({ ...p, [op.id]: { ...p[op.id], minutos: e.target.value } }))
                      }
                    />
                  </td>
                  <td>
                    <select
                      className="select-big"
                      style={{ minWidth: 130 }}
                      value={d.prodSetorId}
                      onChange={(e) =>
                        setDrafts((p) => ({ ...p, [op.id]: { ...p[op.id], prodSetorId: e.target.value } }))
                      }
                    >
                      <option value="">Auto</option>
                      {maintSectors.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="password"
                      autoComplete="new-password"
                      className="select-big"
                      style={{ minWidth: 100 }}
                      placeholder="••••"
                      value={d.pin}
                      onChange={(e) =>
                        setDrafts((p) => ({ ...p, [op.id]: { ...p[op.id], pin: e.target.value } }))
                      }
                    />
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button
                      type="button"
                      className="btn-action btn-work"
                      disabled={maintBusy}
                      onClick={() => void handleSaveOperator(op.id)}
                    >
                      Salvar
                    </button>{" "}
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={maintBusy}
                      onClick={() => void handleDeleteOperator(op.id)}
                    >
                      Excluir
                    </button>
                    {!op.hasPin && (
                      <span className="muted" style={{ marginLeft: 8, fontSize: "0.85rem" }}>sem PIN</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Produtividade em metros por setor */}
      <hr style={{ borderColor: "#334155", margin: "24px 0" }} />
      <h2 style={{ marginTop: 0 }}>Produtividade em metros por setor</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Para cada setor, defina <strong>metros por minuto</strong> e <strong>máquinas equivalentes</strong>
        (ex.: impressão 1,2 m/min e 2 máquinas). Deixe vazio se o setor não usar esta meta.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Setor</th>
              <th>m/min</th>
              <th>Máq. equiv.</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {maintSectors.map((s) => {
              const sd = sectorDrafts[s.id];
              if (!sd) return null;
              return (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  <td>
                    <input
                      className="select-big"
                      style={{ width: 90 }}
                      inputMode="decimal"
                      value={sd.m}
                      onChange={(e) =>
                        setSectorDrafts((p) => ({ ...p, [s.id]: { ...p[s.id], m: e.target.value } }))
                      }
                      placeholder="—"
                    />
                  </td>
                  <td>
                    <input
                      className="select-big"
                      style={{ width: 90 }}
                      inputMode="decimal"
                      value={sd.maq}
                      onChange={(e) =>
                        setSectorDrafts((p) => ({ ...p, [s.id]: { ...p[s.id], maq: e.target.value } }))
                      }
                      placeholder="—"
                    />
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn-action btn-work"
                      disabled={maintBusy}
                      onClick={() => void handleSaveSector(s.id)}
                    >
                      Salvar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Catálogos */}
      <hr style={{ borderColor: "#334155", margin: "24px 0" }} />
      <h2 style={{ marginTop: 0 }}>Catálogos da ficha digital</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Itens disponíveis para o operador: Plataforma, Máquina e Ocorrência.
      </p>
      {(
        [
          ["platforms", "Plataformas"],
          ["machines", "Máquinas"],
          ["occurrences", "Ocorrências"],
        ] as [AdminCatalogKind, string][]
      ).map(([kind, title]) => (
        <div key={kind} style={{ marginTop: 16 }}>
          <h3 style={{ marginBottom: 8, fontSize: "1rem" }}>{title}</h3>
          <div className="row" style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
            <input
              className="select-big"
              style={{ minWidth: 220 }}
              placeholder={`Nova ${title.slice(0, -1).toLowerCase()}`}
              value={catalogNew[kind]}
              onChange={(e) => setCatalogNew((p) => ({ ...p, [kind]: e.target.value }))}
            />
            <button
              type="button"
              className="btn-action btn-work"
              disabled={maintBusy}
              onClick={() => void handleCreateCatalog(kind)}
            >
              Adicionar
            </button>
          </div>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {maintCatalogs[kind].map((item) => (
                  <tr key={item.id}>
                    <td>
                      <input
                        className="select-big"
                        value={catalogDrafts[kind]?.[item.id] ?? item.name}
                        onChange={(e) =>
                          setCatalogDrafts((p) => ({
                            ...p,
                            [kind]: { ...p[kind], [item.id]: e.target.value },
                          }))
                        }
                      />
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button
                        type="button"
                        className="btn-action btn-work"
                        disabled={maintBusy}
                        onClick={() => void handleSaveCatalog(kind, item.id)}
                      >
                        Salvar
                      </button>{" "}
                      <button
                        type="button"
                        className="btn-ghost"
                        disabled={maintBusy}
                        onClick={() => void handleDeleteCatalog(kind, item.id, item.name)}
                      >
                        Excluir
                      </button>
                    </td>
                  </tr>
                ))}
                {maintCatalogs[kind].length === 0 && (
                  <tr>
                    <td colSpan={2} className="muted">Sem itens.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
