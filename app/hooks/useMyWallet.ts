"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { GAS_RESERVE_SOL } from "../context/GasReserveContext";

const SOL_MINT = "So11111111111111111111111111111111111111112";

export interface WalletToken {
  mint: string;
  symbol: string;
  decimals: number;
  amount: number;
  price: number;
  usdValue: number;
}

export interface MyWalletData {
  tokens: WalletToken[];
  totalUsd: number;
  reservedUsd: number;
  reservedSol: number;
  gasReserveSol: number;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useMyWallet(): MyWalletData {
  const address = process.env.NEXT_PUBLIC_MY_WALLET!;

  const [tokens, setTokens] = useState<WalletToken[]>([]);
  const [reservedUsd, setReservedUsd] = useState(0);
  const [reservedSol, setReservedSol] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isFirstRef = useRef(true);

  const fetchBalances = useCallback(async () => {
    if (isFirstRef.current) setLoading(true);
    setError(null);

    try {
      // 1. Fetch real-time holdings from Jupiter
      const holdingsRes = await fetch(`/api/holdings?address=${address}`);
      const holdingsJson = await holdingsRes.json();
      if (holdingsJson.error) throw new Error(holdingsJson.error);

      const items: { mint: string; amount: number; decimals: number }[] =
        holdingsJson.items ?? [];

      if (!items.length) {
        setTokens([]);
        setReservedUsd(0);
        setReservedSol(0);
        return;
      }

      // 2. Fetch prices from Allium for all mints
      const priceTokens = items.map((t) => ({
        token_address: t.mint,
        chain: "solana",
      }));

      const pricesRes = await fetch("/api/prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(priceTokens),
      });
      const pricesJson = await pricesRes.json();

      // Build token info map: mint → { price, symbol }
      const tokenInfoMap = new Map<string, { price: number; symbol: string }>();
      const priceItems = pricesJson.items ?? pricesJson.data ?? [];
      for (const p of priceItems) {
        const mint = p.address ?? p.token_address ?? "";
        tokenInfoMap.set(mint, {
          price: Number(p.price ?? 0),
          symbol: p.symbol ?? mint.slice(0, 6),
        });
      }

      // 3. Merge holdings + prices + symbols
      const merged = new Map<string, WalletToken>();
      for (const item of items) {
        const info = tokenInfoMap.get(item.mint);
        const price = info?.price ?? 0;
        const symbol = info?.symbol ?? (item.mint === SOL_MINT ? "SOL" : item.mint.slice(0, 6));
        const usdValue = item.amount * price;
        if (usdValue < 0.01 && item.mint !== SOL_MINT) continue;

        merged.set(item.mint, {
          mint: item.mint,
          symbol,
          decimals: item.decimals,
          amount: item.amount,
          price,
          usdValue,
        });
      }

      // 4. Subtract gas reserve from SOL
      const solEntry = merged.get(SOL_MINT);
      const solPrice = solEntry?.price ?? 0;

      if (solEntry) {
        const actualReserveSol = Math.min(GAS_RESERVE_SOL, solEntry.amount);
        const actualReserveUsd = actualReserveSol * solPrice;
        setReservedUsd(actualReserveUsd);
        setReservedSol(actualReserveSol);

        solEntry.amount -= actualReserveSol;
        solEntry.usdValue = solEntry.amount * solPrice;

        if (solEntry.usdValue < 0.01) {
          merged.delete(SOL_MINT);
        }
      } else {
        setReservedUsd(0);
        setReservedSol(0);
      }

      const sorted = Array.from(merged.values())
        .filter((t) => t.usdValue > 0.01)
        .sort((a, b) => b.usdValue - a.usdValue);

      setTokens(sorted);
    } catch {
      setError("Failed to fetch balances");
    } finally {
      setLoading(false);
      isFirstRef.current = false;
    }
  }, [address]);

  useEffect(() => {
    fetchBalances();
    const interval = setInterval(fetchBalances, 10_000);
    return () => clearInterval(interval);
  }, [fetchBalances]);

  const totalUsd = tokens.reduce((s, t) => s + t.usdValue, 0);

  return {
    tokens,
    totalUsd,
    reservedUsd,
    reservedSol,
    gasReserveSol: GAS_RESERVE_SOL,
    loading,
    error,
    refresh: fetchBalances,
  };
}
