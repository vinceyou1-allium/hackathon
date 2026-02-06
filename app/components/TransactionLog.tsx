"use client";

import { useTransactionLog } from "../context/TransactionLogContext";

export default function TransactionLog() {
  const { entries, clear, totalGasSol, gasBreakdown } = useTransactionLog();

  if (entries.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <p className="text-xs text-zinc-600 text-center py-4">
          No transactions this session.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-semibold text-zinc-300">
            Session Transactions ({entries.length})
          </h3>
          {totalGasSol > 0 && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-900/30 text-amber-400" title={`Sig: ${gasBreakdown.sigSol.toFixed(6)} · Priority: ${gasBreakdown.prioritySol.toFixed(6)} · Rent: ${gasBreakdown.rentSol.toFixed(6)}`}>
              Gas: {totalGasSol.toFixed(6)} SOL
              {gasBreakdown.rentSol > 0 && (
                <span className="text-amber-500/60 ml-1">(rent: {gasBreakdown.rentSol.toFixed(4)})</span>
              )}
            </span>
          )}
        </div>
        <button
          onClick={clear}
          className="text-xs text-zinc-600 hover:text-red-400 transition"
        >
          Clear log
        </button>
      </div>
      <div className="space-y-1.5 max-h-64 overflow-y-auto">
        {entries.map((e) => (
          <div
            key={e.id}
            className={`flex items-center justify-between text-xs px-3 py-2 rounded-lg ${
              e.status === "success"
                ? "bg-emerald-950/20 border border-emerald-800/30"
                : "bg-red-950/20 border border-red-800/30"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                  e.type === "swap"
                    ? "bg-indigo-900/30 text-indigo-400"
                    : "bg-amber-900/30 text-amber-400"
                }`}
              >
                {e.type === "swap" ? "SWAP" : "REBAL"}
              </span>
              <span className="text-zinc-300 truncate">{e.label}</span>
              <span className="text-zinc-600 shrink-0">
                {e.timestamp.toLocaleTimeString()}
              </span>
            </div>
            <div className="shrink-0 ml-3">
              {e.status === "success" && e.signature ? (
                <a
                  href={`https://solscan.io/tx/${e.signature}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-emerald-500 font-mono hover:underline"
                >
                  {e.signature.slice(0, 8)}...
                </a>
              ) : (
                <span className="text-red-400 truncate max-w-[120px] inline-block">
                  {e.error ?? "Failed"}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
