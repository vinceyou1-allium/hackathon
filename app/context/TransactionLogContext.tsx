"use client";

import { createContext, useContext, useState, useMemo, type ReactNode } from "react";

export interface TxLogEntry {
  id: string;
  timestamp: Date;
  type: "swap" | "rebalance";
  label: string;
  status: "success" | "failed";
  signature?: string;
  error?: string;
  /** Total gas for this tx in lamports (signature + priority + rent) */
  gasLamports?: number;
  /** Breakdown */
  signatureFeeLamports?: number;
  priorityFeeLamports?: number;
  rentFeeLamports?: number;
}

export interface GasBreakdown {
  totalSol: number;
  sigSol: number;
  prioritySol: number;
  rentSol: number;
}

interface TransactionLogContextValue {
  entries: TxLogEntry[];
  addEntry: (entry: Omit<TxLogEntry, "id" | "timestamp">) => void;
  clear: () => void;
  totalGasSol: number;
  gasBreakdown: GasBreakdown;
}

const TransactionLogContext = createContext<TransactionLogContextValue>({
  entries: [],
  addEntry: () => {},
  clear: () => {},
  totalGasSol: 0,
  gasBreakdown: { totalSol: 0, sigSol: 0, prioritySol: 0, rentSol: 0 },
});

let nextId = 0;

export function TransactionLogProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<TxLogEntry[]>([]);

  function addEntry(entry: Omit<TxLogEntry, "id" | "timestamp">) {
    setEntries((prev) => [
      { ...entry, id: String(nextId++), timestamp: new Date() },
      ...prev,
    ]);
  }

  function clear() {
    setEntries([]);
  }

  const gasBreakdown = useMemo(() => {
    let sig = 0, priority = 0, rent = 0;
    for (const e of entries) {
      if (e.status !== "success") continue;
      sig += e.signatureFeeLamports ?? 0;
      priority += e.priorityFeeLamports ?? 0;
      rent += e.rentFeeLamports ?? 0;
    }
    return {
      totalSol: (sig + priority + rent) / 1e9,
      sigSol: sig / 1e9,
      prioritySol: priority / 1e9,
      rentSol: rent / 1e9,
    };
  }, [entries]);

  const totalGasSol = gasBreakdown.totalSol;

  return (
    <TransactionLogContext.Provider value={{ entries, addEntry, clear, totalGasSol, gasBreakdown }}>
      {children}
    </TransactionLogContext.Provider>
  );
}

export function useTransactionLog() {
  return useContext(TransactionLogContext);
}
