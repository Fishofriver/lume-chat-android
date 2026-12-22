import { useEffect, useRef, useState } from "react";
import { findAuthorizedDirectory } from "@/lib/client/directories";
import type { ToolPermissionNeed } from "@/lib/client/tools";
import type { AuthorizedDirectory, Settings } from "@/lib/types";

type Decision = "once" | "turn" | "deny";
interface ToolPermissionRequest {
  conversationId: string;
  messageId: string;
  callId: string;
  toolName: string;
  arguments: string;
  needs: ToolPermissionNeed[];
}

export function checkToolPermissions(
  needs: ToolPermissionNeed[], settings: Settings, directories: AuthorizedDirectory[], allowed: Set<string>,
) {
  const askedNeeds: Array<ToolPermissionNeed & { key: string }> = [];
  for (const need of needs) {
    const policy = (need.category === "read" ? settings.fileReadPolicy : settings.fileWritePolicy) ?? "ask";
    if (policy === "deny") return { deniedByPolicy: true, askedNeeds };
    if (policy !== "ask") continue;
    const directory = findAuthorizedDirectory(directories, need.directory);
    const key = `${need.category}:${directory?.uri ?? need.directory.toLowerCase()}`;
    if (!allowed.has(key)) askedNeeds.push({ ...need, key });
  }
  return { deniedByPolicy: false, askedNeeds };
}

export function useToolPermissions() {
  const [permissionRequest, setRequest] = useState<ToolPermissionRequest | null>(null);
  const [permissionDraft, setPermissionDraft] = useState("");
  const resolver = useRef<((decision: Decision) => void) | null>(null);
  const turnAllowedRef = useRef(new Set<string>());
  useEffect(() => () => resolver.current?.("deny"), []);

  function answerPermission(decision: Decision) {
    resolver.current?.(decision);
  }
  function askPermission(request: ToolPermissionRequest, signal: AbortSignal): Promise<Decision> {
    if (signal.aborted) return Promise.resolve("deny");
    resolver.current?.("deny");
    return new Promise(resolve => {
      const abort = () => finish("deny");
      function finish(decision: Decision) {
        signal.removeEventListener("abort", abort);
        if (resolver.current === finish) {
          resolver.current = null;
          setPermissionDraft("");
          setRequest(null);
        }
        resolve(decision);
      }
      resolver.current = finish;
      setRequest(request);
      signal.addEventListener("abort", abort, { once: true });
    });
  }
  return { permissionRequest, permissionDraft, setPermissionDraft, askPermission, answerPermission, turnAllowedRef };
}
