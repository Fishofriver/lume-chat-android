"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  CheckCircle2,
  Download,
  FileText,
  HardDrive,
  Loader2,
  Play,
  Puzzle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";

import { FullScreenPage } from "@/components/FullScreenPage";
import { useConfirmation } from "@/components/ConfirmDialog";
import { logAudit, textToBase64 } from "@/lib/client/audit";
import { buildDiagnosticReport } from "@/lib/client/diagnostics";
import { LumeFiles } from "@/lib/client/files";
import {
  DEFAULT_PLUGIN_SOURCE_URL,
  OFFICE_PLUGIN_ID,
  RUNTIME_PLUGIN_ID,
  LumeExtensions,
  cachePluginIndex,
  comparePluginVersions,
  describeExtensionError,
  formatByteSize,
  getPluginIndexToken,
  isPluginActive,
  loadCachedPluginIndex,
  loadPluginAutoUpdate,
  loadPluginSource,
  savePluginAutoUpdate,
  savePluginSource,
  setPluginIndexToken,
  type InstalledPlugin,
  type OfficeProbeResult,
  type PluginDownloadProgress,
  type PluginIndexEntry,
  type PluginStorageInfo,
  type RuntimeProbeResult,
} from "@/lib/client/extensions";

interface PluginsPageProps {
  onClose: () => void;
  zIndex?: number;
}

function phaseLabel(progress: PluginDownloadProgress): string {
  if (progress.phase === "downloading") {
    const percent = progress.percent ?? 0;
    return `下载中 ${percent}%（${formatByteSize(progress.received ?? 0)} / ${formatByteSize(progress.total ?? 0)}）`;
  }
  if (progress.phase === "verifying") return "校验哈希与签名…";
  if (progress.phase === "extracting") {
    return progress.entries ? `解压 rootfs…（${progress.entries} 个文件）` : "解压 rootfs…";
  }
  return progress.phase === "done" ? "安装完成" : progress.phase;
}

export function PluginsPage({ onClose, zIndex }: PluginsPageProps) {
  const { ask, dialog } = useConfirmation();
  const [sourceUrl, setSourceUrl] = useState("");
  const [token, setToken] = useState("");
  const [indexPlugins, setIndexPlugins] = useState<PluginIndexEntry[]>([]);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [indexLoading, setIndexLoading] = useState(false);
  const [indexError, setIndexError] = useState("");
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [storage, setStorage] = useState<PluginStorageInfo | null>(null);
  const [deviceAbi, setDeviceAbi] = useState("");
  const [progressMap, setProgressMap] = useState<Record<string, PluginDownloadProgress | undefined>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState<RuntimeProbeResult | null>(null);
  const [officeProbeBusy, setOfficeProbeBusy] = useState(false);
  const [officeProbeResult, setOfficeProbeResult] = useState<OfficeProbeResult | null>(null);
  const [autoUpdate, setAutoUpdate] = useState(false);
  const [localInstallBusy, setLocalInstallBusy] = useState(false);
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);
  const [toggleBusyId, setToggleBusyId] = useState<string | null>(null);
  const autoUpdateRef = useRef(false);
  const aliveRef = useRef(true);

  const refreshLocal = useCallback(async () => {
    try {
      const [listed, info, abiInfo] = await Promise.all([
        LumeExtensions.listInstalled(),
        LumeExtensions.getStorageInfo(),
        LumeExtensions.deviceAbi(),
      ]);
      if (!aliveRef.current) return;
      setInstalled(Array.isArray(listed.plugins) ? listed.plugins : []);
      setStorage(info);
      setDeviceAbi(abiInfo.abi);
    } catch (error) {
      if (aliveRef.current) setActionError(describeExtensionError(error));
    }
  }, []);

  const loadIndex = useCallback(async (url: string, tokenValue: string) => {
    if (!url.trim()) {
      setIndexError("请先填写插件索引地址");
      return;
    }
    setIndexLoading(true);
    setIndexError("");
    try {
      const result = await LumeExtensions.fetchIndex({ url: url.trim(), token: tokenValue.trim() || undefined });
      if (!aliveRef.current) return;
      const plugins = Array.isArray(result.plugins) ? result.plugins : [];
      setIndexPlugins(plugins);
      const now = Date.now();
      setFetchedAt(now);
      cachePluginIndex(url.trim(), plugins, now);
      void runAutoUpdate(plugins, url.trim(), tokenValue);
    } catch (error) {
      if (aliveRef.current) setIndexError(describeExtensionError(error));
    } finally {
      if (aliveRef.current) setIndexLoading(false);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    setAutoUpdate(loadPluginAutoUpdate());
    const source = loadPluginSource().url;
    setSourceUrl(source);
    const cached = loadCachedPluginIndex(source);
    if (cached) {
      setIndexPlugins(cached.plugins);
      setFetchedAt(cached.fetchedAt);
    }
    const listenerPromise = LumeExtensions.addListener("downloadProgress", (data) => {
      if (!data?.pluginId) return;
      if (data.phase === "done") {
        setProgressMap((prev) => ({ ...prev, [data.pluginId]: undefined }));
        void refreshLocal();
      } else {
        setProgressMap((prev) => ({ ...prev, [data.pluginId]: data }));
      }
    });
    void (async () => {
      try {
        const savedToken = await getPluginIndexToken();
        if (aliveRef.current) setToken(savedToken);
        await refreshLocal();
        if (source) await loadIndex(source, savedToken);
      } catch (error) {
        if (aliveRef.current) setActionError(describeExtensionError(error));
      }
    })();
    return () => {
      aliveRef.current = false;
      void listenerPromise.then((handle) => handle.remove()).catch(() => undefined);
    };
  }, [loadIndex, refreshLocal]);

  const runtimeInstalled = useMemo(
    () => installed.find((plugin) => plugin.id === RUNTIME_PLUGIN_ID) ?? null,
    [installed],
  );
  const runtimeEntries = useMemo(
    () => indexPlugins.filter((plugin) => plugin.id === RUNTIME_PLUGIN_ID),
    [indexPlugins],
  );
  const runtimeAvailable = useMemo(
    () => runtimeEntries.find((plugin) => plugin.abi === deviceAbi) ?? null,
    [runtimeEntries, deviceAbi],
  );
  const runtimeHasUpdate = Boolean(
    runtimeInstalled &&
      runtimeAvailable &&
      comparePluginVersions(runtimeAvailable.version, runtimeInstalled.version) > 0,
  );
  const officeInstalledPlugin = useMemo(
    () => installed.find((plugin) => plugin.id === OFFICE_PLUGIN_ID) ?? null,
    [installed],
  );
  const officeInstalled = Boolean(officeInstalledPlugin);
  const officeEntries = useMemo(
    () => indexPlugins.filter((plugin) => plugin.id === OFFICE_PLUGIN_ID),
    [indexPlugins],
  );
  const officeAvailable = useMemo(
    () => officeEntries.find((plugin) => plugin.abi === deviceAbi) ?? null,
    [officeEntries, deviceAbi],
  );
  const officeHasUpdate = Boolean(
    officeInstalledPlugin &&
      officeAvailable &&
      comparePluginVersions(officeAvailable.version, officeInstalledPlugin.version) > 0,
  );
  const officeRequiredRuntime = useMemo(() => {
    const dep = (officeAvailable?.dependencies ?? []).find((item) =>
      item.startsWith(RUNTIME_PLUGIN_ID),
    );
    const match = dep?.match(/>=\s*([0-9][0-9.]*)/);
    return match ? match[1] : "";
  }, [officeAvailable]);
  const officeRuntimeCompatible = Boolean(
    runtimeInstalled &&
      (!officeRequiredRuntime ||
        comparePluginVersions(runtimeInstalled.version, officeRequiredRuntime) >= 0),
  );

  async function handleSaveSource() {
    const url = sourceUrl.trim() || DEFAULT_PLUGIN_SOURCE_URL;
    setSourceUrl(url);
    setActionError("");
    setNotice("");
    savePluginSource(url);
    try {
      await setPluginIndexToken(token);
    } catch (error) {
      setIndexError(describeExtensionError(error));
      return;
    }
    await loadIndex(url, token);
    logAudit("plugin", "更新插件源", "info", url);
  }

  async function handleInstall(
    id: string,
    options?: { url?: string; token?: string; silent?: boolean },
  ) {
    const url = options?.url ?? (sourceUrl.trim() || DEFAULT_PLUGIN_SOURCE_URL);
    const tokenValue = options?.token ?? token;
    setBusyId(id);
    setActionError("");
    if (!options?.silent) setNotice("");
    setProbeResult(null);
    setOfficeProbeResult(null);
    try {
      const result = await LumeExtensions.installPlugin({
        id,
        indexUrl: url,
        token: tokenValue.trim() || undefined,
      });
      if (!aliveRef.current) return;
      setNotice(`${result.installed?.name || id} 已安装（v${result.installed?.version || ""}）`);
      logAudit(
        "plugin",
        options?.silent ? "自动更新插件" : "安装插件",
        "allowed",
        `${result.installed?.name || id} v${result.installed?.version || ""}`,
      );
      setProgressMap((prev) => ({ ...prev, [id]: undefined }));
      await refreshLocal();
    } catch (error) {
      if (aliveRef.current) setActionError(describeExtensionError(error));
      logAudit(
        "plugin",
        options?.silent ? "自动更新插件" : "安装插件",
        "error",
        `${id}: ${describeExtensionError(error)}`,
      );
      setProgressMap((prev) => ({ ...prev, [id]: undefined }));
    } finally {
      if (aliveRef.current) setBusyId(null);
    }
  }

  async function runAutoUpdate(
    plugins: PluginIndexEntry[],
    url: string,
    tokenValue: string,
  ) {
    if (!loadPluginAutoUpdate() || autoUpdateRef.current) return;
    autoUpdateRef.current = true;
    try {
      const listed = await LumeExtensions.listInstalled();
      const local = Array.isArray(listed.plugins) ? listed.plugins : [];
      const abiInfo = await LumeExtensions.deviceAbi();
      const abi = abiInfo.abi;
      const runtimeInstalled = local.find((plugin) => plugin.id === RUNTIME_PLUGIN_ID);
      const runtimeAvail = plugins.find(
        (plugin) => plugin.id === RUNTIME_PLUGIN_ID && plugin.abi === abi,
      );
      if (
        runtimeInstalled &&
        runtimeAvail &&
        comparePluginVersions(runtimeAvail.version, runtimeInstalled.version) > 0
      ) {
        await handleInstall(RUNTIME_PLUGIN_ID, { url, token: tokenValue, silent: true });
      }
      const afterRuntime = await LumeExtensions.listInstalled();
      const localNow = Array.isArray(afterRuntime.plugins) ? afterRuntime.plugins : [];
      const runtimeNow = localNow.find((plugin) => plugin.id === RUNTIME_PLUGIN_ID);
      const officeInstalled = localNow.find((plugin) => plugin.id === OFFICE_PLUGIN_ID);
      const officeAvail = plugins.find(
        (plugin) => plugin.id === OFFICE_PLUGIN_ID && plugin.abi === abi,
      );
      if (
        officeInstalled &&
        officeAvail &&
        comparePluginVersions(officeAvail.version, officeInstalled.version) > 0
      ) {
        const dep = (officeAvail.dependencies ?? []).find((item) =>
          item.startsWith(RUNTIME_PLUGIN_ID),
        );
        const match = dep?.match(/>=\s*([0-9][0-9.]*)/);
        const required = match ? match[1] : "";
        if (required && (!runtimeNow || comparePluginVersions(runtimeNow.version, required) < 0)) {
          logAudit("plugin", "自动更新插件", "denied", `${OFFICE_PLUGIN_ID} 依赖运行环境 >= ${required}`);
        } else {
          await handleInstall(OFFICE_PLUGIN_ID, { url, token: tokenValue, silent: true });
        }
      }
    } catch (error) {
      logAudit("plugin", "自动更新插件", "error", describeExtensionError(error));
    } finally {
      autoUpdateRef.current = false;
    }
  }

  async function handleCancel(id: string) {
    try {
      await LumeExtensions.cancelInstall({ id });
      logAudit("plugin", "取消插件安装", "info", id);
    } catch (error) {
      setActionError(describeExtensionError(error));
    }
  }

  function requestUninstall(plugin: InstalledPlugin) {
    ask({
      title: "卸载插件",
      description: `确定卸载「${plugin.name}」吗？插件文件和数据会被删除。`,
      onConfirm: () => { void handleUninstall(plugin); },
    });
  }

  async function handleUninstall(plugin: InstalledPlugin) {
    setActionError("");
    setNotice("");
    setProbeResult(null);
    setOfficeProbeResult(null);
    try {
      await LumeExtensions.uninstallPlugin({ id: plugin.id });
      if (!aliveRef.current) return;
      setNotice(`已卸载「${plugin.name}」`);
      logAudit("plugin", "卸载插件", "allowed", `${plugin.name} v${plugin.version}`);
      await refreshLocal();
    } catch (error) {
      if (aliveRef.current) setActionError(describeExtensionError(error));
      logAudit("plugin", "卸载插件", "error", `${plugin.name}: ${describeExtensionError(error)}`);
    }
  }

  async function handleRollback(plugin: InstalledPlugin) {
    if (!window.confirm(`切换到 v${plugin.previousVersion || "旧版本"}？`)) return;
    setActionError("");
    setNotice("");
    setProbeResult(null);
    setOfficeProbeResult(null);
    try {
      const result = await LumeExtensions.rollbackPlugin({ id: plugin.id });
      if (!aliveRef.current) return;
      setNotice(`已切换到 v${result.version}`);
      logAudit("plugin", "回滚插件", "allowed", `${plugin.name} → v${result.version}`);
      await refreshLocal();
    } catch (error) {
      if (aliveRef.current) setActionError(describeExtensionError(error));
      logAudit("plugin", "回滚插件", "error", `${plugin.name}: ${describeExtensionError(error)}`);
    }
  }

  async function handleProbe() {
    setProbeBusy(true);
    setActionError("");
    setProbeResult(null);
    try {
      const result = await LumeExtensions.probeRuntime();
      if (aliveRef.current) setProbeResult(result);
    } catch (error) {
      if (aliveRef.current) setActionError(describeExtensionError(error));
    } finally {
      if (aliveRef.current) setProbeBusy(false);
    }
  }

  async function handleToggleEnabled(plugin: InstalledPlugin, enabled: boolean) {
    setToggleBusyId(plugin.id);
    setActionError("");
    setNotice("");
    if (!enabled) {
      if (plugin.id === RUNTIME_PLUGIN_ID) setProbeResult(null);
      if (plugin.id === OFFICE_PLUGIN_ID) setOfficeProbeResult(null);
    }
    try {
      const updated = await LumeExtensions.setPluginEnabled({ id: plugin.id, enabled });
      if (!aliveRef.current) return;
      setNotice(`${updated?.name || plugin.name} 已${enabled ? "启用" : "停用"}`);
      logAudit(
        "plugin",
        enabled ? "启用插件" : "停用插件",
        "allowed",
        `${plugin.name} v${plugin.version}`,
      );
      await refreshLocal();
    } catch (error) {
      const message = describeExtensionError(error);
      if (aliveRef.current) setActionError(message);
      logAudit(
        "plugin",
        enabled ? "启用插件" : "停用插件",
        "error",
        `${plugin.name}: ${message}`,
      );
    } finally {
      if (aliveRef.current) setToggleBusyId(null);
    }
  }

  async function handleProbeOffice() {
    setOfficeProbeBusy(true);
    setActionError("");
    setOfficeProbeResult(null);
    try {
      const result = await LumeExtensions.probeOffice();
      if (aliveRef.current) setOfficeProbeResult(result);
    } catch (error) {
      if (aliveRef.current) setActionError(describeExtensionError(error));
    } finally {
      if (aliveRef.current) setOfficeProbeBusy(false);
    }
  }

  function handleToggleAutoUpdate(enabled: boolean) {
    setAutoUpdate(enabled);
    savePluginAutoUpdate(enabled);
    logAudit("plugin", enabled ? "开启插件自动更新" : "关闭插件自动更新", "info");
  }

  async function handlePickLocalPlugin() {
    setLocalInstallBusy(true);
    setActionError("");
    setNotice("");
    try {
      const result = await LumeExtensions.pickLocalPlugin();
      if (!aliveRef.current) return;
      setNotice(
        `已安装本地插件「${result.installed?.name || ""}」v${result.installed?.version || ""}`,
      );
      logAudit(
        "plugin",
        "安装本地插件包",
        "allowed",
        `${result.installed?.id || ""} v${result.installed?.version || ""}`,
      );
      await refreshLocal();
    } catch (error) {
      const message = describeExtensionError(error);
      if (aliveRef.current) setActionError(message);
      logAudit("plugin", "安装本地插件包", "error", message);
    } finally {
      if (aliveRef.current) setLocalInstallBusy(false);
    }
  }

  async function handleExportPluginDiagnostics() {
    setDiagnosticsBusy(true);
    setActionError("");
    try {
      const now = new Date();
      const pad = (value: number) => String(value).padStart(2, "0");
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const snapshot = [
        buildDiagnosticReport(),
        "",
        "插件诊断快照",
        `导出时间: ${now.toISOString()}`,
        `插件源: ${sourceUrl.trim() || DEFAULT_PLUGIN_SOURCE_URL}`,
        `自动更新: ${autoUpdate ? "开启" : "关闭"}`,
        `设备架构: ${deviceAbi || "未知"}`,
        `插件占用: ${storage ? formatByteSize(storage.pluginsBytes) : "未知"}`,
        `可用空间: ${storage ? formatByteSize(storage.freeBytes) : "未知"}`,
        `应用版本: ${storage?.appVersion || "未知"}`,
        `索引条目: ${indexPlugins.length}`,
        `索引错误: ${indexError || "无"}`,
        `最近错误: ${actionError || "无"}`,
        "",
        "已安装插件:",
        ...(installed.length > 0
          ? installed.map(
              (plugin) =>
                 `- ${plugin.id} v${plugin.version} (${plugin.abi || "?"}) ${formatByteSize(plugin.sizeOnDisk)} ${plugin.enabled === false ? "disabled" : "enabled"}${plugin.previousVersion ? ` previous=v${plugin.previousVersion}` : ""}${plugin.local ? ` local sha256=${plugin.localSha256 || ""}` : ""}`,
            )
          : ["- 无"]),
        "",
        "索引中的安装包:",
        ...(indexPlugins.length > 0
          ? indexPlugins.map(
              (plugin) =>
                `- ${plugin.id} v${plugin.version} (${plugin.abi}) ${formatByteSize(plugin.size)}`,
            )
          : ["- 无"]),
      ].join("\n");
      const displayName = `lume-plugins-${stamp}.txt`;
      await LumeFiles.saveBase64ToDownloads({
        base64: textToBase64(snapshot),
        displayName,
        mime: "text/plain",
      });
      if (!aliveRef.current) return;
      setNotice(`已导出插件诊断：${displayName}`);
      logAudit("plugin", "导出插件诊断", "allowed", displayName);
    } catch (error) {
      const message = describeExtensionError(error);
      if (aliveRef.current) setActionError(message);
      logAudit("plugin", "导出插件诊断", "error", message);
    } finally {
      if (aliveRef.current) setDiagnosticsBusy(false);
    }
  }

  const runtimeProgress = progressMap[RUNTIME_PLUGIN_ID];
  const runtimeBusy = busyId === RUNTIME_PLUGIN_ID;
  const officeProgress = progressMap[OFFICE_PLUGIN_ID];
  const officeBusy = busyId === OFFICE_PLUGIN_ID;
  const runtimeActive = isPluginActive(runtimeInstalled);
  const officeActive = isPluginActive(officeInstalledPlugin);

  return (
    <FullScreenPage
      title="插件"
      onClose={onClose}
      zIndex={zIndex}
      right={
        <button
          type="button"
          onClick={() => void refreshLocal()}
          className="grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-black/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent dark:hover:bg-white/[0.07]"
          aria-label="刷新插件状态"
          title="刷新"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        </button>
      }
    >
      <div className="mx-auto w-full max-w-2xl px-4 py-5">
        <div className="mb-4 rounded-2xl border border-line/70 bg-surface/70 px-4 py-3 text-xs leading-5 text-muted">
          Lume 的插件用于扩展本机能力。插件包从插件源下载，安装前会校验 Ed25519 签名、SHA-256、设备架构与应用版本；默认使用 Lume 官方插件源，也可以填写自定义索引地址。
        </div>

        <section className="mb-4 rounded-2xl border border-line/70 bg-surface px-4 py-4 shadow-sm">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
            <Puzzle className="h-4 w-4 text-accent" aria-hidden="true" />
            插件源
          </div>
          <label className="block text-[11px] text-faint" htmlFor="lume-plugin-index-url">
            索引地址
          </label>
          <input
            id="lume-plugin-index-url"
            value={sourceUrl}
            onChange={(event) => setSourceUrl(event.target.value)}
            placeholder={DEFAULT_PLUGIN_SOURCE_URL}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="mt-1 w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
          />
          <p className="mt-1.5 text-[11px] leading-4 text-faint">
            留空使用默认插件源；填写自定义地址后会覆盖默认源，保存在本机。
          </p>
          <label className="mt-3 block text-[11px] text-faint" htmlFor="lume-plugin-index-token">
            访问令牌（可选，保存在本机安全存储中）
          </label>
          <input
            id="lume-plugin-index-token"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder="留空表示不使用令牌"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="mt-1 w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSaveSource()}
              disabled={indexLoading || Boolean(busyId)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-50"
            >
              {indexLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Download className="h-3.5 w-3.5" aria-hidden="true" />}
              保存并加载索引
            </button>
            <span className="text-[11px] text-faint">
              {indexLoading
                ? "正在获取并校验索引…"
                : indexError
                  ? ""
                  : fetchedAt
                    ? `已加载 ${indexPlugins.length} 个安装包（${new Date(fetchedAt).toLocaleString()}）`
                    : "尚未加载索引"}
            </span>
          </div>
          {indexError ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs leading-5 text-red-600 dark:text-red-300">
              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {indexError}
            </p>
          ) : null}
        </section>

        <section className="mb-4 rounded-2xl border border-line/70 bg-surface px-4 py-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-ink">自动更新与本地安装</div>
              <p className="mt-1 text-[11px] leading-4 text-faint">
                开启后，加载插件索引时会自动安装已安装插件的新版本；安装前仍会校验包签名与哈希。本地插件包需包含合法的
                plugin.json 与 rootfs.tar.gz，请只安装可信来源的文件。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoUpdate}
              aria-label="自动更新插件"
              onClick={() => handleToggleAutoUpdate(!autoUpdate)}
              className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                autoUpdate ? "bg-accent" : "bg-black/15 dark:bg-white/20"
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  autoUpdate ? "translate-x-5" : "translate-x-0.5"
                }`}
              />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handlePickLocalPlugin()}
              disabled={localInstallBusy || Boolean(busyId)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
            >
              {localInstallBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {localInstallBusy ? "正在安装…" : "选择本地插件包（.zip）"}
            </button>
            <button
              type="button"
              onClick={() => void handleExportPluginDiagnostics()}
              disabled={diagnosticsBusy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
            >
              {diagnosticsBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {diagnosticsBusy ? "正在导出…" : "导出插件诊断"}
            </button>
          </div>
        </section>

        <section className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-line/70 bg-surface/70 px-4 py-2.5 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
            可用 {storage ? formatByteSize(storage.freeBytes) : "…"}
          </span>
          <span>插件占用 {storage ? formatByteSize(storage.pluginsBytes) : "…"}</span>
          <span>设备架构 {deviceAbi || storage?.abi || "…"}</span>
          <span>应用版本 {storage?.appVersion || "…"}</span>
        </section>

        {notice ? (
          <p className="mb-4 flex items-start gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs leading-5 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {notice}
          </p>
        ) : null}
        {actionError ? (
          <p className="mb-4 flex items-start gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs leading-5 text-red-600 dark:text-red-300">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {actionError}
          </p>
        ) : null}

        <div className="space-y-3">
          <section className="rounded-2xl border border-line/70 bg-surface px-4 py-4 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <Boxes className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink">虚拟运行环境</h2>
                  {runtimeInstalled ? (
                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      已安装 v{runtimeInstalled.version}
                    </span>
                  ) : (
                    <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] text-muted dark:bg-white/[0.08]">
                      未安装
                    </span>
                  )}
                  {runtimeHasUpdate ? (
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                      可更新到 v{runtimeAvailable?.version}
                    </span>
                  ) : null}
                  {runtimeInstalled ? (
                    <>
                      {!runtimeActive ? (
                        <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                          已停用
                        </span>
                      ) : null}
                      <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-muted">
                        {toggleBusyId === RUNTIME_PLUGIN_ID ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : null}
                        {runtimeActive ? "启用" : "停用"}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={runtimeActive}
                          aria-label="启用虚拟运行环境"
                          disabled={toggleBusyId === RUNTIME_PLUGIN_ID}
                          onClick={() => void handleToggleEnabled(runtimeInstalled, !runtimeActive)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${
                            runtimeActive ? "bg-accent" : "bg-black/15 dark:bg-white/20"
                          }`}
                        >
                          <span
                            className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                              runtimeActive ? "translate-x-[18px]" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      </span>
                    </>
                  ) : null}
                </div>
                <p className="mt-1.5 text-xs leading-5 text-muted">
                  PRoot + Ubuntu 24.04.5 LTS 最小运行环境，为办公文档转换等后续插件提供受控 Linux 运行时，不包含 LibreOffice，也不会向对话暴露终端或任意命令。
                </p>
                <p className="mt-1 text-[11px] leading-4 text-faint">
                  插件 ID：{RUNTIME_PLUGIN_ID} · 不含 LibreOffice
                  {runtimeAvailable
                    ? ` · 当前设备安装包 ${formatByteSize(runtimeAvailable.size)}（v${runtimeAvailable.version}，${runtimeAvailable.abi}）`
                    : ""}
                </p>
                {runtimeAvailable?.changelog?.length ? (
                  <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] leading-4 text-muted">
                    {runtimeAvailable.changelog.slice(0, 4).map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {runtimeProgress ? (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>{phaseLabel(runtimeProgress)}</span>
                      <span>{runtimeProgress.phase === "downloading" ? `${runtimeProgress.percent ?? 0}%` : ""}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]">
                      {runtimeProgress.phase === "downloading" ? (
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-200"
                          style={{ width: `${Math.max(2, runtimeProgress.percent ?? 0)}%` }}
                        />
                      ) : (
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-accent" />
                      )}
                    </div>
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {!runtimeInstalled || runtimeHasUpdate ? (
                    <button
                      type="button"
                      onClick={() => void handleInstall(RUNTIME_PLUGIN_ID)}
                      disabled={Boolean(busyId) || !runtimeAvailable || indexLoading}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-50"
                    >
                      {runtimeBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {runtimeInstalled ? "更新" : "安装"}
                      {runtimeAvailable ? `（${formatByteSize(runtimeAvailable.size)}）` : ""}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleInstall(RUNTIME_PLUGIN_ID)}
                      disabled={Boolean(busyId) || !runtimeAvailable || indexLoading}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      重新安装
                    </button>
                  )}
                  {runtimeBusy ? (
                    <button
                      type="button"
                      onClick={() => void handleCancel(RUNTIME_PLUGIN_ID)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 dark:hover:bg-white/[0.07]"
                    >
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      取消
                    </button>
                  ) : null}
                  {runtimeInstalled ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleProbe()}
                        disabled={probeBusy || Boolean(busyId) || !runtimeActive}
                        title={!runtimeActive ? "请先启用虚拟运行环境" : undefined}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
                      >
                        {probeBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        测试运行环境
                      </button>
                      {runtimeInstalled.previousVersion ? (
                        <button
                          type="button"
                          onClick={() => void handleRollback(runtimeInstalled)}
                          disabled={Boolean(busyId)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          切换到 v{runtimeInstalled.previousVersion}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => requestUninstall(runtimeInstalled)}
                        disabled={Boolean(busyId) || officeInstalled}
                        title={officeInstalled ? "请先卸载依赖它的办公文件插件" : undefined}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-500/10 disabled:opacity-50 dark:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        卸载
                      </button>
                    </>
                  ) : null}
                </div>
                {!runtimeAvailable && indexPlugins.length > 0 && !runtimeInstalled ? (
                  <p className="mt-2 text-[11px] leading-4 text-faint">
                    当前索引中没有适配本机架构（{deviceAbi || "未知"}）的安装包。
                  </p>
                ) : null}
                {runtimeInstalled && storage ? (
                  <p className="mt-2 text-[11px] text-faint">
                    已安装占用 {formatByteSize(runtimeInstalled.sizeOnDisk)}
                    {runtimeInstalled.installedAt
                      ? ` · 安装于 ${new Date(runtimeInstalled.installedAt).toLocaleString()}`
                      : ""}
                  </p>
                ) : null}
              </div>
            </div>
            {probeResult ? (
              <div
                className={`mt-3 rounded-xl border px-3 py-2.5 ${
                  probeResult.ok
                    ? "border-emerald-500/30 bg-emerald-500/10"
                    : "border-red-500/30 bg-red-500/10"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink">
                  {probeResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-600 dark:text-red-300" aria-hidden="true" />
                  )}
                  {probeResult.ok ? "运行环境正常" : `运行环境测试失败（退出码 ${probeResult.exitCode}）`}
                  <span className="font-normal text-muted">
                    耗时 {probeResult.durationMs} ms
                    {probeResult.memoryKb ? ` · 内存峰值 ${(probeResult.memoryKb / 1024).toFixed(1)} MB` : ""}
                  </span>
                </div>
                <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/[0.04] px-2.5 py-2 font-mono text-[10px] leading-4 text-muted dark:bg-white/[0.06]">
                  {probeResult.output.trim()}
                </pre>
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl border border-line/70 bg-surface px-4 py-4 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-ink">办公文件（LibreOffice）</h2>
                  {officeInstalledPlugin ? (
                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                      已安装 v{officeInstalledPlugin.version}
                    </span>
                  ) : (
                    <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] text-muted dark:bg-white/[0.08]">
                      未安装
                    </span>
                  )}
                  {officeHasUpdate ? (
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                      可更新到 v{officeAvailable?.version}
                    </span>
                  ) : null}
                  {officeInstalledPlugin ? (
                    <>
                      {!officeActive ? (
                        <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                          已停用
                        </span>
                      ) : null}
                      <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-muted">
                        {toggleBusyId === OFFICE_PLUGIN_ID ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : null}
                        {officeActive ? "启用" : "停用"}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={officeActive}
                          aria-label="启用办公文件插件"
                          disabled={toggleBusyId === OFFICE_PLUGIN_ID}
                          onClick={() => void handleToggleEnabled(officeInstalledPlugin, !officeActive)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 ${
                            officeActive ? "bg-accent" : "bg-black/15 dark:bg-white/20"
                          }`}
                        >
                          <span
                            className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                              officeActive ? "translate-x-[18px]" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      </span>
                    </>
                  ) : null}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      officeRuntimeCompatible && runtimeActive
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                    }`}
                  >
                    依赖：虚拟运行环境
                    {!runtimeInstalled
                      ? "未安装"
                      : !runtimeActive
                        ? `已停用 v${runtimeInstalled.version}`
                        : officeRuntimeCompatible
                          ? `已安装 v${runtimeInstalled.version}`
                          : `需要 >= ${officeRequiredRuntime}`}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-muted">
                  使用 LibreOffice headless 进行复杂 Office 文档的读取与格式转换（例如 .doc/.docx/.xls/.xlsx/.ppt/.pptx 转 PDF，或生成复杂排版文档）。它只包含 LibreOffice 及脚本、字体、配置，不重复内置 Ubuntu。
                </p>
                <p className="mt-1 text-[11px] leading-4 text-faint">
                  插件 ID：{OFFICE_PLUGIN_ID}
                  {officeAvailable
                    ? ` · 当前设备安装包 ${formatByteSize(officeAvailable.size)}（v${officeAvailable.version}，${officeAvailable.abi}）`
                    : ""}
                </p>
                {officeAvailable?.changelog?.length ? (
                  <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] leading-4 text-muted">
                    {officeAvailable.changelog.slice(0, 4).map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                ) : null}
                {officeProgress ? (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>{phaseLabel(officeProgress)}</span>
                      <span>{officeProgress.phase === "downloading" ? `${officeProgress.percent ?? 0}%` : ""}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]">
                      {officeProgress.phase === "downloading" ? (
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-200"
                          style={{ width: `${Math.max(2, officeProgress.percent ?? 0)}%` }}
                        />
                      ) : (
                        <div className="h-full w-1/3 animate-pulse rounded-full bg-accent" />
                      )}
                    </div>
                  </div>
                ) : null}
                <div className="mt-3 flex flex-wrap gap-2">
                  {!runtimeInstalled ? (
                    <button
                      type="button"
                      onClick={() => void handleInstall(RUNTIME_PLUGIN_ID)}
                      disabled={Boolean(busyId) || !runtimeAvailable || indexLoading}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      先安装虚拟运行环境
                    </button>
                  ) : null}
                  {runtimeInstalled && !officeRuntimeCompatible && officeRequiredRuntime ? (
                    <button
                      type="button"
                      onClick={() => void handleInstall(RUNTIME_PLUGIN_ID)}
                      disabled={Boolean(busyId) || !runtimeAvailable || indexLoading}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      更新虚拟运行环境
                    </button>
                  ) : null}
                  {officeRuntimeCompatible ? (
                    <>
                      {!officeInstalled || officeHasUpdate ? (
                        <button
                          type="button"
                            onClick={() => void handleInstall(OFFICE_PLUGIN_ID)}
                            disabled={Boolean(busyId) || !officeAvailable || indexLoading || !runtimeActive}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-50"
                        >
                          {officeBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {officeInstalled ? "更新" : "安装"}
                          {officeAvailable ? `（${formatByteSize(officeAvailable.size)}）` : ""}
                        </button>
                      ) : (
                        <button
                          type="button"
                            onClick={() => void handleInstall(OFFICE_PLUGIN_ID)}
                            disabled={Boolean(busyId) || !officeAvailable || indexLoading || !runtimeActive}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          重新安装
                        </button>
                      )}
                      {officeBusy ? (
                        <button
                          type="button"
                          onClick={() => void handleCancel(OFFICE_PLUGIN_ID)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 dark:hover:bg-white/[0.07]"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          取消
                        </button>
                      ) : null}
                      {officeInstalledPlugin ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleProbeOffice()}
                            disabled={officeProbeBusy || Boolean(busyId) || !officeActive || !runtimeActive}
                            title={!officeActive || !runtimeActive ? "请先启用办公文件插件与虚拟运行环境" : undefined}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
                          >
                            {officeProbeBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            测试办公插件
                          </button>
                          {officeInstalledPlugin.previousVersion ? (
                            <button
                              type="button"
                              onClick={() => void handleRollback(officeInstalledPlugin)}
                              disabled={Boolean(busyId)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/[0.07]"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              切换到 v{officeInstalledPlugin.previousVersion}
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => requestUninstall(officeInstalledPlugin)}
                            disabled={Boolean(busyId)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-600 transition hover:bg-red-500/10 disabled:opacity-50 dark:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            卸载
                          </button>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </div>
                {!officeAvailable && indexPlugins.length > 0 ? (
                  <p className="mt-2 text-[11px] leading-4 text-faint">
                    当前索引中没有适配本机架构（{deviceAbi || "未知"}）的办公文件插件安装包。
                  </p>
                ) : null}
                {officeInstalledPlugin && storage ? (
                  <p className="mt-2 text-[11px] text-faint">
                    已安装占用 {formatByteSize(officeInstalledPlugin.sizeOnDisk)}
                    {officeInstalledPlugin.installedAt
                      ? ` · 安装于 ${new Date(officeInstalledPlugin.installedAt).toLocaleString()}`
                      : ""}
                  </p>
                ) : null}
              </div>
            </div>
            {officeProbeResult ? (
              <div
                className={`mt-3 rounded-xl border px-3 py-2.5 ${
                  officeProbeResult.ok
                    ? "border-emerald-500/30 bg-emerald-500/10"
                    : "border-red-500/30 bg-red-500/10"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink">
                  {officeProbeResult.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-600 dark:text-red-300" aria-hidden="true" />
                  )}
                  {officeProbeResult.ok ? "办公插件正常" : `办公插件测试失败（退出码 ${officeProbeResult.exitCode}）`}
                  <span className="font-normal text-muted">耗时 {officeProbeResult.durationMs} ms</span>
                </div>
                <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/[0.04] px-2.5 py-2 font-mono text-[10px] leading-4 text-muted dark:bg-white/[0.06]">
                  {officeProbeResult.output.trim()}
                </pre>
              </div>
            ) : null}
          </section>

          <div className="flex items-start gap-2 rounded-2xl border border-dashed border-line bg-transparent px-4 py-3 text-[11px] leading-5 text-faint">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            插件只从已签名的索引安装；下载完成后先校验 SHA-256 与 Ed25519 签名，再检查文件大小、ABI 与应用版本。旧版本会保留至新版本安装成功，可回滚；卸载虚拟运行环境前需先卸载依赖它的插件。
          </div>
        </div>
      </div>
      {dialog}
    </FullScreenPage>
  );
}
