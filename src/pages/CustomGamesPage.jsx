import React, { useEffect, useMemo, useRef, useState } from "react";
import Modal from "../components/Modal";
import { runCustomGameFolderUpload, discardFolderUpload } from "../utils/custom-game-folder-upload";
import { loadUploadCheckpoint, deleteUploadCheckpoint, listUploadCheckpoints } from "../utils/custom-game-upload-store";
import { customGameMetadata, appendCustomGameMetadata } from "../utils/custom-game-metadata";

const EMPTY = {
  id: null, name: "", adminNote: "", adminNotes: { en: "", es: "", fr: "", de: "" }, executablePath: "",
  archiveKey: "", archiveSize: 0, packageType: "zip", originalPackageType: null,
  origin: "native", protectedPaths: [], accessMode: "all", accessLicenseIds: [],
  imagePositionX: 50, imagePositionY: 50, imageZoom: 1, published: false, image: null, zip: null, folderFiles: [],
};


function prettySize(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.round(value / 1024)} KB`;
}

function prettyRate(bytesPerSecond) {
  const value = Number(bytesPerSecond) || 0;
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB/s`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB/s`;
  if (value >= 1024) return `${(value / 1024).toFixed(1)} KB/s`;
  return `${Math.round(value)} B/s`;
}

function prettyPercent(done, total) {
  if (!total) return "0,0%";
  return `${(Math.floor(1000 * Math.min(done, total) / total) / 10).toFixed(1).replace(".", ",")}%`;
}

function prettyDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "calculando…";
  const value = Math.ceil(seconds);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const remaining = value % 60;
  return hours ? `${hours}h ${String(minutes).padStart(2, "0")}min` : `${minutes}min ${String(remaining).padStart(2, "0")}s`;
}

function uploadStats(label, bytes, total, done, count, startedAt) {
  const elapsed = Math.max(.5, (Date.now() - startedAt) / 1000);
  const speed = bytes / elapsed;
  const warmingUp = elapsed < 12 || bytes < Math.min(total * .005, 128 * 1024 ** 2);
  return { label, bytes, total, done, count, speed, etaSeconds: !warmingUp && speed > 0 ? (total - bytes) / speed : null };
}


function makeDraft(game) {
  if (game?.pendingPackage) {
    const pending = game.pendingPackage;
    return { ...EMPTY, ...game, ...pending, id: game.id, gameId: game.id,
      packageType: "zip", originalPackageType: "zip", published: pending.publishRequested,
      pendingPackage: pending, archiveKey: pending.archiveKey, archiveSize: pending.archiveSize };
  }
  return game ? { ...EMPTY, ...game, gameId: game.id, originalPackageType: game.packageType || "zip" }
    : { ...EMPTY, gameId: crypto.randomUUID() };
}

export default function CustomGamesPage({ apiRequest, apiUpload, notify, licenses = [] }) {
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupConfirm, setCleanupConfirm] = useState(false);
  const [cleanupResult, setCleanupResult] = useState(null);
  const cleanupLock = useRef(false);
  async function runCleanup() {
    if (cleanupLock.current) return;
    cleanupLock.current = true; setCleanupBusy(true); setCleanupConfirm(false);
    try {
      const result = await apiRequest('/panel-api/custom-games/cleanup', {method:'POST',mutate:true});
      setCleanupResult(result);
      notify('Limpeza de versões antigas concluída.');
    } catch(error) { notify(error.message || 'Não foi possível concluir a limpeza.'); }
    finally {cleanupLock.current=false;setCleanupBusy(false);}
  }
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState(null);
  const [accessSearch, setAccessSearch] = useState("");
  useEffect(() => { setAccessSearch(""); }, [draft?.gameId]);
  const selectedAccessIds = new Set(draft?.accessLicenseIds || []);
  const accessCandidates = licenses.filter(license => license.status === "active" && !selectedAccessIds.has(license.id) &&
    [license.id, license.name, license.contact, license.licenseKey].some(value => String(value || "").toLowerCase().includes(accessSearch.trim().toLowerCase()))).slice(0, 12);
  const [cropOpen, setCropOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [uploadError, setUploadError] = useState("");
  const uploadController = useRef(null);
  const saveInProgress = useRef(false);
  const folderFilesByGame = useRef(new Map());
  const folderScanByGame = useRef(new Map());
  const [folderSelection, setFolderSelection] = useState(null);
  const [pendingUploads, setPendingUploads] = useState([]);
  const stagedPackages = useRef(new Map());
  const [search, setSearch] = useState("");
  const [publishSelection, setPublishSelection] = useState([]);
  const [publishing, setPublishing] = useState(false);
  const [tab, setTab] = useState("catalog");
  const [rankingDays, setRankingDays] = useState(30);
  const [rankingSort, setRankingSort] = useState("started");
  const [ranking, setRanking] = useState(null);
  const [rankingError, setRankingError] = useState("");
  const [rankingPeriod, setRankingPeriod] = useState("30");
  const [rankingCustomDays, setRankingCustomDays] = useState("30");
  const [selectedGame, setSelectedGame] = useState(null);
  const [people, setPeople] = useState(null);
  const [peoplePage, setPeoplePage] = useState(1);
  const [peopleError, setPeopleError] = useState("");
  useEffect(() => {
    if (tab !== "ranking") return;
    let active = true;
    setRanking(null);
    setRankingError("");
    apiRequest(`/panel-api/custom-games/download-ranking?days=${rankingDays}`)
      .then(result => { if (active) setRanking(result.games || []); })
      .catch(error => { if (active) setRankingError(error.message || "Não foi possível carregar o ranking."); });
    return () => { active = false; };
  }, [tab, rankingDays]);
  useEffect(() => {
    if (tab !== "ranking" || !selectedGame) return;
    let active = true;
    setPeople(null);
    setPeopleError("");
    apiRequest(`/panel-api/custom-games/${encodeURIComponent(selectedGame)}/downloads?days=${rankingDays}&page=${peoplePage}`)
      .then(result => { if (active) setPeople(result); })
      .catch(error => { if (active) setPeopleError(error.message || "Não foi possível carregar os clientes."); });
    return () => { active = false; };
  }, [tab, selectedGame, rankingDays, peoplePage]);
  const imageUrl = useMemo(() => {
    if (!draft) return "";
    if (draft.image) return URL.createObjectURL(draft.image);
    return draft.id && draft.imageVersion ? `/panel-api/custom-games/${draft.id}/image?${draft.pendingPackage ? "pending=1&" : ""}v=${encodeURIComponent(draft.imageVersion)}` : "";
  }, [draft?.image, draft?.id, draft?.imageVersion, draft?.pendingPackage]);
  useEffect(() => () => { if (draft?.image && imageUrl) URL.revokeObjectURL(imageUrl); }, [draft?.image, imageUrl]);
  async function refreshPendingUploads() { setPendingUploads(await listUploadCheckpoints()); }
  useEffect(() => { void refreshPendingUploads(); }, []);
  useEffect(() => {
    if (!busy) return;
    const beforeUnload = event => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [busy]);

  async function load(silent = false) {
    if (!silent) setLoading(true);
    try {
      const result = await apiRequest("/panel-api/custom-games");
      setGames(result.games || []);
    } catch (error) { if (!silent) notify(error.message); }
    finally { if (!silent) setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (!games.some(game => ["queued", "processing"].includes(game.pendingPackage?.indexStatus))) return;
    const timer = setInterval(() => { void load(true); }, 10000);
    return () => clearInterval(timer);
  }, [games]);

  async function uploadZip(file, gameId, signal) {
    const started = await apiRequest("/panel-api/custom-games/upload/initiate", {
      method: "POST", mutate: true, body: { gameId, filename: file.name, sizeBytes: file.size },
    });
    const total = Math.ceil(file.size / started.partSize);
    const parts = new Array(total);
    const loaded = new Array(total).fill(0);
    const startedAt = Date.now();
    let next = 0;
    let failed = false;
    const report = () => setUploadProgress(uploadStats("Enviando ZIP", loaded.reduce((sum, count) => sum + count, 0),
      file.size, parts.filter(Boolean).length, total, startedAt));
    report();
    const worker = async () => {
      while (!failed && next < total) {
        const index = next++;
        const start = index * started.partSize;
        const blob = file.slice(start, Math.min(file.size, start + started.partSize));
        const query = new URLSearchParams({ key: started.key, uploadId: started.uploadId, partNumber: String(index + 1) });
        let lastError;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const result = await apiUpload(`/panel-api/custom-games/upload/part?${query}`, blob, {
              mutate: true, headers: { "Content-Type": "application/octet-stream" }, timeoutMs: 900000,
              signal,
              onProgress: ({ loaded: sent }) => { loaded[index] = Math.min(blob.size, sent); report(); },
            });
            parts[index] = { partNumber: index + 1, etag: result.etag };
            loaded[index] = blob.size;
            report();
            lastError = null;
            break;
          } catch (error) {
            if (signal?.aborted) throw error;
            lastError = error;
            loaded[index] = 0;
            report();
            await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
          }
        }
        if (lastError) { failed = true; throw lastError; }
      }
    };
    try {
      const results = await Promise.allSettled(Array.from({ length: Math.min(4, total) }, worker));
      const error = results.find(result => result.status === "rejected");
      if (error) throw error.reason;
      await apiRequest("/panel-api/custom-games/upload/complete", {
        method: "POST", mutate: true,
        body: { key: started.key, uploadId: started.uploadId, parts, sizeBytes: file.size },
      });
      if (signal?.aborted) {
        await apiRequest("/panel-api/custom-games/upload/discard", {
          method: "POST", mutate: true, body: { key: started.key },
        }).catch(() => {});
        throw new Error("Upload canceled");
      }
      return started.key;
    } catch (error) {
      await apiRequest("/panel-api/custom-games/upload/abort", {
        method: "POST", mutate: true, body: { key: started.key, uploadId: started.uploadId },
      }).catch(() => {});
      throw error;
    } finally { setUploadProgress(null); }
  }

  async function uploadFolder(files, gameId, signal) {
    return runCustomGameFolderUpload({ files, gameId, signal, apiRequest, apiUpload,
      onProgress: setUploadProgress,
      onSession: () => { void refreshPendingUploads(); },
    });
  }

  async function save() {
    if (saveInProgress.current) return;
    saveInProgress.current = true;
    try { await saveDraft(); }
    finally { saveInProgress.current = false; }
  }

  async function saveDraft() {
    if (draft.accessMode === "selected" && !draft.accessLicenseIds.length) return notify("Selecione ao menos uma licença para acessar o jogo.");
    if (uploadController.current) return;
    const selectedFolderFiles = folderFilesByGame.current.get(draft.gameId) || null;
    const selectedFolderCount = selectedFolderFiles?.length || 0;
    setUploadError("");
    if (draft.pendingPackage && draft.packageType !== "zip") {
      return notify("Descarte o ZIP pendente antes de trocar o formato do pacote.");
    }
    const gameName = String(draft.name ?? "").trim();
    const executablePath = String(draft.executablePath ?? "").trim();
    if (draft.published && !gameName) return notify("Informe o nome do jogo antes de publicar.");
    if (draft.published && !draft.image && !draft.imageVersion) return notify("Escolha uma imagem para o card antes de publicar.");
    const pending = draft.packageType === "folder" ? await loadUploadCheckpoint(draft.gameId) : null;
    if (draft.packageType === "folder" && selectedFolderCount > 500000) {
      const message = `A pasta contém ${selectedFolderCount.toLocaleString("pt-BR")} arquivos. O limite é de 500.000 arquivos.`;
      setUploadError(message);
      return notify(message);
    }
    const usingExistingPackage = (draft.originalPackageType === draft.packageType && Boolean(draft.archiveKey)) || Boolean(pending?.manifestKey);
    if (draft.published && draft.packageType === "zip" && !draft.zip && !usingExistingPackage) return notify("Escolha o ZIP do jogo antes de publicar.");
    if (draft.published && draft.packageType === "folder" && !selectedFolderCount && !usingExistingPackage) return notify("Escolha uma pasta do jogo antes de publicar.");
    if (executablePath && !/\.exe$/i.test(executablePath)) return notify("O caminho para Jogar deve terminar em .exe.");
    let metadata;
    try { metadata = customGameMetadata(draft); }
    catch (error) { return notify(error.message); }
    setBusy(true);
    let uploadedPackage = null;
    let saved = false;
    let savedGameId = draft.id;
    const controller = new AbortController();
    uploadController.current = controller;
    try {
      // Persist the draft before transferring bytes so its gameId survives a
      // reload and the upload can be found under Edit again.
      if (!draft.id && draft.packageType === "folder" && selectedFolderCount) {
        const initial = new FormData();
        initial.set("gameId", draft.gameId);
        initial.set("accessMode", draft.accessMode);
        initial.set("accessLicenseIds", JSON.stringify(draft.accessMode === "selected" ? draft.accessLicenseIds : []));
        initial.set("name", gameName);
        initial.set("adminNote", String(draft.adminNote ?? "").trim());
        initial.set("adminNotes", JSON.stringify(draft.adminNotes || {}));
        initial.set("executablePath", executablePath);
        initial.set("imagePositionX", String(draft.imagePositionX));
        initial.set("imagePositionY", String(draft.imagePositionY));
        initial.set("imageZoom", String(draft.imageZoom));
        if (draft.image) initial.set("image", draft.image);
        initial.set("packageType", "folder");
        initial.set("published", "false");
        appendCustomGameMetadata(initial, metadata);
        try { await apiRequest("/panel-api/custom-games", { method: "POST", mutate: true, body: initial }); }
        catch (error) {
          const current = await apiRequest("/panel-api/custom-games");
          if (!current.games?.some(game => game.id === draft.gameId)) throw error;
        }
        savedGameId = draft.gameId;
        setDraft(current => current ? { ...current, id: draft.gameId } : current);
      }
      if (draft.packageType === "zip" && draft.zip) uploadedPackage = { key: await uploadZip(draft.zip, draft.gameId, controller.signal), sizeBytes: draft.zip.size };
      if (draft.packageType === "folder" && selectedFolderCount) uploadedPackage = await uploadFolder(selectedFolderFiles, draft.gameId, controller.signal);
      if (draft.packageType === "folder" && !selectedFolderCount) {
        const stored = await loadUploadCheckpoint(draft.gameId);
        if (stored?.manifestKey) uploadedPackage = { key: stored.manifestKey, sizeBytes: stored.totalSizeBytes };
      }
      if (controller.signal.aborted) throw new Error("Upload canceled");
      const key = uploadedPackage?.key || (usingExistingPackage ? draft.archiveKey : "");
      const body = new FormData();
      body.set("gameId", draft.gameId);
      body.set("accessMode", draft.accessMode);
      body.set("accessLicenseIds", JSON.stringify(draft.accessMode === "selected" ? draft.accessLicenseIds : []));
      body.set("name", gameName);
      body.set("adminNote", String(draft.adminNote ?? "").trim());
      body.set("adminNotes", JSON.stringify(draft.adminNotes || {}));
      body.set("executablePath", executablePath);
      body.set("packageType", draft.packageType);
      body.set("archiveKey", key);
      body.set("imagePositionX", String(draft.imagePositionX));
      body.set("imagePositionY", String(draft.imagePositionY));
      body.set("imageZoom", String(draft.imageZoom));
      body.set("published", String(draft.published));
      appendCustomGameMetadata(body, metadata);
      if (draft.image) body.set("image", draft.image);
      const stageZip = draft.packageType === "zip" && Boolean(uploadedPackage?.key || draft.pendingPackage || stagedPackages.current.has(draft.gameId));
      await apiRequest(stageZip ? "/panel-api/custom-games/stage-zip"
        : savedGameId ? `/panel-api/custom-games/${savedGameId}` : "/panel-api/custom-games", {
        method: stageZip || !savedGameId ? "POST" : "PUT", mutate: true, body,
      });
      saved = true;
      if (draft.packageType === "folder" && uploadedPackage?.key) await deleteUploadCheckpoint(draft.gameId);
      folderFilesByGame.current.delete(draft.gameId);
      folderScanByGame.current.delete(draft.gameId);
      setFolderSelection(current => current?.gameId === draft.gameId ? null : current);
      stagedPackages.current.delete(draft.gameId);
      setDraft(null);
      notify(stageZip ? draft.published ? "ZIP salvo. A indexação começou; publique quando estiver pronto."
        : "ZIP salvo como rascunho. A indexação começou." : draft.published ? "Jogo publicado no Launcher." : "Rascunho salvo.");
      await load();
    } catch (error) {
      if (uploadedPackage?.key && !saved) {
        stagedPackages.current.set(draft.gameId, uploadedPackage.key);
        setDraft(current => current?.gameId === draft.gameId ? {
          ...current, archiveKey: uploadedPackage.key, archiveSize: uploadedPackage.sizeBytes || current.archiveSize,
          originalPackageType: current.packageType, zip: null, folderFiles: [],
        } : current);
      }
      const currentCheckpoint = draft.packageType === "folder" ? await loadUploadCheckpoint(draft.gameId) : null;
      const message = controller.signal.aborted
        ? uploadedPackage?.key ? "O ZIP enviado foi preservado nesta edição para tentar salvar novamente."
          : "Upload cancelado. Os arquivos temporários foram descartados."
        : `${error.message || "Não foi possível salvar o jogo."} ${draft.packageType === "folder" && currentCheckpoint && !/descarte o envio pendente/i.test(error.message || "") ? "O envio anterior continua preservado. Selecione a mesma pasta para retomar ou descarte-o para usar outra." : draft.packageType === "zip" && stagedPackages.current.has(draft.gameId) ? "O ZIP enviado foi preservado nesta edição para tentar novamente." : ""}`.trim();
      setUploadError(message);
      notify(message);
    }
    finally { uploadController.current = null; setUploadProgress(null); setBusy(false); void refreshPendingUploads(); }
  }

  function cancelUpload() {
    if (!uploadController.current || !uploadProgress) return;
    uploadController.current.abort();
    setUploadProgress(current => current ? { ...current, canceling: true } : current);
  }

  async function closeDraft() {
    if (!draft || busy) return;
    if (draft.packageType === "zip" && stagedPackages.current.has(draft.gameId)) {
      try {
        await apiRequest("/panel-api/custom-games/upload/discard", {
          method: "POST", mutate: true, body: { key: stagedPackages.current.get(draft.gameId) },
        });
        stagedPackages.current.delete(draft.gameId);
      } catch (error) { notify(error.message); return; }
    }
    setUploadError("");
    folderFilesByGame.current.delete(draft.gameId);
    folderScanByGame.current.delete(draft.gameId);
    setFolderSelection(current => current?.gameId === draft.gameId ? null : current);
    setDraft(null);
    await refreshPendingUploads();
  }

  async function discardPendingUpload(gameId) {
    setBusy(true);
    try {
      const stored = await loadUploadCheckpoint(gameId);
      if (stored?.manifestKey) {
        await apiRequest("/panel-api/custom-games/upload/discard", {
          method: "POST", mutate: true, body: { key: stored.manifestKey },
        });
        await deleteUploadCheckpoint(gameId);
      } else await discardFolderUpload(gameId, apiRequest);
      stagedPackages.current.delete(gameId);
      await refreshPendingUploads();
      notify("Envio pendente descartado.");
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  }

  function selectGameFolder(event, gameId) {
    const files = event.currentTarget.files;
    if (!files?.length) return;
    folderFilesByGame.current.set(gameId, files);
    const token = {};
    folderScanByGame.current.set(gameId, token);
    setFolderSelection({ gameId, count: files.length, totalBytes: null, scanning: true });
    if (files.length > 500000) {
      setFolderSelection({ gameId, count: files.length, totalBytes: null, scanning: false });
      return;
    }

    let index = 0;
    let totalBytes = 0;
    const scanChunk = () => {
      if (folderScanByGame.current.get(gameId) !== token) return;
      const end = Math.min(files.length, index + 10000);
      for (; index < end; index++) totalBytes += files[index].size;
      if (index < files.length) {
        window.setTimeout(scanChunk, 0);
        return;
      }
      setFolderSelection({ gameId, count: files.length, totalBytes, scanning: false });
    };
    window.setTimeout(scanChunk, 0);
  }

  async function chooseGameFolder(gameId) {
    let directory;
    try { directory = await window.showDirectoryPicker({ mode: "read" }); }
    catch (error) {
      if (error?.name !== "AbortError") notify(error.message || "Não foi possível abrir a pasta escolhida.");
      return;
    }

    const token = {};
    folderScanByGame.current.set(gameId, token);
    folderFilesByGame.current.delete(gameId);
    const selected = [];
    const pending = [];
    let totalBytes = 0;
    let lastReport = 0;
    const report = (force = false) => {
      const now = performance.now();
      if (!force && now - lastReport < 250) return;
      lastReport = now;
      setFolderSelection({ gameId, directoryName: directory.name, count: selected.length,
        totalBytes, scanning: true, error: "" });
    };
    setFolderSelection({ gameId, directoryName: directory.name, count: 0, totalBytes: 0, scanning: true, error: "" });

    const materializeBatch = async () => {
      if (!pending.length) return;
      const batch = pending.splice(0, pending.length);
      const metadata = await Promise.all(batch.map(async ({ handle, path }) => {
        const file = await handle.getFile();
        return { name: file.name, size: file.size, lastModified: file.lastModified,
          handle, merlinRelativePath: `${directory.name}/${path}` };
      }));
      if (folderScanByGame.current.get(gameId) !== token) return;
      for (const file of metadata) {
        selected.push(file);
        totalBytes += file.size;
      }
      if (selected.length > 500000) throw new Error("A pasta ultrapassa o limite de 500.000 arquivos.");
      if (totalBytes > 200 * 1024 ** 3) throw new Error("A pasta ultrapassa o limite de 200 GiB.");
      report();
    };

    const walk = async (handle, parentPath = "") => {
      for await (const [name, entry] of handle.entries()) {
        if (folderScanByGame.current.get(gameId) !== token) return;
        const path = parentPath ? `${parentPath}/${name}` : name;
        if (entry.kind === "directory") await walk(entry, path);
        else {
          pending.push({ handle: entry, path });
          if (pending.length >= 64) await materializeBatch();
        }
      }
    };

    try {
      await walk(directory);
      await materializeBatch();
      if (folderScanByGame.current.get(gameId) !== token) return;
      if (!selected.length) throw new Error("A pasta selecionada não contém arquivos.");
      folderFilesByGame.current.set(gameId, selected);
      setFolderSelection({ gameId, directoryName: directory.name, count: selected.length,
        totalBytes, scanning: false, error: "" });
    } catch (error) {
      if (folderScanByGame.current.get(gameId) !== token) return;
      folderFilesByGame.current.delete(gameId);
      setFolderSelection({ gameId, directoryName: directory.name, count: selected.length,
        totalBytes, scanning: false, error: error.message || "Não foi possível ler essa pasta." });
    }
  }

  function cancelFolderScan(gameId) {
    folderScanByGame.current.delete(gameId);
    folderFilesByGame.current.delete(gameId);
    setFolderSelection(current => current?.gameId === gameId ? null : current);
  }

  async function remove(game) {
    if (!window.confirm(`Excluir “${game.name || "Rascunho sem nome"}” e seu pacote do bucket?`)) return;
    try {
      if (pendingUploads.some(upload => upload.gameId === game.id && !upload.manifestKey)) await discardFolderUpload(game.id, apiRequest);
      await apiRequest(`/panel-api/custom-games/${game.id}`, { method: "DELETE", mutate: true });
      await deleteUploadCheckpoint(game.id);
      await refreshPendingUploads();
      notify("Jogo removido do catálogo.");
      await load();
    } catch (error) { notify(error.message); }
  }

  async function discardStaged(game) {
    if (!window.confirm(`Descartar o ZIP pendente de “${game.pendingPackage?.name || game.name || "Rascunho sem nome"}”? A versão publicada continuará disponível.`)) return;
    try {
      await apiRequest(`/panel-api/custom-games/${game.id}/discard-staged-zip`, { method: "POST", mutate: true });
      notify("ZIP pendente descartado. A versão publicada não mudou.");
      await load();
    } catch (error) { notify(error.message); }
  }

  async function publishReady() {
    if (!publishSelection.length || publishing) return;
    setPublishing(true);
    try {
      let count = 0;
      const failed = [];
      for (let offset = 0; offset < publishSelection.length; offset += 50) {
        const result = await apiRequest("/panel-api/custom-games/publish-ready", {
          method: "POST", mutate: true, body: { gameIds: publishSelection.slice(offset, offset + 50) },
        });
        count += result.published?.length || 0;
        failed.push(...(result.failed || []));
      }
      if (count) notify(`${count} ${count === 1 ? "jogo publicado" : "jogos publicados"} no Launcher.`);
      if (failed.length) notify(`${failed.length} ${failed.length === 1 ? "jogo não foi publicado" : "jogos não foram publicados"}: ${failed.map(item => item.error).join("; ")}`);
      setPublishSelection([]);
      await load();
    } catch (error) { notify(error.message); }
    finally { setPublishing(false); }
  }

  const shown = games.filter(game => game.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const readyToPublish = games.filter(game => game.pendingPackage?.indexStatus === "ready" && game.pendingPackage.publishRequested);
  const imageStyle = draft && imageUrl ? {
    backgroundImage: `url("${imageUrl}")`, backgroundPosition: `${draft.imagePositionX}% ${draft.imagePositionY}%`,
    transform: `scale(${draft.imageZoom})`, transformOrigin: `${draft.imagePositionX}% ${draft.imagePositionY}%`,
  } : {};
  const pendingUpload = draft && pendingUploads.find(upload => upload.gameId === draft.gameId);
  const currentFolderSelection = draft && folderSelection?.gameId === draft.gameId ? folderSelection : null;

  return <section className="page page--custom-games">
    <div className="page__header page__header--split">
      <div><p className="eyebrow">Launcher</p><h1>Baixe e Jogue</h1><p>Catálogo de jogos em ZIP ou pasta, instalados pelo Merlin em uma unidade escolhida pelo cliente.</p></div>
      {tab === "catalog" && <div className="page__actions">{readyToPublish.length > 0 && <button className="button button--primary" onClick={() => setPublishSelection(readyToPublish.map(game => game.id))}>Publicar prontos ({readyToPublish.length})</button>}<button className="button button--ghost" onClick={() => setCleanupConfirm(true)} disabled={cleanupBusy || busy}>{cleanupBusy ? 'Limpando versões…' : 'Limpar versões antigas'}</button><button className="button button--ghost" onClick={() => load()} disabled={loading}>Atualizar</button><button className="button button--primary" onClick={() => { setUploadError(""); setDraft(makeDraft(null)); }}>+ Novo jogo</button></div>}
    </div>
    {cleanupConfirm && <Modal title="Limpar versões antigas?" subtitle="A rotina automática roda diariamente à 00h de Brasília." onClose={() => setCleanupConfirm(false)} actions={<><button className="button button--ghost" onClick={() => setCleanupConfirm(false)}>Cancelar</button><button className="button button--primary" onClick={runCleanup}>Executar limpeza</button></>}><p>Serão conferidas versões antigas e uploads abandonados. Jogos atuais, arquivos compartilhados e versões protegidas por downloads ativos serão preservados.</p></Modal>}
    {cleanupResult && <p className="finance-note" role="status">Limpeza concluída: {cleanupResult.versions?.deleted || 0} versões removidas, {cleanupResult.versions?.skipped || 0} preservadas e {cleanupResult.versions?.failed || 0} falhas. Uploads abandonados limpos: {cleanupResult.uploads?.cleaned || 0}. A rotina continua diariamente à 00h de Brasília.</p>}
    <div className="billing-mail-tabs finance-tabs" role="tablist" aria-label="Seções de Baixe e Jogue">
      <button type="button" id="custom-games-catalog-tab" role="tab" aria-controls="custom-games-catalog-panel" aria-selected={tab === "catalog"} className={tab === "catalog" ? "is-active" : ""} onClick={() => setTab("catalog")}>Cadastro de jogos</button>
      <button type="button" id="custom-games-ranking-tab" role="tab" aria-controls="custom-games-ranking-panel" aria-selected={tab === "ranking"} className={tab === "ranking" ? "is-active" : ""} onClick={() => setTab("ranking")}>Ranking</button>
    </div>
    {tab === "ranking" && <section className="panel finance-panel" id="custom-games-ranking-panel" role="tabpanel" aria-labelledby="custom-games-ranking-tab">
      <div className="section-heading"><div><p className="eyebrow">Downloads</p><h2>Ranking de jogos</h2></div></div>
      <div className="report-filters"><label className="field-shell"><span>Período</span><select value={rankingPeriod} onChange={e => { const value = e.target.value; setRankingPeriod(value); if (value !== "custom") { setRankingDays(Number(value)); setPeoplePage(1); } }}><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="365">Último ano</option><option value="1095">Últimos 3 anos</option><option value="custom">Escolher dias</option></select></label>
      {rankingPeriod === "custom" && <form className="finance-toolbar" onSubmit={e => { e.preventDefault(); setRankingDays(Number(rankingCustomDays)); setPeoplePage(1); }}><label className="field-shell"><span>Quantos dias?</span><input type="number" min="1" max="1095" required value={rankingCustomDays} onChange={e => setRankingCustomDays(e.target.value)} /></label><button className="button button--ghost button--sm">Aplicar</button></form>}
      <label className="field-shell"><span>Ordenar por</span><select value={rankingSort} onChange={e => setRankingSort(e.target.value)}><option value="started">Mais iniciados</option><option value="licenses">Mais licenças</option><option value="completed">Mais concluídos</option></select></label></div>
      <p className="finance-note">Últimos {rankingDays} dias · Clique em um jogo para ver quem baixou.</p>
      <details className="finance-note"><summary>Como contamos?</summary>Contamos cada início, inclusive tentativas repetidas. A mesma licença pode ter tentado mais de uma vez. Conclusões só são registradas desde 1º de novembro de 2026; os registros anteriores não informam se o download terminou.</details>
      {rankingError ? <p role="alert">{rankingError}</p> : ranking === null ? <p>Carregando ranking…</p> : ranking.length === 0 ? <p>Nenhum download iniciado no período.</p> : <div className="ranking-list">{[...ranking].sort((a, b) => b[rankingSort] - a[rankingSort] || a.name.localeCompare(b.name)).map((game, index) => <article className="finance-license ranking-item" key={game.game_id}><strong>{index + 1}. {game.name}</strong><span>{game.started} downloads iniciados · {game.licenses} licenças</span><button type="button" className="button button--ghost button--sm" aria-expanded={selectedGame === game.game_id} onClick={() => { setSelectedGame(selectedGame === game.game_id ? null : game.game_id); setPeoplePage(1); }}>{selectedGame === game.game_id ? "Ocultar clientes" : "Ver quem baixou"}</button>{selectedGame === game.game_id && <div>{peopleError ? <p role="alert">{peopleError}</p> : !people ? <p>Carregando clientes…</p> : <><div className="finance-license-list">{people.people.map(person => <div key={person.license_id}><strong>{person.name}</strong> <small>· Licença #{person.license_id} · {person.started === 1 ? "1 início" : `${person.started} inícios (repetiu ${person.started - 1}x)`}{person.completed > 0 ? ` · ${person.completed} concluído(s)` : ""}</small></div>)}</div>{(peoplePage > 1 || people.hasMore) && <div className="page__actions"><button type="button" className="button button--ghost button--sm" disabled={peoplePage === 1} onClick={() => setPeoplePage(page => page - 1)}>Anterior</button><span>Página {peoplePage}</span><button type="button" className="button button--ghost button--sm" disabled={!people.hasMore} onClick={() => setPeoplePage(page => page + 1)}>Próxima</button></div>}</>}</div>}</article>)}</div>}
    </section>}
    {tab === "catalog" && <section className="panel" id="custom-games-catalog-panel" role="tabpanel" aria-labelledby="custom-games-catalog-tab">
      <label className="field"><span>Buscar jogo</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nome do jogo" /></label>
      {loading ? <div className="empty-state"><h3>Carregando jogos…</h3></div> : shown.length ? <div className="custom-games-admin-grid">{shown.map(game =>
        <article className="custom-games-admin-card" key={game.id}>
          <div className="custom-games-admin-image">{game.imageVersion ? <img src={`/panel-api/custom-games/${game.id}/image?v=${encodeURIComponent(game.imageVersion)}`} alt="" style={{ objectPosition: `${game.imagePositionX}% ${game.imagePositionY}%`, transform: `scale(${game.imageZoom || 1})`, transformOrigin: `${game.imagePositionX}% ${game.imagePositionY}%` }} /> : <span>Sem imagem</span>}</div>
          <div><h2>{game.name || game.pendingPackage?.name || "Rascunho sem nome"}</h2><p>{game.archiveKey && !game.archiveKey.startsWith("draft/") ? `${prettySize(game.archiveSize)} · ${game.packageType === "folder" ? "Pasta" : "ZIP"}` : "Pacote ainda não publicado"} · {game.executablePath ? "Botão Jogar ativo" : "Sem botão Jogar"}</p><p>{game.origin === "port" ? "Port" : "Nativo"}</p><div className="custom-games-admin-badges"><span className={`badge ${game.published ? "badge--emerald" : "badge--muted"}`}>{game.published ? "Publicado" : "Rascunho"}</span>{game.pendingPackage && <span className={`badge ${game.pendingPackage.indexStatus === "ready" ? "badge--emerald" : game.pendingPackage.indexStatus === "failed" ? "badge--warning" : "badge--muted"}`}>{game.pendingPackage.indexStatus === "ready" ? game.pendingPackage.publishRequested ? "Pronto para publicar" : "ZIP pronto · rascunho" : game.pendingPackage.indexStatus === "failed" ? "Falha na indexação" : "Indexando"}</span>}</div>{game.pendingPackage && <p className="custom-games-admin-pending-note">{game.pendingPackage.indexStatus === "failed" ? game.pendingPackage.error : game.pendingPackage.indexStatus === "ready" ? `Novo ZIP validado · ${prettySize(game.pendingPackage.archiveSize)}. A versão atual permanece disponível até publicar.` : `Preparando o índice do novo ZIP${game.pendingPackage.totalFiles ? ` · ${game.pendingPackage.processedFiles}/${game.pendingPackage.totalFiles} arquivos` : ""}. Pode fechar esta página.`}</p>}</div>
          <div className="custom-games-admin-actions"><button className="button button--ghost button--sm" onClick={() => { setUploadError(""); setDraft(makeDraft(game)); }}>Editar</button>{game.pendingPackage?.indexStatus === "ready" && game.pendingPackage.publishRequested && <button className="button button--primary button--sm" onClick={() => setPublishSelection([game.id])}>Publicar</button>}{game.pendingPackage && <button className="button button--ghost button--sm" onClick={() => discardStaged(game)}>Descartar ZIP</button>}<button className="button button--danger button--soft button--sm" onClick={() => remove(game)}>Excluir</button></div>
        </article>)}</div> : <div className="empty-state"><h3>Nenhum jogo cadastrado</h3><p>Crie um jogo para começar.</p></div>}
    </section>}
    {publishSelection.length > 0 && <Modal title={publishSelection.length === 1 ? "Publicar jogo" : `Publicar ${publishSelection.length} jogos`} subtitle="Confira os pacotes preparados antes de disponibilizá-los no Launcher." onClose={() => { if (!publishing) setPublishSelection([]); }} closeDisabled={publishing} actions={<><button className="button button--ghost" disabled={publishing} onClick={() => setPublishSelection([])}>Cancelar</button><button className="button button--primary" disabled={publishing} onClick={publishReady}>{publishing ? "Publicando…" : "Confirmar publicação"}</button></>}>
      <div className="custom-games-admin-publish-list"><p>A versão atual continua disponível até você confirmar. Após publicar, o Launcher verá o novo pacote:</p><ul>{publishSelection.map(id => { const game = games.find(item => item.id === id); return <li key={id}>{game?.pendingPackage?.name || game?.name || "Rascunho sem nome"} · ZIP {prettySize(game?.pendingPackage?.archiveSize)}</li>; })}</ul></div>
    </Modal>}
    {draft && <Modal title={draft.id ? "Editar jogo" : "Novo jogo"} subtitle="Salve como rascunho e complete os dados antes de publicar no Launcher." dismissOnBackdrop={false} onClose={closeDraft} closeDisabled={busy} closeConfirmMessage="Fechar a edição? O progresso do envio será preservado para continuar depois." actions={<><button className="button button--ghost" disabled={busy} onClick={() => { void closeDraft(); }}>Fechar</button><button className="button button--primary" disabled={busy || Boolean(currentFolderSelection?.scanning)} onClick={save}>{busy ? "Salvando…" : currentFolderSelection?.scanning ? "Lendo pasta…" : draft.packageType === "zip" && (draft.zip || draft.pendingPackage || stagedPackages.current.has(draft.gameId)) ? "Salvar e indexar" : draft.published ? "Publicar jogo" : "Salvar rascunho"}</button></>}>
      <div className="custom-games-admin-form">
        <label className="field"><span>Disponibilidade</span><select disabled={busy} value={draft.accessMode} onChange={e => setDraft(current => ({ ...current, accessMode: e.target.value }))}><option value="all">Todas as licenças elegíveis</option><option value="selected">Somente licenças selecionadas</option></select><small>As regras atuais de acesso ao Baixe e Jogue continuam valendo.</small></label>
        {draft.accessMode === "selected" && <div>
          <label className="field"><span>Adicionar licença</span><input disabled={busy} value={accessSearch} onChange={e => setAccessSearch(e.target.value)} placeholder="Busque por nome, contato, chave ou ID" /></label>
          {accessSearch.trim() && <div className="premium-early-access__candidates">{accessCandidates.length ? accessCandidates.map(license => <button type="button" disabled={busy} className="premium-early-access__candidate" key={license.id} onClick={() => { setDraft(current => ({ ...current, accessLicenseIds: [...current.accessLicenseIds, license.id] })); setAccessSearch(""); }}><strong>{license.name}</strong><span>{license.contact || license.licenseKey} · {license.planTier || "teste"}</span></button>) : <p className="plain-copy">Nenhuma licença ativa encontrada.</p>}</div>}
          <div className="premium-early-access__selected"><p className="field-grid__note">Pessoas com acesso ao jogo</p>{draft.accessLicenseIds.length ? draft.accessLicenseIds.map(id => { const license = licenses.find(item => item.id === id); return <div className="premium-early-access__entry" key={id}><div><strong>{license?.name || `Licença #${id}`}</strong><span>{license?.contact || license?.licenseKey || `#${id}`} · {license?.planTier || "teste"}</span></div><button type="button" disabled={busy} className="button button--danger button--soft button--sm" onClick={() => setDraft(current => ({ ...current, accessLicenseIds: current.accessLicenseIds.filter(value => value !== id) }))}>Remover</button></div>; }) : <p className="plain-copy">Selecione ao menos uma licença.</p>}</div>
        </div>}
        {uploadError && <p className="custom-games-admin-error" role="alert">{uploadError}</p>}
        {pendingUpload && !busy && <div className="empty-state"><p>{pendingUpload.manifestKey ? "O envio está concluído. Salve o jogo para vincular os arquivos." : "O envio anterior está preservado. Selecione a mesma pasta para continuar ou descarte-o para enviar outra."}</p><button type="button" className="button button--ghost button--sm" onClick={() => discardPendingUpload(draft.gameId)}>Descartar envio pendente</button></div>}
        <label className="field"><span>Nome</span><input maxLength="120" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="field"><span>Origem</span><select value={draft.origin || "native"} onChange={e => setDraft(current => ({ ...current, origin: e.target.value }))}><option value="native">Nativo</option><option value="port">Port</option></select></label>
        <label className="field"><span>Caminhos preservados na atualização (opcional)</span><textarea rows="3" maxLength="5000" placeholder={draft.origin === "port" ? "user\nsaves\nsettings.ini" : "saves\nsettings.ini"} value={(draft.protectedPaths || []).filter(path => draft.origin !== "port" || path.toLocaleLowerCase() !== "game").join("\n")} onChange={e => { const paths = e.target.value.split(/\r?\n/); setDraft(current => ({ ...current, protectedPaths: paths })); }} /><small>Um caminho relativo por linha. Essas pastas e arquivos mantêm os dados locais durante a atualização.{draft.origin === "port" ? " Em ports, game é atualizada se vier no novo pacote; se não vier, permanece como está." : ""}</small></label>
        <label className="field"><span>Anotação / tutorial (opcional)</span><textarea rows="4" maxLength="5000" value={draft.adminNote} onChange={e => setDraft({ ...draft, adminNote: e.target.value })} /><small>Se houver anotação, traduza-a abaixo antes de publicar.</small></label>
        {Object.entries({ en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão" }).map(([language, label]) =>
          <label className="field" key={language}><span>Anotação em {label} (opcional)</span><textarea rows="2" maxLength="5000" value={draft.adminNotes?.[language] || ""} onChange={e => setDraft(current => ({ ...current, adminNotes: { ...current.adminNotes, [language]: e.target.value } }))} /></label>)}
        <label className="field"><span>Executável relativo à pasta do jogo (opcional)</span><input placeholder="Game/Game.exe" value={draft.executablePath} onChange={e => setDraft({ ...draft, executablePath: e.target.value })} /><small>Sem esse caminho, o Launcher não exibirá Jogar.</small></label>
        <fieldset className="custom-games-package-options"><legend>Formato do pacote</legend><label className={`custom-games-package-option${draft.packageType === "zip" ? " is-selected" : ""}`}><input type="radio" name="customGamePackageType" checked={draft.packageType === "zip"} onChange={() => setDraft(current => ({ ...current, packageType: "zip" }))} /><span><strong>Arquivo ZIP</strong><small>Até 100 GiB · o Launcher descompacta após baixar</small></span></label><label className={`custom-games-package-option${draft.packageType === "folder" ? " is-selected" : ""}`}><input type="radio" name="customGamePackageType" checked={draft.packageType === "folder"} onChange={() => setDraft(current => ({ ...current, packageType: "folder" }))} /><span><strong>Pasta do jogo</strong><small>Até 200 GiB · arquivos agrupados em pacotes de até 200 MiB</small></span></label></fieldset>
        {draft.packageType === "zip" ? <label className="field"><span>ZIP do jogo</span><input type="file" accept=".zip,application/zip" onChange={e => setDraft(current => ({ ...current, zip: e.target.files?.[0] || null }))} />{(draft.zip || (draft.originalPackageType === "zip" && draft.archiveKey)) && <small>{draft.zip ? `${draft.zip.name} · ${prettySize(draft.zip.size)}` : `ZIP atual · ${prettySize(draft.archiveSize)}`}</small>}</label> : <div className="field"><span>Pasta do jogo</span>{typeof window.showDirectoryPicker === "function" ? <button type="button" className="button button--ghost" onClick={() => void chooseGameFolder(draft.gameId)} disabled={busy || currentFolderSelection?.scanning}>Escolher pasta</button> : <input type="file" webkitdirectory="" directory="" multiple onChange={event => selectGameFolder(event, draft.gameId)} />}<small>{currentFolderSelection ? currentFolderSelection.error || `${currentFolderSelection.directoryName ? `${currentFolderSelection.directoryName} · ` : ""}${currentFolderSelection.count.toLocaleString("pt-BR")} arquivos${currentFolderSelection.scanning ? " · lendo pasta…" : currentFolderSelection.totalBytes != null ? ` · ${prettySize(currentFolderSelection.totalBytes)}` : ""}` : draft.originalPackageType === "folder" && draft.archiveKey ? `Pasta atual · ${prettySize(draft.archiveSize)}` : "Selecione a pasta que contém os arquivos do jogo. O diretório escolhido vira a raiz da instalação."}</small>{currentFolderSelection?.scanning && <div className="custom-games-folder-scan" role="status"><progress aria-label="Lendo os arquivos da pasta" /><button type="button" className="button button--ghost button--sm" onClick={() => cancelFolderScan(draft.gameId)}>Cancelar leitura</button></div>}</div>}
        {uploadProgress && <div className="custom-games-admin-progress" role="status">
          <div className="custom-games-admin-progress__heading">
            <strong>{uploadProgress.canceling ? "Cancelando upload…" : uploadProgress.label}</strong>
            <button type="button" className="button button--danger button--soft button--sm" onClick={cancelUpload} disabled={uploadProgress.canceling || uploadProgress.finalizing}>{uploadProgress.indexing ? "Parar espera" : "Cancelar upload"}</button>
          </div>
          {uploadProgress.metadataPhase ? <div className="custom-games-admin-progress__meter">
            <span>
              {uploadProgress.metadataBatchesCompleted}
              {uploadProgress.metadataBatchTotal ? ` de ${uploadProgress.metadataBatchTotal}` : ""}
              {uploadProgress.metadataPhase === "processing" ? " lotes conferidos" : " lotes enviados"}
              {uploadProgress.metadataBatchTotal ? ` · ${Math.max(0, uploadProgress.metadataBatchTotal - uploadProgress.metadataBatchesCompleted)} restantes` : ""}
            </span>
            <progress aria-label={uploadProgress.label} max={uploadProgress.metadataBatchTotal || 1}
              value={uploadProgress.metadataBatchTotal ? uploadProgress.metadataBatchesCompleted : undefined} />
            <small>Os arquivos já foram enviados. O Merlin confere a lista antes de disponibilizar o jogo.</small>
          </div> : uploadProgress.preparingPlan ? <div className="custom-games-admin-progress__meter">
            <span>{uploadProgress.label}: {uploadProgress.done || 0} de {uploadProgress.count || 0} arquivos</span>
            <progress max={uploadProgress.count || 1} value={uploadProgress.done || 0} />
          </div> : <div className="custom-games-admin-progress__meter">
            <span>{uploadProgress.indexing ? "Índice preparado" : "Dados enviados"}: {prettySize(uploadProgress.bytes)} de {prettySize(uploadProgress.total)} · {prettyPercent(uploadProgress.bytes, uploadProgress.total)}</span>
            <progress max={uploadProgress.total} value={uploadProgress.bytes} />
          </div>}
          {uploadProgress.folder && !uploadProgress.preparingPlan && !uploadProgress.metadataPhase && <>
            <div className="custom-games-admin-progress__meter">
              <span>Arquivos preparados: {uploadProgress.preparedFiles || 0} de {uploadProgress.count}</span>
              <progress max={uploadProgress.count} value={uploadProgress.preparedFiles || 0} />
            </div>
            <small>Arquivos confirmados: {uploadProgress.done} de {uploadProgress.count} · Pacotes e arquivos enviados: {uploadProgress.confirmedObjects || 0}/{uploadProgress.totalObjects || 0}</small>
          </>}
          {uploadProgress.indexing && uploadProgress.count > 0 && <small>Arquivos indexados: {uploadProgress.done} de {uploadProgress.count}</small>}
          {!uploadProgress.indexing && !uploadProgress.metadataPhase && <>
          <div className="custom-games-admin-progress__details">
            <span>Velocidade atual: {prettyRate(uploadProgress.speed)}</span>
            <span>{uploadProgress.finalizing ? "Conferindo arquivos…" : uploadProgress.etaHint || `Restante estimado: ≈ ${prettyDuration(uploadProgress.etaSeconds)}`}</span>
          </div>
          {uploadProgress.elapsedSeconds != null && <small>Tempo decorrido: {prettyDuration(uploadProgress.elapsedSeconds)} · Média total: {prettyRate(uploadProgress.averageSpeed)}</small>}
          {uploadProgress.resumePersistent === false && <small>O navegador não permitiu salvar a retomada. Mantenha esta aba aberta até concluir.</small>}
          </>}
        </div>}
        <label className="field"><span>Imagem · JPG, PNG ou WebP até 8 MB</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setDraft({ ...draft, image: e.target.files?.[0] || null })} /></label>
        {imageUrl && <><div className="custom-games-admin-preview"><div style={imageStyle} /></div><button className="button button--ghost button--sm" type="button" onClick={() => setCropOpen(true)}>Ajustar enquadramento</button></>}
        <label className="checkbox-row"><input type="checkbox" checked={draft.published} onChange={e => setDraft({ ...draft, published: e.target.checked })} /><span>{draft.packageType === "zip" && (draft.zip || draft.pendingPackage || stagedPackages.current.has(draft.gameId)) ? "Preparar para publicação após indexar" : "Publicado no Launcher"}</span></label>
        {draft.packageType === "zip" && (draft.zip || draft.pendingPackage || stagedPackages.current.has(draft.gameId)) && <small>O ZIP não aparece no Launcher até a indexação terminar e você confirmar “Publicar” no card.</small>}
      </div>
    </Modal>}
    {draft && cropOpen && imageUrl && <Modal title="Ajustar imagem" subtitle="Prévia do card Baixe e Jogue." onClose={() => setCropOpen(false)} actions={<button className="button button--primary" onClick={() => setCropOpen(false)}>Aplicar</button>}>
      <div className="custom-games-admin-preview"><div style={imageStyle} /></div>
      <div className="home-admin-position-controls">
        {[ ["Horizontal", "imagePositionX", 0, 100, 1], ["Vertical", "imagePositionY", 0, 100, 1], ["Zoom", "imageZoom", 1, 4, 0.01] ].map(([label, key, min, max, step]) =>
          <label key={key}><span>{label} <strong>{key === "imageZoom" ? `${Number(draft[key]).toFixed(2)}×` : `${draft[key]}%`}</strong></span><input type="range" min={min} max={max} step={step} value={draft[key]} onChange={e => setDraft(current => ({ ...current, [key]: Number(e.target.value) }))} /></label>)}
      </div>
    </Modal>}
  </section>;
}
