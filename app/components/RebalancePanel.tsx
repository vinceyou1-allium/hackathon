"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";

import { useTransactionLog } from "../context/TransactionLogContext";

// ── Types ───────────────────────────────────────────────────

interface TokenInfo {
  mint: string;
  symbol: string;
  decimals: number;
  price: number;
  amount: number;
  usdValue: number;
}

interface Trade {
  action: "buy" | "sell";
  mint: string;
  symbol: string;
  currentPct: number;
  targetPct: number;
  diffPct: number;
  diffUsd: number;
  price: number;
  decimals: number;
}

interface RebalancePlan {
  fullPortfolioUsd: number;
  myTotalUsd: number;
  reservedUsd: number;
  tradablePct: number;
  validWalletCount: number;
  targetAllocation: { mint: string; symbol: string; targetPct: number }[];
  trades: Trade[];
  myHoldings: TokenInfo[];
}

interface TradeResult {
  label: string;
  status: "success" | "failed" | "skipped";
  signature?: string;
  error?: string;
}

interface SwapPair {
  fromSymbol: string;
  fromMint: string;
  toSymbol: string;
  toMint: string;
  usdAmount: number;
  fromAmount: number;
  fromDecimals: number;
  fromPrice: number;
  toDecimals: number;
  toPrice: number;
}

// ── Swap pair algorithm ─────────────────────────────────────

function computeSwapPairs(trades: Trade[]): SwapPair[] {
  const sells = trades
    .filter((t) => t.action === "sell" && t.price > 0 && Math.abs(t.diffUsd) >= 0.50)
    .map((t) => ({ ...t, remaining: Math.abs(t.diffUsd) }))
    .sort((a, b) => b.remaining - a.remaining);

  const buys = trades
    .filter((t) => t.action === "buy" && Math.abs(t.diffUsd) >= 0.50)
    .map((t) => ({ ...t, remaining: Math.abs(t.diffUsd) }))
    .sort((a, b) => b.remaining - a.remaining);

  const pairs: SwapPair[] = [];
  let si = 0;
  let bi = 0;

  while (si < sells.length && bi < buys.length) {
    const sell = sells[si];
    const buy = buys[bi];

    if (sell.mint === buy.mint) {
      if (sell.remaining <= buy.remaining) si++;
      else bi++;
      continue;
    }

    if (sell.remaining < 0.50) { si++; continue; }
    if (buy.remaining < 0.50) { bi++; continue; }

    const swapUsd = Math.min(sell.remaining, buy.remaining);
    const fromAmount = swapUsd / sell.price;

    pairs.push({
      fromSymbol: sell.symbol,
      fromMint: sell.mint,
      toSymbol: buy.symbol,
      toMint: buy.mint,
      usdAmount: swapUsd,
      fromAmount,
      fromDecimals: sell.decimals,
      fromPrice: sell.price,
      toDecimals: buy.decimals,
      toPrice: buy.price,
    });

    sell.remaining -= swapUsd;
    buy.remaining -= swapUsd;

    if (sell.remaining < 0.50) si++;
    if (buy.remaining < 0.50) bi++;
  }

  return pairs;
}

// ── Allocation fingerprint ──────────────────────────────────

const SOL_MINT_RAW = "So11111111111111111111111111111111111111111";
const SOL_MINT = "So11111111111111111111111111111111111111112";

interface BalanceItem {
  address?: string;
  token?: {
    address?: string;
    price?: number;
    decimals?: number;
  };
  raw_balance?: number;
}

function computeFingerprint(
  items: BalanceItem[],
  wallets: string[],
): string {
  const parts: string[] = [];

  for (const wallet of wallets) {
    const byMint = new Map<string, number>();
    let walletTotal = 0;

    for (const item of items) {
      if (item.address?.toLowerCase() !== wallet.toLowerCase()) continue;
      const price = item.token?.price ?? 0;
      const decimals = item.token?.decimals ?? 0;
      const raw = Number(item.raw_balance ?? 0);
      const usd = (raw / Math.pow(10, decimals)) * price;
      if (usd < 0.01) continue;

      let mint = item.token?.address ?? "";
      if (mint === SOL_MINT_RAW) mint = SOL_MINT;

      byMint.set(mint, (byMint.get(mint) ?? 0) + usd);
      walletTotal += usd;
    }

    if (walletTotal <= 0) continue;

    const entries = Array.from(byMint.entries())
      .map(([mint, usd]) => [mint, Math.round((usd / walletTotal) * 1000) / 10] as const)
      .filter(([, pct]) => pct >= 0.5)
      .sort(([a], [b]) => a.localeCompare(b));

    parts.push(entries.map(([m, p]) => `${m}:${p}`).join(","));
  }

  return parts.join("|");
}

// ── Balance map helpers ─────────────────────────────────────
// Instead of an optimistic ledger, we maintain a simple Map<mint, TokenInfo>
// seeded from the first Allium fetch, then mutated with exact Jupiter fills.

function applySwapResult(
  balances: Map<string, TokenInfo>,
  result: {
    inputMint: string;
    outputMint: string;
    inputAmountResult?: string | number;
    outputAmountResult?: string | number;
    signatureFeeLamports?: number;
    prioritizationFeeLamports?: number;
    rentFeeLamports?: number;
  },
  pair: SwapPair,
) {
  const inRaw = Number(result.inputAmountResult ?? 0);
  const outRaw = Number(result.outputAmountResult ?? 0);
  const inHuman = inRaw / Math.pow(10, pair.fromDecimals);
  const outHuman = outRaw / Math.pow(10, pair.toDecimals);

  // Debit sold token
  const from = balances.get(pair.fromMint);
  if (from) {
    from.amount = Math.max(0, from.amount - inHuman);
    from.usdValue = from.amount * from.price;
    if (from.usdValue < 0.01) balances.delete(pair.fromMint);
  }

  // Credit bought token
  const to = balances.get(pair.toMint);
  if (to) {
    to.amount += outHuman;
    to.usdValue = to.amount * to.price;
  } else {
    balances.set(pair.toMint, {
      mint: pair.toMint,
      symbol: pair.toSymbol,
      decimals: pair.toDecimals,
      price: pair.toPrice,
      amount: outHuman,
      usdValue: outHuman * pair.toPrice,
    });
  }

  // Debit gas from SOL
  const totalGasLamports =
    (result.signatureFeeLamports ?? 0) +
    (result.prioritizationFeeLamports ?? 0) +
    (result.rentFeeLamports ?? 0);
  if (totalGasLamports > 0) {
    const sol = balances.get(SOL_MINT);
    if (sol) {
      const gasSol = totalGasLamports / 1e9;
      sol.amount = Math.max(0, sol.amount - gasSol);
      sol.usdValue = sol.amount * sol.price;
    }
  }
}


// ── Constants ───────────────────────────────────────────────

const WATCH_POLL_MS = 1_000;
const POST_EXEC_COOLDOWN_MS = 30_000;

// ── Component ───────────────────────────────────────────────

interface Props {
  wallets: string[];
}

export default function RebalancePanel({ wallets }: Props) {
  const { addEntry } = useTransactionLog();

  const [plan, setPlan] = useState<RebalancePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<TradeResult[]>([]);

  // Guardrail settings
  const [maxSlippageBps, setMaxSlippageBps] = useState(100);
  const [maxPriorityFeeLamports, setMaxPriorityFeeLamports] = useState(100_000);

  // Watch mode state
  const [watchOn, setWatchOn] = useState(false);
  const [watchStatus, setWatchStatus] = useState<
    "idle" | "watching" | "detected" | "executing" | "cooldown"
  >("idle");
  const [lastDetected, setLastDetected] = useState<Date | null>(null);
  const [checksCount, setChecksCount] = useState(0);
  const [planExpanded, setPlanExpanded] = useState(false);

  // ── Refs ──────────────────────────────────────────────────
  const walletsRef = useRef(wallets);
  useEffect(() => { walletsRef.current = wallets; }, [wallets]);

  const watchOnRef = useRef(false);
  useEffect(() => { watchOnRef.current = watchOn; }, [watchOn]);

  const slippageRef = useRef(maxSlippageBps);
  useEffect(() => { slippageRef.current = maxSlippageBps; }, [maxSlippageBps]);

  const priorityFeeRef = useRef(maxPriorityFeeLamports);
  useEffect(() => { priorityFeeRef.current = maxPriorityFeeLamports; }, [maxPriorityFeeLamports]);

  const executionLock = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const lastFingerprintRef = useRef<string | null>(null);

  // ── Local balance map ─────────────────────────────────────
  // Seeded from Allium on first fetch, mutated with exact Jupiter fills.
  const balancesRef = useRef<Map<string, TokenInfo> | null>(null);

  // ── In-flight mint tracking ────────────────────────────────
  // Mints currently being swapped. Prevents duplicate swaps if a
  // new rebalance cycle fires before the previous one fully settles.
  const inFlightMintsRef = useRef<Set<string>>(new Set());

  // ── Memoised swap pairs ───────────────────────────────────
  const swapPairs = useMemo(
    () => (plan ? computeSwapPairs(plan.trades) : []),
    [plan],
  );

  // ── Fetch tracked wallet balances (lightweight) ───────────
  const fetchBalances = useCallback(
    async (signal?: AbortSignal): Promise<BalanceItem[]> => {
      const addrs = walletsRef.current.map((a) => ({
        chain: "solana",
        address: a,
      }));
      const res = await fetch("/api/balances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(addrs),
        signal,
      });
      const json = await res.json();
      return (json.items ?? json.data ?? []) as BalanceItem[];
    },
    [],
  );

  // ── Fetch a rebalance plan from the server ────────────────
  const fetchPlan = useCallback(
    async (signal?: AbortSignal): Promise<RebalancePlan | null> => {
      const payload: Record<string, unknown> = {
        trackedWallets: walletsRef.current,
      };
      // Pass local balances so server doesn't use stale Allium data
      if (balancesRef.current) {
        payload.myWalletBalances = Array.from(balancesRef.current.values());
      }

      const res = await fetch("/api/rebalance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal,
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error ?? "Failed to compute plan");

      const plan = data as RebalancePlan;

      // Seed the balance map from the plan's holdings
      if (plan.myHoldings) {
        const map = new Map<string, TokenInfo>();
        for (const t of plan.myHoldings) map.set(t.mint, { ...t });
        balancesRef.current = map;
      }

      return plan;
    },
    [],
  );

  // ── Manual "Compute Plan" ─────────────────────────────────
  async function computePlan() {
    setLoading(true);
    setError(null);
    setPlan(null);
    setResults([]);
    balancesRef.current = null; // fresh fetch from Allium
    try {
      const data = await fetchPlan();
      setPlan(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setLoading(false);
    }
  }

  // ── Execute swap pairs (round-robin retry queue) ──────────

  const MAX_ATTEMPTS = 3;
  const RETRY_DELAY_MS = 2_000;

  function isRetryable(httpStatus: number, errorMsg: string): boolean {
    // Guardrail rejections (slippage/priority fee caps) — will never change on retry
    if (errorMsg.includes("lippage too high")) return false;
    if (errorMsg.includes("riority fee too high")) return false;
    // Our own 422s are guardrails, not transient
    if (httpStatus === 422) return false;

    if (httpStatus === 429) return true;
    if (httpStatus >= 500) return true;
    if (errorMsg.includes("nsufficient fund") || errorMsg.includes("nsufficient")) return true;
    if (errorMsg.includes("Fail") || errorMsg.includes("timeout")) return true;
    if (errorMsg.includes("fetch") || errorMsg.includes("network")) return true;
    return false;
  }

  const executeSwaps = useCallback(
    async (
      pairs: SwapPair[],
      signal?: AbortSignal,
    ): Promise<TradeResult[]> => {
      const tradeResults: TradeResult[] = [];

      /** Fraction to shave off on each insufficient-funds retry */
      const SHAVE_FACTOR = 0.98;
      /** 1% haircut on all sell amounts to absorb price staleness / rounding */
      const INITIAL_HAIRCUT = 0.99;
      /** Estimated gas per swap in SOL — reserved from SOL sells */
      const EST_GAS_PER_SWAP_SOL = 0.005;
      const SOL_MINT = "So11111111111111111111111111111111111111112";

      interface QueueItem { pair: SwapPair; attempt: number }

      // Skip pairs where either mint is already in-flight from a prior cycle
      const queue: QueueItem[] = pairs
        .filter((pair) => {
          if (inFlightMintsRef.current.has(pair.fromMint) || inFlightMintsRef.current.has(pair.toMint)) {
            tradeResults.push({
              label: `${pair.fromSymbol} → ${pair.toSymbol}`,
              status: "skipped",
              error: "Mint already in-flight",
            });
            return false;
          }
          return true;
        })
        .map((pair) => ({ pair, attempt: 0 }));

      // Mark all mints in this batch as in-flight
      for (const { pair } of queue) {
        inFlightMintsRef.current.add(pair.fromMint);
        inFlightMintsRef.current.add(pair.toMint);
      }

      while (queue.length > 0) {
        if (signal?.aborted) break;

        const { pair, attempt } = queue.shift()!;
        const label = `${pair.fromSymbol} → ${pair.toSymbol}`;

        // Clamp sell amount to actual balance
        let sellAmount = pair.fromAmount;
        if (balancesRef.current) {
          const entry = balancesRef.current.get(pair.fromMint);
          const available = entry?.amount ?? 0;
          if (available < sellAmount) sellAmount = available;
        }

        // Apply 1% haircut to absorb stale prices / rounding
        sellAmount *= INITIAL_HAIRCUT;

        // For SOL sells, additionally reserve gas for remaining swaps
        if (pair.fromMint === SOL_MINT) {
          const remainingSwaps = queue.length + 1; // include this one
          const gasReserve = remainingSwaps * EST_GAS_PER_SWAP_SOL;
          sellAmount = Math.max(0, sellAmount - gasReserve);
        }

        const rawAmount = Math.round(
          sellAmount * Math.pow(10, pair.fromDecimals),
        );
        if (rawAmount <= 0) {
          tradeResults.push({ label, status: "skipped", error: "Amount too small" });
          continue;
        }

        try {
          const res = await fetch("/api/swap/auto", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              inputMint: pair.fromMint,
              outputMint: pair.toMint,
              amount: rawAmount,
              maxSlippageBps: slippageRef.current,
              maxPriorityFeeLamports: priorityFeeRef.current,
            }),
            signal,
          });

          const data = await res.json();

          if (data.status === "Success" && data.signature) {
            // Apply exact fill amounts to balance map
            if (balancesRef.current) {
              applySwapResult(balancesRef.current, data, pair);
            }

            tradeResults.push({ label, status: "success", signature: data.signature });
            const gasLamports = (data.signatureFeeLamports ?? 0) + (data.prioritizationFeeLamports ?? 0) + (data.rentFeeLamports ?? 0);
            addEntry({
              type: "rebalance", label, status: "success", signature: data.signature,
              gasLamports,
              signatureFeeLamports: data.signatureFeeLamports ?? 0,
              priorityFeeLamports: data.prioritizationFeeLamports ?? 0,
              rentFeeLamports: data.rentFeeLamports ?? 0,
            });

            // Remove any remaining queue items for this same pair (prevent duplicates)
            for (let i = queue.length - 1; i >= 0; i--) {
              const q = queue[i].pair;
              if (q.fromMint === pair.fromMint && q.toMint === pair.toMint) {
                queue.splice(i, 1);
              }
            }
          } else {
            const errMsg = data.error ?? "Unknown error";

            // No direct route — split into two hops via SOL
            if (errMsg.includes("Failed to get quotes") && pair.fromMint !== SOL_MINT && pair.toMint !== SOL_MINT) {
              addEntry({
                type: "rebalance",
                label: `${label} → routing via SOL`,
                status: "failed",
                error: "No direct route, splitting via SOL",
              });

              // Insert two new swaps at the front: fromToken → SOL, then SOL → toToken
              const solDecimals = 9;
              const solPrice = balancesRef.current?.get(SOL_MINT)?.price ?? 0;

              queue.unshift(
                {
                  pair: {
                    ...pair,
                    toMint: SOL_MINT,
                    toSymbol: "SOL",
                    toDecimals: solDecimals,
                    toPrice: solPrice,
                  },
                  attempt: 0,
                },
                {
                  pair: {
                    ...pair,
                    fromMint: SOL_MINT,
                    fromSymbol: "SOL",
                    fromDecimals: solDecimals,
                    fromPrice: solPrice,
                    fromAmount: solPrice > 0 ? (pair.usdAmount * INITIAL_HAIRCUT) / solPrice : 0,
                  },
                  attempt: 0,
                },
              );
            } else {
              const canRetry = isRetryable(res.status, errMsg);

              if (canRetry && attempt + 1 < MAX_ATTEMPTS) {
                // On insufficient funds, shave 2% off the sell amount for next attempt
                const retryPair = errMsg.includes("nsufficient")
                  ? { ...pair, fromAmount: pair.fromAmount * SHAVE_FACTOR }
                  : pair;

                addEntry({
                  type: "rebalance",
                  label: `${label} → back of queue (attempt ${attempt + 1}/${MAX_ATTEMPTS}${errMsg.includes("nsufficient") ? ", reduced amount" : ""})`,
                  status: "failed",
                  error: errMsg,
                });
                queue.push({ pair: retryPair, attempt: attempt + 1 });
              } else {
                tradeResults.push({ label, status: "failed", error: errMsg });
                addEntry({ type: "rebalance", label, status: "failed", error: errMsg });
              }
            }
          }
        } catch (e) {
          if (signal?.aborted) break;
          const msg = e instanceof Error ? e.message : "Unknown error";

          if (attempt + 1 < MAX_ATTEMPTS) {
            addEntry({
              type: "rebalance",
              label: `${label} → back of queue (attempt ${attempt + 1}/${MAX_ATTEMPTS})`,
              status: "failed",
              error: msg,
            });
            queue.push({ pair, attempt: attempt + 1 });
          } else {
            tradeResults.push({ label, status: "failed", error: msg });
            addEntry({ type: "rebalance", label, status: "failed", error: msg });
          }
        }

        if (queue.length > 0) {
          const nextIsRetry = queue[0].attempt > 0;
          await new Promise((r) => setTimeout(r, nextIsRetry ? RETRY_DELAY_MS : 1_000));
        }
      }

      // Clear in-flight mints for completed/failed swaps
      for (const pair of pairs) {
        inFlightMintsRef.current.delete(pair.fromMint);
        inFlightMintsRef.current.delete(pair.toMint);
      }

      return tradeResults;
    },
    [addEntry],
  );

  // ── Manual "Execute Plan" ─────────────────────────────────
  async function executePlan() {
    if (!swapPairs.length) return;
    if (executionLock.current) return;
    executionLock.current = true;
    abortRef.current = new AbortController();
    setExecuting(true);
    setError(null);
    setResults([]);

    try {
      const tradeResults = await executeSwaps(swapPairs, abortRef.current.signal);
      setResults(tradeResults);
    } catch {
      // aborted or unexpected
    } finally {
      setExecuting(false);
      executionLock.current = false;
      abortRef.current = null;
    }
  }

  // ── Cancel ────────────────────────────────────────────────
  function cancelExecution() {
    abortRef.current?.abort();
  }

  // ── Watch mode loop ───────────────────────────────────────
  const runWatchCycle = useCallback(async () => {
    if (!watchOnRef.current) return;
    if (executionLock.current) return;

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      setWatchStatus("watching");
      const items = await fetchBalances(ac.signal);
      setChecksCount((c) => c + 1);

      if (!watchOnRef.current || ac.signal.aborted) return;

      const fp = computeFingerprint(items, walletsRef.current);

      if (lastFingerprintRef.current === null) {
        lastFingerprintRef.current = fp;
        return;
      }

      if (fp === lastFingerprintRef.current) return;

      lastFingerprintRef.current = fp;
      setWatchStatus("detected");
      setLastDetected(new Date());

      if (executionLock.current) return;
      executionLock.current = true;
      setWatchStatus("executing");
      setExecuting(true);

      const freshPlan = await fetchPlan(ac.signal);
      if (!freshPlan?.trades?.length) {
        setLastDetected(null);
        return;
      }

      const pairs = computeSwapPairs(freshPlan.trades);
      if (!pairs.length) return;

      setPlan(freshPlan);
      setResults([]);

      const tradeResults = await executeSwaps(pairs, ac.signal);
      setResults(tradeResults);

      // Cooldown — after this, clear balance map so next cycle
      // fetches fresh from Allium (which should be indexed by now).
      setWatchStatus("cooldown");
      await new Promise((r) => setTimeout(r, POST_EXEC_COOLDOWN_MS));
      balancesRef.current = null;
    } catch {
      // aborted or network error
    } finally {
      setExecuting(false);
      executionLock.current = false;
      abortRef.current = null;
      if (watchOnRef.current) setWatchStatus("watching");
    }
  }, [fetchBalances, fetchPlan, executeSwaps, addEntry]);

  // ── Watch mode interval ───────────────────────────────────
  useEffect(() => {
    if (!watchOn) {
      setWatchStatus("idle");
      lastFingerprintRef.current = null;
      balancesRef.current = null;
      inFlightMintsRef.current.clear();
      setChecksCount(0);
      return;
    }

    setWatchStatus("watching");

    let cancelled = false;
    (async () => {
      try {
        const data = await fetchPlan();
        if (!cancelled && data) {
          setPlan(data);
          // Don't override user's expand/collapse preference
        }
      } catch {
        // silent
      }
    })();

    runWatchCycle();
    const id = setInterval(runWatchCycle, WATCH_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [watchOn, runWatchCycle, fetchPlan]);

  // ── Cleanup on unmount ────────────────────────────────────
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // ── Helpers ───────────────────────────────────────────────
  const formatUsd = (val: number) => {
    const abs = Math.abs(val);
    const formatted =
      abs >= 1_000_000
        ? `$${(abs / 1_000_000).toFixed(2)}M`
        : abs >= 1_000
          ? `$${(abs / 1_000).toFixed(1)}K`
          : `$${abs.toFixed(2)}`;
    return val < 0 ? `-${formatted}` : formatted;
  };

  const formatAmount = (val: number) =>
    val >= 1_000_000
      ? `${(val / 1_000_000).toFixed(2)}M`
      : val >= 1_000
        ? `${(val / 1_000).toFixed(1)}K`
        : val >= 1
          ? val.toFixed(2)
          : val.toPrecision(3);

  const watchLabel = (() => {
    switch (watchStatus) {
      case "watching":
        return `Watching for trades · ${checksCount} checks${
          lastDetected ? ` · Last change: ${lastDetected.toLocaleTimeString()}` : ""
        }`;
      case "detected":
        return "Trade detected — computing rebalance...";
      case "executing":
        return "Executing rebalance swaps...";
      case "cooldown":
        return "Cooldown — waiting for on-chain settlement...";
      default:
        return "Watch tracked wallets and auto-rebalance when they trade";
    }
  })();

  // ── Render ────────────────────────────────────────────────
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      {/* Watch mode banner */}
      <div
        className={`flex items-center justify-between rounded-lg p-3 mb-4 border ${
          watchOn
            ? watchStatus === "executing" || watchStatus === "detected"
              ? "border-amber-800/50 bg-amber-950/20"
              : watchStatus === "cooldown"
                ? "border-blue-800/50 bg-blue-950/20"
                : "border-emerald-800/50 bg-emerald-950/20"
            : "border-zinc-700/50 bg-zinc-800/30"
        }`}
      >
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (watchOn) {
                cancelExecution();
                setWatchOn(false);
              } else {
                setWatchOn(true);
              }
            }}
            disabled={wallets.length === 0}
            className={`relative w-11 h-6 rounded-full transition-colors disabled:opacity-40 ${
              watchOn ? "bg-emerald-600" : "bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                watchOn ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
          <div>
            <p
              className={`text-xs font-semibold ${
                watchOn ? "text-emerald-400" : "text-zinc-400"
              }`}
            >
              Auto-Rebalance {watchOn ? "ON" : "OFF"}
            </p>
            <p className="text-[10px] text-zinc-600">{watchLabel}</p>
          </div>
        </div>
        {watchOn && (
          <div className="flex items-center gap-2">
            {watchStatus === "watching" && (
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
            )}
            {(watchStatus === "executing" || watchStatus === "detected") && (
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
              </span>
            )}
            {watchStatus === "cooldown" && (
              <span className="relative flex h-2 w-2">
                <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500" />
              </span>
            )}
          </div>
        )}
      </div>

      {/* Guardrail settings */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-3">
          <label className="text-[10px] text-zinc-500 uppercase tracking-wider block mb-1.5">
            Max Slippage
          </label>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={10}
              max={500}
              step={10}
              value={maxSlippageBps}
              onChange={(e) => setMaxSlippageBps(Number(e.target.value))}
              className="flex-1 h-1 accent-indigo-500 bg-zinc-700 rounded-full appearance-none cursor-pointer"
            />
            <span className="text-xs font-mono text-zinc-300 w-16 text-right">
              {(maxSlippageBps / 100).toFixed(1)}%
            </span>
          </div>
          <p className="text-[10px] text-zinc-600 mt-1">
            {maxSlippageBps} bps — rejects swaps above this
          </p>
        </div>
        <div className="rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-3">
          <label className="text-[10px] text-zinc-500 uppercase tracking-wider block mb-1.5">
            Max Priority Fee
          </label>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={10_000}
              max={1_000_000}
              step={10_000}
              value={maxPriorityFeeLamports}
              onChange={(e) => setMaxPriorityFeeLamports(Number(e.target.value))}
              className="flex-1 h-1 accent-indigo-500 bg-zinc-700 rounded-full appearance-none cursor-pointer"
            />
            <span className="text-xs font-mono text-zinc-300 w-16 text-right">
              {(maxPriorityFeeLamports / 1e9).toFixed(4)}
            </span>
          </div>
          <p className="text-[10px] text-zinc-600 mt-1">
            {maxPriorityFeeLamports.toLocaleString()} lamports — rejects txns above this
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-sm font-semibold text-zinc-300">
            Rebalance to Target
          </h3>
          <p className="text-xs text-zinc-600">
            Adjust holdings to match tracked wallets&apos; equal-weight
            allocation
          </p>
        </div>
        <button
          onClick={computePlan}
          disabled={loading || wallets.length === 0 || watchOn}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium hover:bg-indigo-500 transition disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {loading ? "Computing..." : "Compute Plan"}
        </button>
      </div>

      {error && <p className="text-xs text-red-500 mb-3">{error}</p>}

      {plan && (
        <div className="space-y-4">
          <button
            onClick={() => setPlanExpanded(!planExpanded)}
            className="w-full flex items-center justify-between rounded-lg border border-zinc-700/50 bg-zinc-800/30 px-4 py-3 hover:bg-zinc-800/50 transition"
          >
            <div className="flex items-center gap-4 text-left">
              <span className="text-sm font-semibold text-zinc-300">
                Rebalance Plan
              </span>
              <span className="text-xs text-zinc-500">
                {formatUsd(plan.fullPortfolioUsd)} portfolio · {formatUsd(plan.myTotalUsd)} tradable · {swapPairs.length} swap{swapPairs.length !== 1 ? "s" : ""}
              </span>
            </div>
            <svg
              className={`h-4 w-4 text-zinc-500 transition-transform ${planExpanded ? "rotate-180" : ""}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {planExpanded && (
          <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-3">
              <p className="text-[10px] text-zinc-500 uppercase">Portfolio</p>
              <p className="text-lg font-bold text-zinc-200">
                {formatUsd(plan.fullPortfolioUsd)}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-3">
              <p className="text-[10px] text-zinc-500 uppercase">
                Tradable ({plan.tradablePct}%)
              </p>
              <p className="text-lg font-bold text-emerald-400">
                {formatUsd(plan.myTotalUsd)}
              </p>
            </div>
            <div className="rounded-lg border border-amber-900/30 bg-amber-950/10 p-3">
              <p className="text-[10px] text-amber-500/80 uppercase">
                Reserved
              </p>
              <p className="text-lg font-bold text-amber-400">
                {formatUsd(plan.reservedUsd)}
              </p>
            </div>
            <div className="rounded-lg border border-zinc-700/50 bg-zinc-800/30 p-3">
              <p className="text-[10px] text-zinc-500 uppercase">Swaps</p>
              <p className="text-lg font-bold text-zinc-200">
                {swapPairs.length} (
                {formatUsd(swapPairs.reduce((s, p) => s + p.usdAmount, 0))})
              </p>
            </div>
          </div>

          <div>
            <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2">
              Allocation Adjustments
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-left text-[10px] text-zinc-500 uppercase tracking-wider">
                    <th className="py-2 pr-3">Token</th>
                    <th className="py-2 pr-3 text-right">Current</th>
                    <th className="py-2 pr-3 text-right">Target</th>
                    <th className="py-2 pr-3 text-right">Diff</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.trades.map((t) => {
                    const diffAmount = t.price > 0 ? Math.abs(t.diffUsd) / t.price : 0;
                    return (
                      <tr key={t.mint} className="border-b border-zinc-800/50">
                        <td className="py-1.5 pr-3 font-medium text-zinc-300">
                          {t.symbol}
                        </td>
                        <td className="py-1.5 pr-3 text-right text-zinc-500">
                          {t.currentPct.toFixed(1)}%
                        </td>
                        <td className="py-1.5 pr-3 text-right text-zinc-400">
                          {t.targetPct.toFixed(1)}%
                        </td>
                        <td
                          className={`py-1.5 pr-3 text-right font-medium ${
                            t.diffPct > 0 ? "text-emerald-400" : "text-red-400"
                          }`}
                        >
                          {t.diffPct > 0 ? "+" : ""}
                          {t.diffPct.toFixed(1)}% ({formatUsd(t.diffUsd)})
                        </td>
                        <td
                          className={`py-1.5 text-right font-mono text-[10px] ${
                            t.diffPct > 0 ? "text-emerald-400/70" : "text-red-400/70"
                          }`}
                        >
                          {t.action === "buy" ? "+" : "-"}
                          {formatAmount(diffAmount)} {t.symbol}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {swapPairs.length > 0 ? (
            <div>
              <p className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2">
                Swap Plan
              </p>
              <div className="space-y-2">
                {swapPairs.map((pair, i) => {
                  const result = results[i];
                  return (
                    <div
                      key={i}
                      className={`flex items-center gap-3 rounded-lg border p-3 ${
                        result?.status === "success"
                          ? "border-emerald-800/40 bg-emerald-950/10"
                          : result?.status === "failed"
                            ? "border-red-800/40 bg-red-950/10"
                            : "border-zinc-700/50 bg-zinc-800/30"
                      }`}
                    >
                      <span className="text-[10px] font-mono text-zinc-600 w-5">
                        {i + 1}
                      </span>
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="text-xs font-semibold text-red-400 truncate">
                          {pair.fromSymbol}
                        </span>
                        <span className="text-zinc-600">→</span>
                        <span className="text-xs font-semibold text-emerald-400 truncate">
                          {pair.toSymbol}
                        </span>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-mono text-zinc-300">
                          {formatUsd(pair.usdAmount)}
                        </p>
                        <p className="text-[10px] text-zinc-600">
                          {pair.fromAmount.toFixed(
                            pair.fromDecimals > 6 ? 4 : 2,
                          )}{" "}
                          {pair.fromSymbol}
                        </p>
                      </div>
                      {result && (
                        <div className="shrink-0 ml-2">
                          {result.status === "success" ? (
                            <a
                              href={`https://solscan.io/tx/${result.signature}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[10px] text-emerald-500 hover:underline"
                            >
                              ✓
                            </a>
                          ) : (
                            <span
                              className="text-[10px] text-red-400"
                              title={result.error}
                            >
                              ✗
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-zinc-600 text-center py-4">
              Portfolio already aligned — no swaps needed.
            </p>
          )}

          {swapPairs.length > 0 && (
            <div className="pt-3 border-t border-zinc-800">
              {executing ? (
                <button
                  onClick={cancelExecution}
                  className="w-full rounded-lg py-2.5 text-xs font-medium transition bg-red-600 hover:bg-red-500 text-white"
                >
                  Cancel Execution ({results.length}/{swapPairs.length})
                </button>
              ) : (
                <button
                  onClick={executePlan}
                  disabled={watchOn || results.length === swapPairs.length}
                  className={`w-full rounded-lg py-2.5 text-xs font-medium transition ${
                    results.length === swapPairs.length
                      ? "bg-zinc-700 text-zinc-500 cursor-not-allowed"
                      : "bg-emerald-600 hover:bg-emerald-500 text-white"
                  } disabled:opacity-60`}
                >
                  {results.length === swapPairs.length
                    ? "Execution complete"
                    : `Execute ${swapPairs.length} swap${
                        swapPairs.length !== 1 ? "s" : ""
                      }`}
                </button>
              )}
              <p className="text-[10px] text-zinc-600 text-center mt-2">
                Direct token-to-token swaps via Jupiter Ultra. No intermediary.
              </p>
            </div>
          )}

          {results.length > 0 && (
            <div className="space-y-1.5">
              {results.map((r, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-between text-xs px-3 py-2 rounded-lg ${
                    r.status === "success"
                      ? "bg-emerald-950/20 border border-emerald-800/30"
                      : r.status === "skipped"
                        ? "bg-zinc-800/50 border border-zinc-700/30"
                        : "bg-red-950/20 border border-red-800/30"
                  }`}
                >
                  <span className="text-zinc-300">{r.label}</span>
                  {r.status === "success" && r.signature ? (
                    <a
                      href={`https://solscan.io/tx/${r.signature}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-emerald-500 font-mono hover:underline"
                    >
                      {r.signature.slice(0, 12)}...
                    </a>
                  ) : (
                    <span
                      className={
                        r.status === "skipped"
                          ? "text-zinc-500"
                          : "text-red-400"
                      }
                    >
                      {r.status}: {r.error}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
          </>
          )}
        </div>
      )}
    </div>
  );
}
