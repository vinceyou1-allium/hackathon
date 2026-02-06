"use client";

import { useState } from "react";
import { MINTS } from "../lib/swap";
import { useTransactionLog } from "../context/TransactionLogContext";

interface SwapResult {
  status?: string;
  signature?: string;
  error?: string;
  inAmount?: string;
  outAmount?: string;
  swapType?: string;
  slippageBps?: number;
  signatureFeeLamports?: number;
  prioritizationFeeLamports?: number;
  rentFeeLamports?: number;
}

const SLIPPAGE_PRESETS = [10, 25, 50, 100, 300];

// Quick-select tokens
const TOKEN_PRESETS: { label: string; mint: string; decimals: number }[] = [
  { label: "SOL", mint: MINTS.SOL, decimals: 9 },
  { label: "USDC", mint: MINTS.USDC, decimals: 6 },
  { label: "USDT", mint: MINTS.USDT, decimals: 6 },
];

export default function SwapPanel() {
  const { addEntry } = useTransactionLog();

  // Token state
  const [inputMint, setInputMint] = useState(MINTS.SOL);
  const [outputMint, setOutputMint] = useState(MINTS.USDC);
  const [inputDecimals, setInputDecimals] = useState(9);
  const [outputDecimals, setOutputDecimals] = useState(6);
  const [inputLabel, setInputLabel] = useState("SOL");
  const [outputLabel, setOutputLabel] = useState("USDC");

  // Swap state
  const [amount, setAmount] = useState("");
  const [maxSlippageBps, setMaxSlippageBps] = useState(50);
  const [maxPriorityFeeLamports, setMaxPriorityFeeLamports] = useState(100_000);
  const [showSettings, setShowSettings] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SwapResult | null>(null);

  // Custom mint input state
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [customInputMint, setCustomInputMint] = useState("");
  const [customOutputMint, setCustomOutputMint] = useState("");
  const [customInputDecimals, setCustomInputDecimals] = useState("9");
  const [customOutputDecimals, setCustomOutputDecimals] = useState("9");

  function selectInputToken(preset: (typeof TOKEN_PRESETS)[number]) {
    setInputMint(preset.mint);
    setInputDecimals(preset.decimals);
    setInputLabel(preset.label);
    setResult(null);
    setError(null);
  }

  function selectOutputToken(preset: (typeof TOKEN_PRESETS)[number]) {
    setOutputMint(preset.mint);
    setOutputDecimals(preset.decimals);
    setOutputLabel(preset.label);
    setResult(null);
    setError(null);
  }

  function applyCustomMints() {
    if (customInputMint.trim()) {
      setInputMint(customInputMint.trim());
      setInputDecimals(parseInt(customInputDecimals) || 9);
      setInputLabel(customInputMint.trim().slice(0, 4) + "…");
    }
    if (customOutputMint.trim()) {
      setOutputMint(customOutputMint.trim());
      setOutputDecimals(parseInt(customOutputDecimals) || 9);
      setOutputLabel(customOutputMint.trim().slice(0, 4) + "…");
    }
    setShowCustomInput(false);
    setResult(null);
    setError(null);
  }

  function flipDirection() {
    setInputMint(outputMint);
    setOutputMint(inputMint);
    setInputDecimals(outputDecimals);
    setOutputDecimals(inputDecimals);
    setInputLabel(outputLabel);
    setOutputLabel(inputLabel);
    setAmount("");
    setResult(null);
    setError(null);
  }

  async function handleSwap() {
    const parsed = parseFloat(amount);
    if (isNaN(parsed) || parsed <= 0) {
      setError("Enter a valid amount");
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    const rawAmount = Math.round(parsed * Math.pow(10, inputDecimals));

    try {
      const res = await fetch("/api/swap/auto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inputMint,
          outputMint,
          amount: rawAmount,
          maxSlippageBps,
          maxPriorityFeeLamports,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        setError(data.error ?? `Swap failed (${res.status})`);
        addEntry({
          type: "swap",
          label: `${inputLabel} → ${outputLabel}`,
          status: "failed",
          error: data.error,
        });
        return;
      }
      setResult(data);

      if (data.status === "Success") {
        const totalGas =
          (data.signatureFeeLamports ?? 0) +
          (data.prioritizationFeeLamports ?? 0) +
          (data.rentFeeLamports ?? 0);
        addEntry({
          type: "swap",
          label: `${inputLabel} → ${outputLabel}`,
          status: "success",
          signature: data.signature,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Swap failed");
      addEntry({
        type: "swap",
        label: `${inputLabel} → ${outputLabel}`,
        status: "failed",
        error: e instanceof Error ? e.message : "Unknown",
      });
    } finally {
      setLoading(false);
    }
  }

  const formatLamports = (lamports?: number) => {
    if (lamports == null) return "—";
    return (lamports / 1e9).toFixed(6);
  };

  const formatOutput = (raw?: string) => {
    if (!raw) return "—";
    const val = parseInt(raw, 10) / Math.pow(10, outputDecimals);
    return val.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: Math.min(outputDecimals, 6),
    });
  };

  const isSuccess = result?.status === "Success" && result?.signature;

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-zinc-300">Manual Swap</h3>
        <button
          onClick={() => setShowSettings(!showSettings)}
          className={`text-xs px-2 py-1 rounded-md border transition ${
            showSettings
              ? "border-emerald-700 text-emerald-400 bg-emerald-950/30"
              : "border-zinc-700 text-zinc-500 hover:text-zinc-300"
          }`}
        >
          ⚙
        </button>
      </div>

      {/* Guardrails */}
      {showSettings && (
        <div className="rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-3 space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[10px] text-zinc-400">Max slippage</label>
              <span className="text-[10px] font-mono text-zinc-300">
                {maxSlippageBps} bps
              </span>
            </div>
            <div className="flex gap-1.5 mb-1.5">
              {SLIPPAGE_PRESETS.map((bps) => (
                <button
                  key={bps}
                  onClick={() => setMaxSlippageBps(bps)}
                  className={`flex-1 py-1 text-[10px] font-medium rounded border transition ${
                    maxSlippageBps === bps
                      ? "border-emerald-600 text-emerald-400 bg-emerald-950/30"
                      : "border-zinc-700 text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  {bps}
                </button>
              ))}
            </div>
            <input
              type="range"
              min={1}
              max={500}
              step={1}
              value={maxSlippageBps}
              onChange={(e) => setMaxSlippageBps(Number(e.target.value))}
              className="w-full h-1 bg-zinc-700 rounded-full appearance-none cursor-pointer accent-emerald-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[10px] text-zinc-400">Max priority fee</label>
              <span className="text-[10px] font-mono text-zinc-300">
                {formatLamports(maxPriorityFeeLamports)} SOL
              </span>
            </div>
            <input
              type="range"
              min={1000}
              max={1_000_000}
              step={1000}
              value={maxPriorityFeeLamports}
              onChange={(e) => setMaxPriorityFeeLamports(Number(e.target.value))}
              className="w-full h-1 bg-zinc-700 rounded-full appearance-none cursor-pointer accent-emerald-500"
            />
          </div>
        </div>
      )}

      {/* From token */}
      <div>
        <label className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5 block">
          From
        </label>
        <div className="flex gap-1.5 mb-2">
          {TOKEN_PRESETS.map((t) => (
            <button
              key={t.mint + "-in"}
              onClick={() => selectInputToken(t)}
              className={`flex-1 py-1.5 text-[11px] font-medium rounded-md border transition ${
                inputMint === t.mint
                  ? "border-emerald-600 text-emerald-400 bg-emerald-950/30"
                  : "border-zinc-700 text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center rounded-lg bg-zinc-800 border border-zinc-700 overflow-hidden">
          <input
            type="number"
            step="any"
            min="0"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setResult(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && handleSwap()}
            placeholder="0.00"
            className="flex-1 bg-transparent px-3 py-2.5 text-sm font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none min-w-0"
          />
          <span className="px-3 text-xs font-semibold text-zinc-400 border-l border-zinc-700 bg-zinc-800/50 py-2.5 shrink-0">
            {inputLabel}
          </span>
        </div>
      </div>

      {/* Flip button */}
      <div className="flex justify-center">
        <button
          onClick={flipDirection}
          className="rounded-full border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-500 hover:text-zinc-300 hover:border-zinc-500 transition"
          title="Flip direction"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4" />
          </svg>
        </button>
      </div>

      {/* To token */}
      <div>
        <label className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5 block">
          To
        </label>
        <div className="flex gap-1.5 mb-2">
          {TOKEN_PRESETS.map((t) => (
            <button
              key={t.mint + "-out"}
              onClick={() => selectOutputToken(t)}
              className={`flex-1 py-1.5 text-[11px] font-medium rounded-md border transition ${
                outputMint === t.mint
                  ? "border-emerald-600 text-emerald-400 bg-emerald-950/30"
                  : "border-zinc-700 text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="rounded-lg bg-zinc-800/50 border border-zinc-700/50 px-3 py-2.5">
          <span className="text-sm font-mono text-zinc-400">
            {isSuccess ? formatOutput(result.outAmount) : "—"}{" "}
            <span className="text-zinc-500">{outputLabel}</span>
          </span>
        </div>
      </div>

      {/* Custom mint toggle */}
      <div>
        <button
          onClick={() => setShowCustomInput(!showCustomInput)}
          className="text-[10px] text-zinc-600 hover:text-zinc-400 transition underline"
        >
          {showCustomInput ? "Hide" : "Custom mint address"}
        </button>
        {showCustomInput && (
          <div className="mt-2 space-y-2 rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-3">
            <div>
              <label className="text-[10px] text-zinc-500 mb-1 block">Input mint</label>
              <input
                value={customInputMint}
                onChange={(e) => setCustomInputMint(e.target.value)}
                placeholder={MINTS.SOL}
                className="w-full rounded bg-zinc-800 border border-zinc-700 px-2 py-1.5 text-[11px] font-mono text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-600"
              />
              <div className="flex items-center gap-2 mt-1">
                <label className="text-[10px] text-zinc-600">Decimals:</label>
                <input
                  type="number"
                  value={customInputDecimals}
                  onChange={(e) => setCustomInputDecimals(e.target.value)}
                  className="w-16 rounded bg-zinc-800 border border-zinc-700 px-2 py-1 text-[11px] font-mono text-zinc-300 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] text-zinc-500 mb-1 block">Output mint</label>
              <input
                value={customOutputMint}
                onChange={(e) => setCustomOutputMint(e.target.value)}
                placeholder={MINTS.USDC}
                className="w-full rounded bg-zinc-800 border border-zinc-700 px-2 py-1.5 text-[11px] font-mono text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-600"
              />
              <div className="flex items-center gap-2 mt-1">
                <label className="text-[10px] text-zinc-600">Decimals:</label>
                <input
                  type="number"
                  value={customOutputDecimals}
                  onChange={(e) => setCustomOutputDecimals(e.target.value)}
                  className="w-16 rounded bg-zinc-800 border border-zinc-700 px-2 py-1 text-[11px] font-mono text-zinc-300 focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>
            <button
              onClick={applyCustomMints}
              className="w-full rounded-md bg-zinc-700 px-3 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-600 transition"
            >
              Apply
            </button>
          </div>
        )}
      </div>

      {/* Swap button */}
      <button
        onClick={handleSwap}
        disabled={loading || !amount || inputMint === outputMint}
        className={`w-full rounded-lg px-4 py-2.5 text-sm font-medium transition disabled:opacity-40 disabled:cursor-not-allowed ${
          loading
            ? "bg-amber-600 text-amber-100 cursor-wait"
            : "bg-emerald-600 hover:bg-emerald-500 text-white"
        }`}
      >
        {loading ? "Swapping…" : `Swap ${inputLabel} → ${outputLabel}`}
      </button>

      {/* Warnings */}
      {inputMint === outputMint && (
        <p className="text-[10px] text-amber-500">Input and output tokens are the same.</p>
      )}

      {/* Error */}
      {error && <p className="text-xs text-red-500 break-all">{error}</p>}

      {/* Success */}
      {isSuccess && (
        <div className="rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-emerald-400">Success!</p>
            <span className="text-sm font-bold text-zinc-100">
              {formatOutput(result.outAmount)} {outputLabel}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div>
              <p className="text-zinc-600">Type</p>
              <p className="text-zinc-400 font-medium">{result.swapType ?? "—"}</p>
            </div>
            <div>
              <p className="text-zinc-600">Slippage</p>
              <p className="text-zinc-400 font-medium">
                {result.slippageBps != null ? `${result.slippageBps} bps` : "auto"}
              </p>
            </div>
            <div>
              <p className="text-zinc-600">Gas</p>
              <p className="text-zinc-400 font-mono">
                {formatLamports(
                  (result.signatureFeeLamports ?? 0) +
                  (result.prioritizationFeeLamports ?? 0) +
                  (result.rentFeeLamports ?? 0)
                )} SOL
              </p>
            </div>
          </div>
          <a
            href={`https://solscan.io/tx/${result.signature}`}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-[10px] font-mono text-emerald-500 hover:underline break-all"
          >
            {result.signature}
          </a>
        </div>
      )}

      {/* Failed */}
      {result && !isSuccess && !error && (
        <div className="rounded-lg border border-red-800/50 bg-red-950/20 p-3">
          <p className="text-xs font-semibold text-red-400">
            Failed: {result.status ?? "Unknown"}
          </p>
          {result.error && (
            <p className="text-[10px] text-red-500 mt-1 break-all">{result.error}</p>
          )}
        </div>
      )}
    </div>
  );
}
