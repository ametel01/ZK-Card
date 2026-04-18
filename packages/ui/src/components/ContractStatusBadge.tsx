"use client";

import { useState, useEffect, useCallback } from "react";

type Status = "checking" | "offline" | "not-deployed" | "attaching" | "ready" | "attach-error";

const POLL_INTERVAL = 5000;
const CONTRACT_ADDRESS_KEY = "zk-card-contract-address";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readStatusResponse(value: unknown): { status: Status; address: string | null } {
  if (
    isRecord(value) &&
    value.status === "ready" &&
    typeof value.address === "string" &&
    value.address.length > 0
  ) {
    return { status: "ready", address: value.address };
  }

  if (isRecord(value) && value.status === "not-deployed") {
    return { status: "not-deployed", address: null };
  }

  return { status: "offline", address: null };
}

function readDeployResponse(value: unknown): {
  contractAddress: string | null;
  error: string | null;
} {
  return {
    contractAddress:
      isRecord(value) && typeof value.contractAddress === "string" ? value.contractAddress : null,
    error: isRecord(value) && typeof value.error === "string" ? value.error : null,
  };
}

export function ContractStatusBadge() {
  const [status, setStatus] = useState<Status>("checking");
  const [address, setAddress] = useState<string | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [showTooltip, setShowTooltip] = useState(false);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/api/status");
      const data = readStatusResponse(await res.json());
      if (data.status === "ready" && data.address) {
        setStatus("ready");
        setAddress(data.address);
        localStorage.setItem(CONTRACT_ADDRESS_KEY, data.address);
        return;
      }

      // Server has no address. Try to restore from localStorage so a server
      // restart doesn't lose the deployed contract pointer.
      const cached = localStorage.getItem(CONTRACT_ADDRESS_KEY);
      if (cached) {
        const restore = await fetch("/api/deploy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ existingAddress: cached }),
        });
        if (restore.ok) {
          setStatus("ready");
          setAddress(cached);
          return;
        }
      }

      setStatus(data.status);
      setAddress(null);
    } catch {
      setStatus("offline");
    }
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => {
      void check();
    }, 0);
    const interval = setInterval(() => {
      void check();
    }, POLL_INTERVAL);

    return () => {
      clearTimeout(timeout);
      clearInterval(interval);
    };
  }, [check]);

  async function handleAttach() {
    const existingAddress = window.prompt("Enter the deployed ZKCard address");
    if (!existingAddress) {
      return;
    }

    setStatus("attaching");
    setAttachError(null);
    try {
      const res = await fetch("/api/deploy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ existingAddress }),
      });
      const data = readDeployResponse(await res.json());
      if (!res.ok) {
        throw new Error(data.error ?? `HTTP ${res.status}`);
      }

      const stored = data.contractAddress ?? existingAddress;
      setStatus("ready");
      setAddress(stored);
      localStorage.setItem(CONTRACT_ADDRESS_KEY, stored);
      void check();
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : String(e));
      setStatus("attach-error");
    }
  }

  const dot: Record<Status, string> = {
    checking: "bg-gray-500 animate-pulse",
    offline: "bg-gray-600",
    "not-deployed": "bg-red-500",
    attaching: "bg-yellow-400 animate-pulse",
    ready: "bg-green-400",
    "attach-error": "bg-red-500",
  };

  const label: Record<Status, string> = {
    checking: "Checking…",
    offline: "Sandbox offline",
    "not-deployed": "Attach contract",
    attaching: "Attaching…",
    ready: "Contract ready",
    "attach-error": "Attach failed — retry",
  };

  const clickable = status === "not-deployed" || status === "attach-error";

  return (
    <div className="fixed bottom-5 right-5 z-50">
      <button
        onClick={clickable ? handleAttach : undefined}
        onMouseEnter={() =>
          (status === "ready" || status === "attach-error") && setShowTooltip(true)
        }
        onMouseLeave={() => setShowTooltip(false)}
        disabled={status === "attaching" || status === "checking" || status === "offline"}
        className={`
          flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium
          bg-gray-900/90 border backdrop-blur-sm transition-all
          ${
            clickable
              ? "border-red-800 text-red-400 hover:bg-gray-800 cursor-pointer"
              : status === "ready"
                ? "border-gray-700 text-gray-400 cursor-default"
                : "border-gray-800 text-gray-500 cursor-default"
          }
        `}
        title={status === "attach-error" && attachError ? attachError : undefined}
      >
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${dot[status]}`} />
        {label[status]}
      </button>

      {showTooltip && status === "ready" && address && (
        <div className="absolute bottom-full right-0 mb-2 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-xs font-mono text-gray-400 whitespace-nowrap shadow-xl">
          {address.slice(0, 10)}…{address.slice(-8)}
        </div>
      )}

      {showTooltip && status === "attach-error" && attachError && (
        <div className="absolute bottom-full right-0 mb-2 bg-gray-800 border border-red-800 rounded-lg px-3 py-2 text-xs text-red-400 max-w-xs shadow-xl">
          {attachError}
        </div>
      )}
    </div>
  );
}
