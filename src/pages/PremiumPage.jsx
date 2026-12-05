import React, { useMemo, useRef, useState } from "react";
import Modal from "../components/Modal";

import { createEmptyPremiumDraft, createPremiumDraft, normalizePremiumPayload } from "../lib/premium-admin";

export default function PremiumPage({
  premiumGames,
  loadingPremiumGames,
  premiumSearch,
  setPremiumSearch,
  loadPremiumGames,
  loadPremiumSlots,
  savePremiumGame,
  deletePremiumGame,
  uploadPremiumArchive,
  licenses,
  loadPremiumEarlyAccess,
  grantPremiumEarlyAccess,
  revokePremiumEarlyAccess,
  busyAction,
  notify,
}) {
  const [activeModal, setActiveModal] = useState(null);
  const [draft, setDraft] = useState(createEmptyPremiumDraft());
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [earlyAccessTarget, setEarlyAccessTarget] = useState(null);
  const [earlyAccessEntries, setEarlyAccessEntries] = useState([]);
  const [earlyAccessSearch, setEarlyAccessSearch] = useState("");
  const [loadingEarlyAccess, setLoadingEarlyAccess] = useState(false);
  const fileInputRef = useRef(null);
  const [slotTarget, setSlotTarget] = useState(null);
  const [slotData, setSlotData] = useState(null);
  const [slotLoading, setSlotLoading] = useState(false);
  const [slotError, setSlotError] = useState("");
  const slotRequest = useRef(0);
  async function openSlots(entry) {
    const request = ++slotRequest.current;
    setSlotTarget(entry); setSlotData(null); setSlotError(""); setSlotLoading(true); setActiveModal("slots");
    try { const result = await loadPremiumSlots(entry.appId); if (request === slotRequest.current) setSlotData(result); }
    catch { if (request === slotRequest.current) setSlotError("Não foi possível consultar as vagas."); }
    finally { if (request === slotRequest.current) setSlotLoading(false); }
  }
  function closeSlots() { slotRequest.current += 1; setActiveModal(null); }
  const slotLabels = { active: "Ativada", reserved: "Reservada", processing: "Em processamento",
    retry_available: "Nova tentativa reservada", retry_processing: "Nova tentativa em processamento", retry_review: "Em análise pelo suporte" };
  const formatSlotTime = (value) => value ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(value)) : "Sem previsão";

  const query = premiumSearch.trim().toLowerCase();
  const filteredGames = useMemo(
    () => premiumGames.filter((entry) => {
      if (!query) return true;
      return [
        entry.appId,
        entry.name || "",
        entry.archiveKey || "",
        entry.coverUrl || "",
        entry.installSubpath || "",
        entry.activationType || "",
        entry.launchExecutablePath || "",
      ].some((value) => String(value).toLowerCase().includes(query));
    }),
    [premiumGames, query],
  );

  const createBusy = busyAction === "save-premium-game";
  const deleteBusy = busyAction === "delete-premium-game";
  const uploadBusy = busyAction === "upload-premium-game-archive";
  const earlyAccessBusy = busyAction === "grant-premium-early-access" || busyAction === "revoke-premium-early-access";
  const selectedLicenseIds = useMemo(
    () => new Set(earlyAccessEntries.map((entry) => entry.licenseId)),
    [earlyAccessEntries],
  );
  const earlyAccessCandidates = useMemo(() => {
    const search = earlyAccessSearch.trim().toLowerCase();
    return licenses.filter((license) => {
      if (selectedLicenseIds.has(license.id) || license.status !== "active") return false;
      if (!search) return true;
      return [license.id, license.name, license.contact, license.licenseKey]
        .some((value) => String(value || "").toLowerCase().includes(search));
    }).slice(0, 12);
  }, [earlyAccessSearch, licenses, selectedLicenseIds]);

  function openCreateModal() {
    setDraft(createEmptyPremiumDraft());
    setDeleteTarget(null);
    setActiveModal("upsert");
  }

  function openEditModal(entry) {
    setDraft(createPremiumDraft(entry));
    setDeleteTarget(null);
    setActiveModal("upsert");
  }

  function openDeleteModal(entry) {
    setDeleteTarget(entry);
    setActiveModal("delete");
  }

  async function openEarlyAccessModal(entry) {
    setEarlyAccessTarget(entry);
    setEarlyAccessEntries([]);
    setEarlyAccessSearch("");
    setActiveModal("early-access");
    setLoadingEarlyAccess(true);
    try {
      setEarlyAccessEntries(await loadPremiumEarlyAccess(entry.appId));
    } catch (error) {
      notify(error.message || "Nao foi possivel carregar os acessos antecipados.");
      setActiveModal(null);
    } finally {
      setLoadingEarlyAccess(false);
    }
  }

  async function handleGrantEarlyAccess(licenseId) {
    if (!earlyAccessTarget) return;
    try {
      const entry = await grantPremiumEarlyAccess(earlyAccessTarget.appId, licenseId);
      if (entry) setEarlyAccessEntries((current) => [entry, ...current.filter((item) => item.licenseId !== licenseId)]);
      setEarlyAccessSearch("");
      notify("Acesso antecipado liberado.");
    } catch (error) {
      notify(error.message || "Nao foi possivel liberar o acesso antecipado.");
    }
  }

  async function handleRevokeEarlyAccess(licenseId) {
    if (!earlyAccessTarget) return;
    try {
      await revokePremiumEarlyAccess(earlyAccessTarget.appId, licenseId);
      setEarlyAccessEntries((current) => current.filter((entry) => entry.licenseId !== licenseId));
      notify("Acesso antecipado removido.");
    } catch (error) {
      notify(error.message || "Nao foi possivel remover o acesso antecipado.");
    }
  }

  async function handleSave() {
    try {
      const payload = normalizePremiumPayload(draft);
      await savePremiumGame(draft.mode, payload);
      setActiveModal(null);
      setDraft(createEmptyPremiumDraft());
      notify(draft.mode === "edit" ? "Premium atualizado com sucesso." : "Jogo premium criado com sucesso.");
    } catch (error) {
      notify(error.message || "Nao foi possivel salvar o jogo premium.");
    }
  }

  async function handleDelete() {
    if (!deleteTarget?.appId) return;

    try {
      await deletePremiumGame(deleteTarget.appId);
      setActiveModal(null);
      setDeleteTarget(null);
      notify("Jogo premium removido com sucesso.");
    } catch (error) {
      notify(error.message || "Nao foi possivel remover o jogo premium.");
    }
  }

  async function handleArchiveSelected(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const appId = String(draft.appId || "").trim();
    if (!/^\d+$/.test(appId)) {
      notify("Informe um appId numerico valido antes de enviar o ZIP.");
      return;
    }

    try {
      const uploaded = await uploadPremiumArchive(appId, file);
      setDraft((current) => ({
        ...current,
        archiveKey: uploaded.objectKey || current.archiveKey,
      }));
      notify("ZIP premium enviado com sucesso.");
    } catch (error) {
      notify(error.message || "Nao foi possivel enviar o ZIP premium.");
    }
  }

  return (
    <section className="page page--premium">
      <div className="page__header page__header--split">
        <div>
          <p className="eyebrow">Premium</p>
          <h1>Cadastre os jogos premium, envie os ZIPs e controle o que aparece na nova aba do launcher.</h1>
        </div>
        <div className="page__actions">
          <button className="button button--ghost" onClick={loadPremiumGames} disabled={loadingPremiumGames}>
            {loadingPremiumGames ? "Atualizando..." : "Atualizar lista"}
          </button>
          <button className="button button--primary" onClick={openCreateModal}>
            + Novo premium
          </button>
        </div>
      </div>

      <section className="panel panel--audit">
        <div className="filters">
          <label className="field-shell field-shell--search">
            <span>Buscar</span>
            <input
              value={premiumSearch}
              onChange={(event) => setPremiumSearch(event.target.value)}
              placeholder="Buscar por appId, nome ou archive key..."
            />
          </label>
        </div>

        {loadingPremiumGames ? (
          <div className="empty-state">
            <h3>Carregando jogos premium</h3>
            <p>Buscando a configuracao atual do catalogo premium.</p>
          </div>
        ) : !filteredGames.length ? (
          <div className="empty-state">
            <h3>Nenhum jogo premium encontrado</h3>
            <p>Crie o primeiro item ou ajuste a busca.</p>
          </div>
        ) : (
          <div className="premium-grid">
            {filteredGames.map((entry) => (
              <article className="audit-card premium-card" key={entry.appId}>
                <div className="audit-card__head premium-card__head">
                  <div className="premium-card__summary">
                    <p className="eyebrow">App ID · {entry.appId}</p>
                    <h2 className="premium-card__title" title={entry.name || "--"}>{entry.name || "--"}</h2>
                  </div>

                  <div className="override-actions premium-card__actions">
                    <div className={`premium-card__primary-actions${entry.archiveKey ? " has-download" : ""}`}>
                    {entry.archiveKey && <a className="button button--ghost button--sm" href={`/panel-api/premium/games/${encodeURIComponent(entry.appId)}/download`} download title="Baixar ZIP" aria-label={`Baixar ZIP de ${entry.name || entry.appId}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>
                    </a>}
                    <button className="button button--ghost button--sm" onClick={() => openSlots(entry)}>Ver vagas</button>
                    <button className="button button--ghost button--sm" onClick={() => openEarlyAccessModal(entry)}>
                      Antecipado{entry.earlyAccessCount ? ` (${entry.earlyAccessCount})` : ""}
                    </button>
                    </div>
                    <div className="premium-card__secondary-actions">
                    <button className="button button--ghost button--sm" onClick={() => openEditModal(entry)}>
                      Editar
                    </button>
                    <button className="button button--danger button--soft button--sm" onClick={() => openDeleteModal(entry)}>
                      Excluir
                    </button>
                    </div>
                  </div>
                </div>

                <div className="audit-card__body">
                  <dl className="audit-card__meta premium-card__meta premium-card__meta--single">
                    <div>
                      <dt>Status</dt>
                      <dd className="premium-card__badges">
                        <span className={`badge ${entry.enabled ? "badge--emerald" : "badge--muted"}`}>
                          {entry.enabled ? "Ativo" : "Oculto"}
                        </span>
                        {entry.comingSoon && <span className="badge badge--info">Em breve · Lista de desejos</span>}
                        {entry.featured && <span className="badge badge--info">Destaque</span>}
                      </dd>
                    </div>
                    <div>
                      <dt>Tipo</dt>
                      <dd>{entry.activationType === "third_party" ? "Third-party" : "Ativação Premium"}</dd>
                    </div>
                    <div>
                      <dt>Tiers</dt>
                      <dd>
                        {[
                          entry.accessBronzeEnabled ? "Bronze" : "",
                          entry.accessPrataEnabled ? "Prata" : "",
                          entry.accessOuroEnabled !== false ? "Ouro" : ""
                        ].filter(Boolean).join(", ") || "--"}
                      </dd>
                    </div>
                  </dl>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {activeModal === "slots" && <Modal className="modal--premium-slots" title="Vagas de ativação" subtitle={`${slotTarget?.name || slotTarget?.appId} · horários de Brasília`}
        onClose={closeSlots} actions={<><button className="button button--ghost" onClick={() => openSlots(slotTarget)} disabled={slotLoading}>Atualizar</button><button className="button button--primary" onClick={closeSlots}>Fechar</button></>}>
        {slotLoading ? <p role="status">Consultando vagas...</p> : slotError ? <p role="alert">{slotError}</p> : slotData && <div className="premium-slots">
          <p><strong>{slotData.available}</strong> disponíveis de {slotData.total} · {slotData.occupied} ocupadas</p>
          {slotData.entries.length ? <ul className="premium-slots__list">{slotData.entries.map((slot, index) => <li key={index}>
            <strong>{slotLabels[slot.status] || "Ocupada"}</strong><span>{slot.availableAt ? `Liberação prevista: ${formatSlotTime(slot.availableAt)}` : "Liberação sem previsão; acompanha o suporte"}</span>
          </li>)}</ul> : <p>Nenhuma vaga ocupada no momento.</p>}
          <p className="premium-slots__note">As vagas são compartilhadas; horários são previsões e podem mudar durante a ativação ou análise do suporte.</p>
        </div>}
      </Modal>}

      {activeModal === "upsert" && (
        <Modal
          className="modal--premium-editor"
          title={draft.mode === "edit" ? "Editar premium" : "Novo premium"}
          subtitle="Configure a exibição no catálogo, as regras de ativação e os arquivos do jogo."
          onClose={() => !createBusy && !uploadBusy && setActiveModal(null)}
          closeDisabled={createBusy || uploadBusy}
          actions={
            <>
              <button className="button button--ghost" onClick={() => setActiveModal(null)} disabled={createBusy || uploadBusy}>
                Cancelar
              </button>
              <button className="button button--primary" onClick={handleSave} disabled={createBusy || uploadBusy}>
                {createBusy ? "Salvando..." : draft.wasComingSoon && !draft.comingSoon && draft.enabled ? "Salvar e avisar interessados" : draft.mode === "edit" ? "Salvar premium" : "Criar premium"}
              </button>
            </>
          }
        >
          <div className="premium-editor">
            <section className="premium-editor__section">
              <div className="premium-editor__section-heading">
                <h4>Identificação</h4>
                <p>Dados usados para localizar o jogo e exibi-lo no catálogo.</p>
              </div>
              <div className="field-grid">
                <label className="field">
                  <span>App ID</span>
                  <input value={draft.appId} onChange={(event) => setDraft((current) => ({ ...current, appId: event.target.value }))} placeholder="990080" readOnly={draft.mode === "edit"} autoFocus />
                </label>
                <label className="field">
                  <span>Nome do jogo</span>
                  <input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Preenchido automaticamente se vazio" />
                </label>
              </div>
            </section>

            <section className="premium-editor__section">
              <div className="premium-editor__section-heading">
                <h4>Catálogo Premium</h4>
                <p>Defina a visibilidade e o destaque do jogo no Launcher.</p>
              </div>
              <div className="premium-editor__toggle-grid">
                <label className="premium-toggle-card">
                  <span><strong>Exibir na aba Premium</strong><small>Deixa o jogo visível para os usuários elegíveis.</small></span>
                  <input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft((current) => ({ ...current, enabled: event.target.checked }))} />
                </label>
                <label className="premium-toggle-card">
                  <span><strong>Em breve / Lista de desejos</strong><small>Recebe interessados, sem liberar ativações. Desmarque quando estiver disponível.</small></span>
                  <input type="checkbox" checked={draft.comingSoon} onChange={(event) => setDraft((current) => ({ ...current, comingSoon: event.target.checked }))} />
                </label>
                <label className="premium-toggle-card premium-toggle-card--featured">
                  <span><strong>Destacar no topo</strong><small>Destaques aparecem primeiro; o último marcado fica acima dos demais.</small></span>
                  <input type="checkbox" checked={draft.featured} onChange={(event) => setDraft((current) => ({ ...current, featured: event.target.checked }))} />
                </label>
              </div>
            </section>

            {draft.wasComingSoon && !draft.comingSoon && draft.enabled && <p className="premium-publish-note" role="note">Ao salvar como disponível, todos os interessados receberão um e-mail com os planos liberados naquele momento, mesmo quem ainda não tem acesso pelo próprio plano.</p>}

            <section className="premium-editor__section">
              <div className="premium-editor__section-heading">
                <h4>Disponibilidade por plano</h4>
                <p>Libere imediatamente para o tier ou mantenha o cronograma normal de lançamentos.</p>
              </div>
              <div className="premium-editor__tier-grid">
                {[
                  ["Bronze", "accessBronzeEnabled"],
                  ["Prata", "accessPrataEnabled"],
                  ["Ouro", "accessOuroEnabled"],
                ].map(([tier, field]) => (
                  <label className="premium-tier-toggle" key={field}>
                    <span>{tier}</span>
                    <input type="checkbox" checked={Boolean(draft[field])} onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.checked }))} />
                  </label>
                ))}
              </div>
            </section>

            <section className="premium-editor__section">
              <div className="premium-editor__section-heading">
                <h4>Ativação</h4>
                <p>Configure como o jogo será ativado e os limites aplicados.</p>
              </div>
              <div className="field-grid">
                <label className="field">
                  <span>Tipo de ativação</span>
                  <select value={draft.activationType} onChange={(event) => setDraft((current) => ({ ...current, activationType: event.target.value }))}>
                    <option value="steam_ticket">Ativação Premium</option>
                    <option value="third_party">Third-party</option>
                  </select>
                </label>
                <label className="field">
                  <span>Limite de ativações</span>
                  <input value={draft.activationLimit} onChange={(event) => setDraft((current) => ({ ...current, activationLimit: event.target.value }))} inputMode="numeric" placeholder="5" />
                </label>
                <label className="field">
                  <span>Cooldown da ativação (dias)</span>
                  <input value={draft.activationCooldownDays} onChange={(event) => setDraft((current) => ({ ...current, activationCooldownDays: event.target.value }))} inputMode="numeric" placeholder="Padrão: 1" />
                  <small>Vazio usa 24 horas. Mínimo: 1 dia.</small>
                </label>
                <label className="field">
                  <span>{draft.activationType === "third_party" ? "Executável de ativação" : "Executável para abrir o jogo (opcional)"}</span>
                  <input value={draft.launchExecutablePath} onChange={(event) => setDraft((current) => ({ ...current, launchExecutablePath: event.target.value }))} placeholder="Ex.: jogo.exe ou bin/jogo.exe" />
                  <small>{draft.activationType === "third_party"
                    ? "Caminho relativo à pasta do jogo, utilizado durante a ativação."
                    : "Caminho relativo à pasta do jogo. Apenas informa qual executável abrir na modal após a ativação; não altera o fluxo de ativação."}</small>
                </label>
              </div>
            </section>

            <section className="premium-editor__section">
              <div className="premium-editor__section-heading">
                <h4>Arquivos</h4>
                <p>Opcionalmente ajuste a capa, o destino do ZIP e a subpasta de instalação.</p>
              </div>
              <div className="field-grid">
                <label className="field">
                  <span>Cover URL</span>
                  <input value={draft.coverUrl} onChange={(event) => setDraft((current) => ({ ...current, coverUrl: event.target.value }))} placeholder="Preenchida automaticamente se vazio" />
                </label>
                <label className="field">
                  <span>Archive key</span>
                  <input value={draft.archiveKey} onChange={(event) => setDraft((current) => ({ ...current, archiveKey: event.target.value }))} placeholder="Gerada como appId/appId.zip" />
                </label>
                <label className="field field--wide">
                  <span>Subpasta de instalação</span>
                  <input value={draft.installSubpath} onChange={(event) => setDraft((current) => ({ ...current, installSubpath: event.target.value }))} placeholder="Opcional. Ex.: bin64 ou bin64/teste/app" />
                </label>
              </div>
            </section>
          </div>

          <div className="premium-upload-box premium-upload-box--editor">
            <div>
              <strong>ZIP da ativacao</strong>
              <p>
                O arquivo vai para <code>{draft.archiveKey || (draft.appId ? `${draft.appId}/${draft.appId}.zip` : "appId/appId.zip")}</code>.
              </p>
              <p>
                Se informar uma subpasta, os arquivos serao aplicados em <code>{`{pasta-do-jogo}${draft.installSubpath ? `/${draft.installSubpath.replace(/\\/g, "/")}` : ""}`}</code>.
              </p>
            </div>
            <div className="premium-upload-box__actions">
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,application/zip"
                hidden
                onChange={handleArchiveSelected}
              />
              <button
                className="button button--ghost"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadBusy}
                type="button"
              >
                {uploadBusy ? "Enviando ZIP..." : "Selecionar ZIP"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {activeModal === "delete" && deleteTarget && (
        <Modal
          title="Excluir premium"
          subtitle={`O jogo premium ${deleteTarget.name || deleteTarget.appId} sera removido da configuracao.`}
          onClose={() => !deleteBusy && setActiveModal(null)}
          closeDisabled={deleteBusy}
          actions={
            <>
              <button className="button button--ghost" onClick={() => setActiveModal(null)} disabled={deleteBusy}>
                Cancelar
              </button>
              <button className="button button--danger" onClick={handleDelete} disabled={deleteBusy}>
                {deleteBusy ? "Excluindo..." : "Excluir premium"}
              </button>
            </>
          }
        >
          <p className="plain-copy">
            O cadastro sera removido do painel. Se quiser, o ZIP no bucket pode ser reaproveitado depois criando o mesmo appId novamente.
          </p>
        </Modal>
      )}

      {activeModal === "early-access" && earlyAccessTarget && (
        <Modal
          title="Acesso antecipado"
          subtitle={`${earlyAccessTarget.name || earlyAccessTarget.appId}. Essas licencas podem ativar antes da liberacao normal do plano.`}
          onClose={() => !earlyAccessBusy && setActiveModal(null)}
          closeDisabled={earlyAccessBusy}
          actions={
            <button className="button button--primary" onClick={() => setActiveModal(null)} disabled={earlyAccessBusy}>
              Concluir
            </button>
          }
        >
          <label className="field field--wide">
            <span>Adicionar licenca</span>
            <input
              value={earlyAccessSearch}
              onChange={(event) => setEarlyAccessSearch(event.target.value)}
              placeholder="Busque por nome, contato, chave ou ID"
              autoFocus
            />
          </label>

          {earlyAccessSearch.trim() && (
            <div className="premium-early-access__candidates">
              {earlyAccessCandidates.length ? earlyAccessCandidates.map((license) => (
                <button
                  className="premium-early-access__candidate"
                  key={license.id}
                  type="button"
                  disabled={earlyAccessBusy}
                  onClick={() => handleGrantEarlyAccess(license.id)}
                >
                  <strong>{license.name}</strong>
                  <span>{license.contact || license.licenseKey} · {license.planTier || "teste"}</span>
                </button>
              )) : <p className="plain-copy">Nenhuma licenca ativa encontrada.</p>}
            </div>
          )}

          <div className="premium-early-access__selected">
            <p className="field-grid__note">Pessoas com acesso antecipado</p>
            {loadingEarlyAccess ? <p className="plain-copy">Carregando...</p> : earlyAccessEntries.length ? earlyAccessEntries.map((entry) => (
              <div className="premium-early-access__entry" key={entry.licenseId}>
                <div>
                  <strong>{entry.name}</strong>
                  <span>{entry.contact || entry.licenseKey} · {entry.planTier || "teste"}</span>
                </div>
                <button
                  className="button button--danger button--soft button--sm"
                  type="button"
                  disabled={earlyAccessBusy}
                  onClick={() => handleRevokeEarlyAccess(entry.licenseId)}
                >
                  Remover
                </button>
              </div>
            )) : <p className="plain-copy">Nenhuma licenca com acesso antecipado.</p>}
          </div>
        </Modal>
      )}
    </section>
  );
}
