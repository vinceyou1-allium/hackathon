"use client";

import { useState, useRef } from "react";
import { useMyWallet } from "../hooks/useMyWallet";
import { useTransactionLog } from "../context/TransactionLogContext";

const SOL_MINT = "So11111111111111111111111111111111111111112";

export default function MyWalletHoldings() {
  const { addEntry } = useTransactionLog();
  const { tokens, totalUsd, reservedUsd, reservedSol, loading, error, refresh } = useMyWallet();

  // SOL price derived from the reserve data (reservedUsd / reservedSol)
  const solPrice = reservedSol > 0 ? reservedUsd / reservedSol : 0;

  const address = process.env.NEXT_PUBLIC_MY_WALLET!;
  const shortAddr = `${address.slice(0, 6)}...${address.slice(-4)}`;

  // Liquidation state
  const [confirming, setConfirming] = useState(false);
  const [liquidating, setLiquidating] = useState(false);
  const [liquidateProgress, setLiquidateProgress] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  const nonSolTokens = tokens.filter((t) => t.mint !== SOL_MINT && t.usdValue > 0.01);

  async function handleLiquidate() {
    if (!confirming) {
      setConfirming(true);
      return;
    }

    setConfirming(false);
    setLiquidating(true);
    setLiquidateProgress(`Selling 0/${nonSolTokens.length} tokens...`);

    const ac = new AbortController();
    abortRef.current = ac;
    let completed = 0;

    for (const token of nonSolTokens) {
      if (ac.signal.aborted) break;

      const label = `${token.symbol} → SOL`;
      setLiquidateProgress(
        `Selling ${token.symbol} (${completed + 1}/${nonSolTokens.length})...`,
      );

      const rawAmount = Math.round(token.amount * Math.pow(10, token.decimals));
      if (rawAmount <= 0) {
        completed++;
        continue;
      }

      // Retry up to 3 times per token
      let success = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (ac.signal.aborted) break;
        try {
          const res = await fetch("/api/swap/auto", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inputMint: token.mint,
              outputMint: SOL_MINT,
              amount: rawAmount,
              maxSlippageBps: 300, // wider slippage for liquidation
              maxPriorityFeeLamports: 200_000,
            }),
            signal: ac.signal,
          });

          const data = await res.json();

          if (data.status === "Success" && data.signature) {
            const totalGas =
              (data.signatureFeeLamports ?? 0) +
              (data.prioritizationFeeLamports ?? 0) +
              (data.rentFeeLamports ?? 0);

            addEntry({
              type: "swap", label, status: "success", signature: data.signature,
              gasLamports: totalGas,
              signatureFeeLamports: data.signatureFeeLamports ?? 0,
              priorityFeeLamports: data.prioritizationFeeLamports ?? 0,
              rentFeeLamports: data.rentFeeLamports ?? 0,
            });
            success = true;
            break;
          }

          // Retryable failure
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 2000 * Math.pow(2, attempt)));
            continue;
          }

          addEntry({ type: "swap", label, status: "failed", error: data.error ?? "Unknown error" });
        } catch (e) {
          if (ac.signal.aborted) break;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 2000 * Math.pow(2, attempt)));
            continue;
          }
          addEntry({
            type: "swap",
            label,
            status: "failed",
            error: e instanceof Error ? e.message : "Unknown error",
          });
        }
      }

      completed++;
      if (success) {
        // Brief delay between swaps
        await new Promise((r) => setTimeout(r, 1000));
      }
    }

    setLiquidateProgress(
      ac.signal.aborted
        ? "Cancelled"
        : `Done — sold ${completed}/${nonSolTokens.length} tokens`,
    );
    setLiquidating(false);
    abortRef.current = null;

    // Clear progress message after a few seconds
    setTimeout(() => setLiquidateProgress(""), 5000);
  }

  function cancelLiquidate() {
    abortRef.current?.abort();
    setConfirming(false);
  }

  const formatUsd = (val: number) =>
    val >= 1_000_000
      ? `$${(val / 1_000_000).toFixed(2)}M`
      : val >= 1_000
        ? `$${(val / 1_000).toFixed(1)}K`
        : `$${val.toFixed(2)}`;

  const formatAmount = (val: number) =>
    val >= 1_000_000
      ? `${(val / 1_000_000).toFixed(2)}M`
      : val >= 1_000
        ? `${(val / 1_000).toFixed(1)}K`
        : val >= 1
          ? val.toFixed(2)
          : val.toPrecision(3);

  return (
    <div className="rounded-xl border border-indigo-900/50 bg-zinc-900 p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">My Wallet</h3>
            <p className="font-mono text-xs text-zinc-600">{shortAddr}</p>
          </div>
          <button
            onClick={refresh}
            title="Refresh balances"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 transition"
          >
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h5M20 20v-5h-5M4 9a8 8 0 0113.3-6A8 8 0 0120 15M20 15a8 8 0 01-13.3 6A8 8 0 014 9" />
            </svg>
          </button>
        </div>
        {!loading && !error && (
          <div className="text-right">
            <p className="text-lg font-bold text-zinc-100">
              {formatUsd(totalUsd + reservedUsd)}
            </p>
            <p className="text-[10px] text-zinc-600">
              {formatUsd(totalUsd)} tradable · {formatUsd(reservedUsd)} reserved
            </p>
          </div>
        )}
      </div>

      {loading && (
        <div className="flex h-24 items-center justify-center text-zinc-600 text-sm">
          Loading...
        </div>
      )}

      {error && (
        <div className="flex h-24 items-center justify-center text-red-500 text-sm">
          {error}
        </div>
      )}

      {!loading && !error && tokens.length === 0 && (
        <div className="flex h-24 items-center justify-center text-zinc-600 text-sm">
          No tradable holdings
        </div>
      )}

      {!loading && !error && tokens.length > 0 && (
        <>
          <div className="flex gap-5">
            <div className="flex-1 space-y-1.5 max-h-64 overflow-y-auto">
              <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2">
                Tradable
              </p>
              {tokens.map((t) => {
                const pct = totalUsd > 0 ? (t.usdValue / totalUsd) * 100 : 0;
                return (
                  <div key={t.mint} className="flex items-center gap-3">
                    <span className="text-xs font-medium text-zinc-300 w-20 truncate">
                      {t.symbol}
                    </span>
                    <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-500"
                        style={{ width: `${Math.min(pct, 100)}%`, opacity: 0.7 }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-zinc-600 w-24 text-right">
                      {formatAmount(t.amount)} {t.symbol}
                    </span>
                    <span className="text-xs text-zinc-400 w-16 text-right">
                      {formatUsd(t.usdValue)}
                    </span>
                    <span className="text-xs text-zinc-600 w-12 text-right">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="w-36 shrink-0 rounded-lg border border-amber-900/30 bg-amber-950/20 p-3">
              <p className="text-[10px] font-semibold text-amber-500/80 uppercase tracking-wider mb-2">
                Gas Reserve
              </p>
              <p className="text-lg font-bold text-amber-400">
                {reservedSol.toFixed(4)} SOL
              </p>
              <p className="text-xs text-zinc-500 mt-0.5">
                ≈ {formatUsd(reservedUsd)}
              </p>
            </div>
          </div>

          {/* Liquidate to SOL */}
          {nonSolTokens.length > 0 && (
            <div className="mt-4 pt-4 border-t border-zinc-800">
              {confirming ? (
                <div className="flex items-center gap-3">
                  <p className="text-xs text-red-400 flex-1">
                    Sell all {nonSolTokens.length} non-SOL token
                    {nonSolTokens.length !== 1 ? "s" : ""} (
                    {formatUsd(nonSolTokens.reduce((s, t) => s + t.usdValue, 0))}
                    ) to SOL?
                  </p>
                  <button
                    onClick={handleLiquidate}
                    className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium hover:bg-red-500 transition text-white"
                  >
                    Confirm
                  </button>
                  <button
                    onClick={cancelLiquidate}
                    className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-400 hover:bg-zinc-800 transition"
                  >
                    Cancel
                  </button>
                </div>
              ) : liquidating ? (
                <div className="flex items-center gap-3">
                  <p className="text-xs text-amber-400 flex-1">
                    {liquidateProgress}
                  </p>
                  <button
                    onClick={cancelLiquidate}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium hover:bg-red-500 transition text-white"
                  >
                    Stop
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  {liquidateProgress && (
                    <p className="text-xs text-zinc-500 flex-1">{liquidateProgress}</p>
                  )}
                  <button
                    onClick={handleLiquidate}
                    disabled={liquidating}
                    className="rounded-lg border border-red-900/50 bg-red-950/20 px-4 py-2 text-xs font-medium text-red-400 hover:bg-red-950/40 transition ml-auto"
                  >
                    Liquidate to SOL
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

