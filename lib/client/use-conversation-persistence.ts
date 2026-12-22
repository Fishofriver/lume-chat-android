import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushConversationsPersisted, saveConversationsPersisted, type SaveResult } from "@/lib/client/conversation-store";
import type { ActiveByKind } from "@/lib/client/conversations";
import type { Conversation } from "@/lib/types";

export function useConversationPersistence(conversations: Conversation[], activeByKind: ActiveByKind, hydrated: boolean) {
  const snapshot = useRef({ conversations, activeByKind });
  const [storageWarning, setStorageWarning] = useState("");
  const schedule = useRef(() => {});
  const lastResult = useRef<SaveResult | null>(null);
  useLayoutEffect(() => { snapshot.current = { conversations, activeByKind }; }, [conversations, activeByKind]);
  useEffect(() => {
    if (!hydrated) return;
    let timer: number | undefined;
    let checkpoint: number | undefined;
    let mounted = true;
    function save(flush: boolean) {
      window.clearTimeout(timer);
      window.clearTimeout(checkpoint);
      checkpoint = undefined;
      const current = snapshot.current;
      const persist = flush ? flushConversationsPersisted : saveConversationsPersisted;
      void persist(current.conversations, current.activeByKind).then(result => {
        if (!mounted || result === lastResult.current) return;
        if (result === "failed") setStorageWarning("未能保存会话，请立即导出备份并检查存储空间。");
        else if (result === "localstorage") setStorageWarning("数据库写入失败，已使用本地备用存储。请及时导出备份。");
        else setStorageWarning("");
        lastResult.current = result;
      });
    }
    const flush = () => save(true);
    const visibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", visibility);
    // A sustained stream must not postpone all checkpoints until its final token.
    schedule.current = () => {
      checkpoint ??= window.setTimeout(() => save(false), 2000);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => save(false), 250);
    };
    return () => {
      mounted = false;
      window.clearTimeout(timer);
      window.clearTimeout(checkpoint);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [hydrated]);
  useEffect(() => { if (hydrated) schedule.current(); }, [hydrated, conversations, activeByKind]);
  return { storageWarning, setStorageWarning };
}
