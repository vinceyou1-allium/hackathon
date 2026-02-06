import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

const MEMORY_PATH = join(process.cwd(), ".agent-memory.json");

export interface WalletRecord {
  address: string;
  addedAt: string;
  reasoning: string;
  pnlAtAdd?: number;
  removedAt?: string;
  removeReason?: string;
  pnlAtRemove?: number;
  shortTermPnl?: number; // PnL change since adding
}

export interface AgentMemory {
  walletHistory: WalletRecord[];
  insights: string[];
  stats: {
    totalAdded: number;
    totalRemoved: number;
    avgPnlChange: number | null;
    goodPicks: number;
    badPicks: number;
  };
}

function defaultMemory(): AgentMemory {
  return {
    walletHistory: [],
    insights: [],
    stats: { totalAdded: 0, totalRemoved: 0, avgPnlChange: null, goodPicks: 0, badPicks: 0 },
  };
}

export function loadMemory(): AgentMemory {
  if (!existsSync(MEMORY_PATH)) return defaultMemory();
  try {
    return JSON.parse(readFileSync(MEMORY_PATH, "utf-8"));
  } catch {
    return defaultMemory();
  }
}

function saveMemory(memory: AgentMemory): void {
  writeFileSync(MEMORY_PATH, JSON.stringify(memory, null, 2));
}

export function recordAdd(address: string, reasoning: string, pnlAtAdd?: number): void {
  const memory = loadMemory();
  // Don't duplicate if already active
  const existing = memory.walletHistory.find((w) => w.address === address && !w.removedAt);
  if (existing) return;

  memory.walletHistory.push({
    address,
    addedAt: new Date().toISOString(),
    reasoning,
    pnlAtAdd,
  });
  memory.stats.totalAdded++;
  saveMemory(memory);
}

export function recordRemove(address: string, reason: string, pnlAtRemove?: number): void {
  const memory = loadMemory();
  const record = memory.walletHistory.find((w) => w.address === address && !w.removedAt);
  if (record) {
    record.removedAt = new Date().toISOString();
    record.removeReason = reason;
    record.pnlAtRemove = pnlAtRemove;
    if (record.pnlAtAdd != null && pnlAtRemove != null) {
      record.shortTermPnl = pnlAtRemove - record.pnlAtAdd;
      if (record.shortTermPnl > 0) memory.stats.goodPicks++;
      else memory.stats.badPicks++;

      // Update average
      const resolved = memory.walletHistory.filter((w) => w.shortTermPnl != null);
      memory.stats.avgPnlChange = resolved.reduce((s, w) => s + w.shortTermPnl!, 0) / resolved.length;
    }
  }
  memory.stats.totalRemoved++;
  saveMemory(memory);
}

export function updateWalletPnl(address: string, currentPnl: number): void {
  const memory = loadMemory();
  const record = memory.walletHistory.find((w) => w.address === address && !w.removedAt);
  if (record) {
    if (record.pnlAtAdd != null) {
      record.shortTermPnl = currentPnl - record.pnlAtAdd;
    } else {
      record.pnlAtAdd = currentPnl;
    }
  }
  saveMemory(memory);
}

export function saveInsight(insight: string): void {
  const memory = loadMemory();
  memory.insights.push(insight);
  // Keep last 50 insights
  if (memory.insights.length > 50) memory.insights = memory.insights.slice(-50);
  saveMemory(memory);
}

export function getMemorySummary(): {
  recentDecisions: WalletRecord[];
  insights: string[];
  stats: AgentMemory["stats"];
  performanceReport: string;
} {
  const memory = loadMemory();

  // Last 20 decisions
  const recentDecisions = memory.walletHistory.slice(-20);

  // Build performance report
  const resolved = memory.walletHistory.filter((w) => w.shortTermPnl != null);
  const active = memory.walletHistory.filter((w) => !w.removedAt);

  let performanceReport = `Total picks: ${memory.stats.totalAdded} added, ${memory.stats.totalRemoved} removed.\n`;
  if (resolved.length > 0) {
    const winners = resolved.filter((w) => w.shortTermPnl! > 0);
    const losers = resolved.filter((w) => w.shortTermPnl! <= 0);
    performanceReport += `Resolved: ${winners.length} profitable, ${losers.length} unprofitable.\n`;
    performanceReport += `Avg PnL change per pick: $${memory.stats.avgPnlChange?.toFixed(2) ?? "N/A"}\n`;

    if (losers.length > 0) {
      performanceReport += `\nWorst picks:\n`;
      losers.sort((a, b) => a.shortTermPnl! - b.shortTermPnl!);
      for (const w of losers.slice(0, 3)) {
        performanceReport += `  ${w.address.slice(0, 8)}... : $${w.shortTermPnl!.toFixed(2)} | Reason added: "${w.reasoning}" | Removed: "${w.removeReason}"\n`;
      }
    }
    if (winners.length > 0) {
      performanceReport += `\nBest picks:\n`;
      winners.sort((a, b) => b.shortTermPnl! - a.shortTermPnl!);
      for (const w of winners.slice(0, 3)) {
        performanceReport += `  ${w.address.slice(0, 8)}... : +$${w.shortTermPnl!.toFixed(2)} | Reason: "${w.reasoning}"\n`;
      }
    }
  }

  if (active.length > 0) {
    performanceReport += `\nCurrently active (${active.length}):\n`;
    for (const w of active) {
      const delta = w.shortTermPnl != null ? ` | PnL since add: $${w.shortTermPnl.toFixed(2)}` : "";
      performanceReport += `  ${w.address.slice(0, 8)}... : added ${w.addedAt.slice(0, 10)}${delta}\n`;
    }
  }

  return { recentDecisions, insights: memory.insights, stats: memory.stats, performanceReport };
}
