"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import {
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  Bell,
  Check,
  ChevronRight,
  Database,
  Loader2,
  Lock,
  Server,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import { useBackHandler } from "@/lib/client/back";
import {
  getBatteryOptimizationStatus,
  getNotificationPermissionStatus,
  openSystemSettings,
  requestBatteryOptimizationExemption,
  requestNotificationPermission,
} from "@/lib/client/shell";

const STEPS = ["隐私说明", "权限与后台", "服务商"] as const;

interface OnboardingProps {
  hasProvider: boolean;
  providerLabel?: string;
  onOpenProviders: () => void;
  onFinish: () => void;
}

interface PermissionState {
  granted: boolean;
  sdk: number;
}

export default function Onboarding({
  hasProvider,
  providerLabel,
  onOpenProviders,
  onFinish,
}: OnboardingProps) {
  const [step, setStep] = useState(0);
  const [notification, setNotification] = useState<PermissionState | null>(null);
  const [batteryIgnoring, setBatteryIgnoring] = useState<boolean | null>(null);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [batteryBusy, setBatteryBusy] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [autostartVisited, setAutostartVisited] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const autoPromptedRef = useRef(false);
  const native = Capacitor.isNativePlatform();

  const refreshPermissions = useCallback(async () => {
    if (!native) return;
    try {
      const [nextNotification, nextBattery] = await Promise.all([
        getNotificationPermissionStatus(),
        getBatteryOptimizationStatus(),
      ]);
      setNotification(nextNotification);
      setBatteryIgnoring(nextBattery.ignoring);
    } catch {
      /* Keep the last known state if the bridge is temporarily unavailable. */
    }
  }, [native]);

  useEffect(() => {
    if (step !== 1) return;
    void refreshPermissions();
  }, [step, refreshPermissions]);

  useEffect(() => {
    if (step !== 1) return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshPermissions();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [step, refreshPermissions]);

  const requestNotifications = useCallback(async () => {
    if (!native) {
      setNotice("浏览器预览无法直接修改系统权限，请在 Lume App 中操作。");
      return;
    }
    setNotificationBusy(true);
    setError("");
    setNotice("");
    try {
      const granted = await requestNotificationPermission();
      await refreshPermissions();
      if (!granted) {
        setNotice("通知权限尚未开启。可再次点击开启，或到系统设置中手动允许通知。");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "请求通知权限失败。");
    } finally {
      setNotificationBusy(false);
    }
  }, [native, refreshPermissions]);

  useEffect(() => {
    if (step !== 1 || autoPromptedRef.current) return;
    autoPromptedRef.current = true;
    void (async () => {
      if (!native) return;
      const status = await getNotificationPermissionStatus();
      setNotification(status);
      if (!status.granted) {
        await requestNotifications();
      }
    })();
  }, [step, native, requestNotifications]);

  const requestBattery = useCallback(async () => {
    if (!native) {
      setNotice("浏览器预览无法直接加入电池白名单，请在 Lume App 中操作。");
      return;
    }
    setBatteryBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await requestBatteryOptimizationExemption();
      if (result.ignoring) {
        setBatteryIgnoring(true);
        setNotice("Lume 已在电池优化白名单中。");
      } else if (!result.requested) {
        setNotice("已打开电池优化设置，请选择「不限制」或允许 Lume 后台运行，然后返回本页。");
      } else {
        setNotice("请在弹出的系统对话框中允许 Lume 忽略电池优化，返回后会自动刷新状态。");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法打开电池优化设置。");
    } finally {
      setBatteryBusy(false);
    }
  }, [native]);

  const openAutostart = useCallback(async () => {
    setAutostartBusy(true);
    setError("");
    try {
      await openSystemSettings("autostart");
      setAutostartVisited(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法打开自启动设置。");
    } finally {
      setAutostartBusy(false);
    }
  }, []);

  const openNotificationSettings = useCallback(async () => {
    setError("");
    try {
      await openSystemSettings("notifications");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法打开通知设置。");
    }
  }, []);

  const goPrevious = useCallback(() => {
    setError("");
    setNotice("");
    setStep((current) => Math.max(0, current - 1));
  }, []);

  useBackHandler(() => {
    if (step > 0) goPrevious();
  }, step > 0);

  const notificationReady = Boolean(notification?.granted);
  const batteryReady = batteryIgnoring === true;

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col overflow-y-auto overflow-x-hidden bg-surface text-ink"
      role="dialog"
      aria-modal="true"
      aria-label="Lume 新手引导"
    >
      <div className="mx-auto flex min-h-full w-full max-w-lg flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 sm:px-8">
        <header className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[15px] bg-gradient-to-br from-violet-500 via-fuchsia-500 to-amber-400 text-white shadow-sm">
              <ShieldCheck size={22} aria-hidden="true" />
            </div>
            <div>
              <div className="text-[17px] font-semibold tracking-tight">欢迎使用 Lume</div>
              <div className="mt-0.5 text-[12px] text-muted">开始之前，先了解隐私与权限</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onFinish}
            aria-label="跳过引导"
            className="flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] text-muted transition hover:bg-surface-2 hover:text-ink"
          >
            跳过
            <X size={14} aria-hidden="true" />
          </button>
        </header>

        <div className="mt-5 flex items-center gap-2" aria-hidden="true">
          {STEPS.map((label, index) => (
            <div key={label} className="flex-1">
              <div
                className={`h-1 rounded-full transition-colors duration-300 ${
                  index <= step ? "bg-accent" : "bg-line"
                }`}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between text-[11.5px] text-faint">
          <span>
            第 {step + 1} / {STEPS.length} 步
          </span>
          <span>{STEPS[step]}</span>
        </div>

        <main className="flex-1 py-5">
          {step === 0 ? (
            <section className="space-y-3">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight">你的数据，留在你的设备上</h1>
                <p className="mt-2 text-[13.5px] leading-6 text-muted">
                  Lume 是一个本地优先的 AI 工作台。它本身不提供模型，也不会把你的对话发送到任何预设服务器。
                </p>
              </div>
              <div className="space-y-2.5">
                <PrivacyRow
                  icon={<Lock size={17} aria-hidden="true" />}
                  title="API Key 加密保存在本机"
                  text="服务商密钥保存在 Android Keystore 中，不会写入 localStorage、对话记录或导出文件。"
                />
                <PrivacyRow
                  icon={<Database size={17} aria-hidden="true" />}
                  title="对话、技能与授权目录只在本机"
                  text="会话历史、图片和视频、技能定义以及你通过系统选择器授权的目录，都保存在当前设备。"
                />
                <PrivacyRow
                  icon={<Server size={17} aria-hidden="true" />}
                  title="只连接你配置的服务商"
                  text="聊天、生图、生视频和语音功能会直接请求你填写的模型服务商接口；请查看相应服务商的隐私政策。"
                />
                <PrivacyRow
                  icon={<Smartphone size={17} aria-hidden="true" />}
                  title="附件通过系统选择器提供"
                  text="选择图片、文件与拍照都使用系统界面，Lume 不需要「所有文件访问」或相机权限；插件也只在你确认后安装。"
                />
                <p className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-[12px] leading-5 text-faint">
                  应用不包含统计、广告或遥测 SDK。删除应用会同时删除本机保存的对话、服务商配置和插件（系统下载目录中保留的文件除外）。
                </p>
              </div>
            </section>
          ) : null}

          {step === 1 ? (
            <section className="space-y-3">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight">让后台任务更可靠</h1>
                <p className="mt-2 text-[13.5px] leading-6 text-muted">
                  这些权限都是可选的。开启后，生图、生视频与文件下载等长任务能在切到后台时继续运行并显示进度通知。
                </p>
              </div>

              <PermissionCard
                icon={<Bell size={18} aria-hidden="true" />}
                title="通知权限"
                description="生图、生视频、下载等长任务运行时显示前台通知和进度。"
                status={
                  !native
                    ? "仅 App 内可设置"
                    : notification === null
                      ? "正在检查…"
                      : notificationReady
                        ? "已开启"
                        : "未开启"
                }
                statusTone={notificationReady ? "ok" : "warn"}
                action={
                  <button
                    type="button"
                    onClick={() => void requestNotifications()}
                    disabled={notificationBusy || !native}
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[12px] font-medium text-white transition disabled:opacity-50"
                  >
                    {notificationBusy ? <Loader2 size={13} className="animate-spin" /> : null}
                    {notificationReady ? "重新检查" : "开启通知"}
                  </button>
                }
                footer={
                  native && notification && notification.sdk >= 33 && !notificationReady ? (
                    <button
                      type="button"
                      onClick={() => void openNotificationSettings()}
                      className="text-[12px] text-accent underline-offset-2 hover:underline"
                    >
                      到系统设置中开启
                    </button>
                  ) : null
                }
              />

              <PermissionCard
                icon={<BatteryCharging size={18} aria-hidden="true" />}
                title="电池优化白名单"
                description="避免系统在锁屏或切到后台时暂停 Lume 的长任务。"
                status={
                  !native
                    ? "仅 App 内可设置"
                    : batteryIgnoring === null
                      ? "正在检查…"
                      : batteryReady
                        ? "已加入白名单"
                        : "未加入白名单"
                }
                statusTone={batteryReady ? "ok" : "warn"}
                action={
                  <button
                    type="button"
                    onClick={() => void requestBattery()}
                    disabled={batteryBusy || batteryReady || !native}
                    className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[12px] font-medium text-white transition disabled:opacity-50"
                  >
                    {batteryBusy ? <Loader2 size={13} className="animate-spin" /> : null}
                    {batteryReady ? "已加入" : "加入白名单"}
                  </button>
                }
              />

              <PermissionCard
                icon={<Smartphone size={18} aria-hidden="true" />}
                title="自启动设置"
                description="部分系统会阻止应用后台保活；可按需到系统设置中允许自启动。"
                status={autostartVisited ? "已前往设置" : "按需设置"}
                statusTone={autostartVisited ? "ok" : "neutral"}
                action={
                  <button
                    type="button"
                    onClick={() => void openAutostart()}
                    disabled={autostartBusy}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-[12px] font-medium text-ink transition hover:bg-surface-2 disabled:opacity-50"
                  >
                    {autostartBusy ? <Loader2 size={13} className="animate-spin" /> : null}
                    {native ? "打开自启动设置" : "仅 App 内可用"}
                  </button>
                }
              />

              <p className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-[12px] leading-5 text-faint">
                以上操作都可以稍后在「设置 → 权限」中调整。通知、电池优化与自启动因手机品牌不同而略有差异；未开启不会阻止普通聊天。
              </p>
            </section>
          ) : null}

          {step === 2 ? (
            <section className="space-y-3">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight">连接你的模型</h1>
                <p className="mt-2 text-[13.5px] leading-6 text-muted">
                  Lume 不附带任何模型或内置 API Key。请添加一个兼容 OpenAI、Anthropic 或 Responses 接口的服务商，之后就可以开始聊天、生图与生视频。
                </p>
              </div>
              <div
                className={`rounded-3xl border p-4 ${
                  hasProvider ? "border-emerald-500/25 bg-emerald-500/[0.06]" : "border-line bg-surface-2/70"
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-2xl ${
                      hasProvider
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-accent-soft text-accent"
                    }`}
                  >
                    {hasProvider ? (
                      <Check size={20} aria-hidden="true" />
                    ) : (
                      <Server size={20} aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-medium">
                      {hasProvider ? "已配置服务商" : "尚未配置服务商"}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-muted">
                      {hasProvider && providerLabel
                        ? `当前默认：${providerLabel}`
                        : "添加服务商后返回本页，或直接开始使用。"}
                    </div>
                  </div>
                  {hasProvider ? (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      已连接
                    </span>
                  ) : null}
                </div>
                <div className="mt-4 rounded-2xl border border-line bg-surface px-4 py-3 text-[12px] leading-5 text-muted">
                  需要准备三项：服务商接口地址、API Key 和模型名称。填写在「设置 → 模型与服务商」，多数服务商只需要地址和 Key 即可自动获取模型列表。
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onFinish();
                    onOpenProviders();
                  }}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 py-3 text-[13.5px] font-medium text-white transition hover:brightness-110"
                >
                  去配置服务商
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onFinish}
                  className="mt-2 block w-full rounded-2xl px-4 py-2.5 text-center text-[12.5px] text-muted transition hover:bg-surface-2 hover:text-ink"
                >
                  稍后配置，先进入 Lume
                </button>
              </div>
              <p className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-[12px] leading-5 text-faint">
                模型服务由你自行选择，请求计费与数据使用遵循对应服务商的条款。你可以随时在设置中增加、修改或删除服务商。
              </p>
            </section>
          ) : null}

          {notice ? (
            <div className="mt-3 rounded-2xl border border-accent/25 bg-accent-soft/60 px-4 py-3 text-[12.5px] leading-5 text-ink">
              {notice}
            </div>
          ) : null}
          {error ? (
            <div className="mt-3 rounded-2xl border border-rose-500/25 bg-rose-500/[0.07] px-4 py-3 text-[12.5px] leading-5 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          ) : null}
        </main>

        <footer className="flex items-center gap-3 border-t border-line pt-4">
          {step > 0 ? (
            <button
              type="button"
              onClick={goPrevious}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-line px-4 py-3 text-[13px] font-medium text-ink transition hover:bg-surface-2"
            >
              <ArrowLeft size={15} aria-hidden="true" />
              上一步
            </button>
          ) : null}
          <div className="flex-1" />
          {step < 2 ? (
            <button
              type="button"
              onClick={() => setStep((current) => Math.min(2, current + 1))}
              className="inline-flex items-center gap-2 rounded-2xl bg-accent px-5 py-3 text-[13px] font-medium text-white transition hover:brightness-110"
            >
              下一步
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onFinish}
              className="inline-flex items-center gap-2 rounded-2xl bg-accent px-5 py-3 text-[13px] font-medium text-white transition hover:brightness-110"
            >
              进入 Lume
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

function PrivacyRow({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="flex gap-3 rounded-2xl border border-line bg-surface px-4 py-3">
      <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-[13px] font-medium leading-5 text-ink">{title}</div>
        <div className="mt-1 text-[12px] leading-5 text-muted">{text}</div>
      </div>
    </div>
  );
}

function PermissionCard({
  icon,
  title,
  description,
  status,
  statusTone,
  action,
  footer,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  status: string;
  statusTone: "ok" | "warn" | "neutral";
  action: ReactNode;
  footer?: ReactNode;
}) {
  const toneClass =
    statusTone === "ok"
      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
      : statusTone === "warn"
        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
        : "bg-surface-2 text-muted";
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3.5">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-[13.5px] font-medium text-ink">{title}</div>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${toneClass}`}>{status}</span>
          </div>
          <div className="mt-1 text-[12px] leading-5 text-muted">{description}</div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {action}
            {footer}
          </div>
        </div>
      </div>
    </div>
  );
}
