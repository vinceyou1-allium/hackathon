"use client";

import { useState, useRef, useEffect } from "react";

type LogEntry =
  | { type: "thinking"; content: string }
  | { type: "tool_call"; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; name: string; result: string }
  | { type: "wallet_add"; wallets: string[]; all: string[]; reasoning?: string }
  | { type: "wallet_remove"; wallets: string[]; all: string[]; reasoning?: string }
  | { type: "waiting"; countdown: number }
  | { type: "error"; content: string }
  | { type: "done" };

export default function AgentPanel({
  trackedWallets,
  onWalletUpdate,
}: {
  trackedWallets: string[];
  onWalletUpdate: (wallets: string[]) => void;
}) {
  const [running, setRunning] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [userInput, setUserInput] = useState("");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const eventSourceRef = useRef<EventSource | null>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  // Sync tracked wallets to the server whenever they change
  useEffect(() => {
    fetch("/api/agent/wallets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallets: trackedWallets }),
    }).catch(() => {});
  }, [trackedWallets]);

  function start() {
    setLogs([]);
    setRunning(true);

    const es = new EventSource("/api/agent/run");
    eventSourceRef.current = es;

    es.onmessage = (e) => {
      const data = JSON.parse(e.data) as LogEntry;
      setLogs((prev) => [...prev, data]);

      if (data.type === "waiting") {
        setWaiting(true);
      } else if (data.type === "thinking" || data.type === "tool_call") {
        setWaiting(false);
      }

      if (data.type === "wallet_add" || data.type === "wallet_remove") {
        onWalletUpdate(data.all);
      }

      if (data.type === "done" || data.type === "error") {
        setRunning(false);
        setWaiting(false);
        es.close();
      }
    };

    es.onerror = () => {
      setRunning(false);
      es.close();
    };
  }

  function stop() {
    eventSourceRef.current?.close();
    eventSourceRef.current = null;
    setRunning(false);
    setWaiting(false);
  }

  function sendPrompt() {
    if (!userInput.trim()) return;
    fetch("/api/agent/wallets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userPrompt: userInput.trim() }),
    }).catch(() => {});
    setUserInput("");
    setWaiting(false);
  }

  return (
    <div className="flex flex-col h-full gap-3">
      <div className="flex items-center gap-2 shrink-0">
        {!running ? (
          <button
            onClick={start}
            className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium hover:bg-emerald-500 transition"
          >
            Start Agent
          </button>
        ) : (
          <button
            onClick={stop}
            className="flex-1 rounded-lg bg-red-600 px-3 py-2 text-xs font-medium hover:bg-red-500 transition"
          >
            Stop Agent
          </button>
        )}
        {running && (
          <span className="text-[10px] text-zinc-500 animate-pulse shrink-0">Researching...</span>
        )}
      </div>

      <div className="flex-1 min-h-0 rounded-lg border border-zinc-800 bg-zinc-900 p-3 overflow-y-auto font-mono text-xs space-y-3">
        {logs.length === 0 && !running && (
          <p className="text-zinc-600">Click &quot;Start Agent&quot; to begin autonomous wallet discovery.</p>
        )}

        {logs.map((entry, i) => (
          <LogEntryView key={i} entry={entry} />
        ))}

        <div ref={logEndRef} />
      </div>

      {/* User input — visible during waiting or anytime agent is running */}
      {running && (
        <div className="shrink-0 flex gap-2">
          <input
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendPrompt()}
            placeholder={waiting ? "Guide the agent's next step..." : "Send a message..."}
            className={`flex-1 rounded-lg bg-zinc-800 border px-3 py-2 text-xs text-zinc-300 placeholder:text-zinc-600 focus:outline-none transition ${
              waiting ? "border-amber-600/50 focus:border-amber-500" : "border-zinc-700 focus:border-zinc-500"
            }`}
          />
          <button
            onClick={sendPrompt}
            disabled={!userInput.trim()}
            className="rounded-lg bg-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-600 transition disabled:opacity-40"
          >
            Send
          </button>
        </div>
      )}
    </div>
  );
}

/* ── PnL data for a single wallet ── */

interface WalletPnlData {
  loading: boolean;
  error: string | null;
  totalPnl: number | null;
  winRate: number | null;
  trades: number | null;
}

function useWalletPnl(address: string): WalletPnlData {
  const [state, setState] = useState<WalletPnlData>({
    loading: true,
    error: null,
    totalPnl: null,
    winRate: null,
    trades: null,
  });

  useEffect(() => {
    let cancelled = false;

    async function fetchPnl() {
      try {
        const res = await fetch("/api/pnl", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify([{ address, chain: "solana" }]),
        });
        const data = await res.json();
        if (cancelled) return;

        // Extract summary from the response
        const wallet = Array.isArray(data) ? data[0] : data;
        if (wallet?.error || !wallet) {
          setState({ loading: false, error: "No PnL data", totalPnl: null, winRate: null, trades: null });
          return;
        }

        const pnlData = wallet.data ?? wallet;
        const entries = Array.isArray(pnlData) ? pnlData : [];

        // Aggregate: group by mint, sum realized, take latest unrealized
        const byMint: Record<string, { realized: number; unrealized: number }> = {};
        for (const row of entries) {
          const mint = row.mint ?? row.token_address ?? "unknown";
          if (!byMint[mint]) byMint[mint] = { realized: 0, unrealized: 0 };
          byMint[mint].realized += Number(row.realized_pnl_this_block ?? row.realized_pnl ?? 0);
          byMint[mint].unrealized = Number(row.unrealized_pnl_latest ?? row.unrealized_pnl ?? 0);
        }

        const mints = Object.values(byMint);
        const totalPnl = mints.reduce((s, m) => s + m.realized + m.unrealized, 0);
        const wins = mints.filter((m) => m.realized + m.unrealized > 0).length;
        const winRate = mints.length > 0 ? (wins / mints.length) * 100 : 0;

        setState({
          loading: false,
          error: null,
          totalPnl,
          winRate,
          trades: entries.length,
        });
      } catch (err) {
        if (!cancelled) setState({ loading: false, error: String(err), totalPnl: null, winRate: null, trades: null });
      }
    }

    fetchPnl();
    return () => { cancelled = true; };
  }, [address]);

  return state;
}

/* ── Wallet proposal card ── */

function WalletProposalCard({ address }: { address: string }) {
  const pnl = useWalletPnl(address);
  const short = `${address.slice(0, 6)}...${address.slice(-4)}`;

  return (
    <div className="flex items-center justify-between rounded-md bg-zinc-800/60 px-2.5 py-2">
      <div className="min-w-0">
        <div className="font-mono text-[11px] text-zinc-300 truncate">{short}</div>
        {pnl.loading ? (
          <div className="text-[10px] text-zinc-600 animate-pulse mt-0.5">Loading PnL...</div>
        ) : pnl.error ? (
          <div className="text-[10px] text-zinc-600 mt-0.5">{pnl.error}</div>
        ) : (
          <div className="flex gap-3 mt-0.5 text-[10px]">
            <span className={pnl.totalPnl! >= 0 ? "text-emerald-400" : "text-red-400"}>
              {pnl.totalPnl! >= 0 ? "+" : ""}${pnl.totalPnl!.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
            <span className="text-zinc-500">
              {pnl.winRate!.toFixed(0)}% win
            </span>
            <span className="text-zinc-600">
              {pnl.trades} txns
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Log entry rendering ── */

function LogEntryView({ entry }: { entry: LogEntry }) {
  const [expanded, setExpanded] = useState(false);

  switch (entry.type) {
    case "thinking":
      return (
        <div className="text-zinc-300 whitespace-pre-wrap leading-relaxed">
          {entry.content}
        </div>
      );

    case "tool_call":
      return (
        <div className="border-l-2 border-blue-500 pl-3">
          <div className="text-blue-400 font-semibold">{entry.name}</div>
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-zinc-600 hover:text-zinc-400 text-[10px] mt-0.5"
          >
            {expanded ? "▼ Hide input" : "▶ Show input"}
          </button>
          {expanded && (
            <pre className="text-zinc-500 mt-1 overflow-x-auto max-h-40 overflow-y-auto">
              {JSON.stringify(entry.input, null, 2)}
            </pre>
          )}
        </div>
      );

    case "tool_result":
      return (
        <div className="border-l-2 border-zinc-700 pl-3">
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-zinc-600 hover:text-zinc-400 text-[10px]"
          >
            {expanded ? `▼ ${entry.name} result` : `▶ ${entry.name} result (click to expand)`}
          </button>
          {expanded && (
            <pre className="text-zinc-500 mt-1 overflow-x-auto max-h-60 overflow-y-auto">
              {entry.result}
            </pre>
          )}
        </div>
      );

    case "wallet_add":
      return (
        <div className="border-l-2 border-emerald-500 pl-3 py-2 space-y-2">
          <div className="text-emerald-400 font-semibold text-[11px]">
            + Added {entry.wallets.length} wallet{entry.wallets.length !== 1 && "s"} ({entry.all.length} total)
          </div>
          {entry.reasoning && (
            <div className="text-zinc-400 text-[11px] leading-relaxed">{entry.reasoning}</div>
          )}
          <div className="space-y-1.5">
            {entry.wallets.map((w) => (
              <WalletProposalCard key={w} address={w} />
            ))}
          </div>
        </div>
      );

    case "wallet_remove":
      return (
        <div className="border-l-2 border-red-500 pl-3 py-2 space-y-1">
          <div className="text-red-400 font-semibold text-[11px]">
            − Removed {entry.wallets.length} wallet{entry.wallets.length !== 1 && "s"} ({entry.all.length} remaining)
          </div>
          {entry.reasoning && (
            <div className="text-zinc-400 text-[11px] leading-relaxed">{entry.reasoning}</div>
          )}
          <div className="text-zinc-600 text-[10px] space-y-0.5">
            {entry.wallets.map((w) => (
              <div key={w}>{w.slice(0, 6)}...{w.slice(-4)}</div>
            ))}
          </div>
        </div>
      );

    case "waiting":
      return (
        <div className="text-amber-500/70 text-[10px] animate-pulse">
          Pausing before next round — type a message to guide the agent...
        </div>
      );

    case "error":
      return <div className="text-red-400">Error: {entry.content}</div>;

    case "done":
      return <div className="text-zinc-500 italic">Agent finished.</div>;
  }
}
