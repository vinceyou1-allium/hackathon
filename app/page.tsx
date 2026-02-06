"use client";

import { useState } from "react";
import Sidebar, { defaultFilters, Filters } from "./components/Sidebar";
import { PnlTable } from "./components/WalletTable";
import PnlChart from "./components/PnlChart";
import CombinedHoldings from "./components/CombinedHoldings";
import MyWalletHoldings from "./components/MyWalletHoldings";

import RebalancePanel from "./components/RebalancePanel";
import WalletHoldings from "./components/WalletHoldings";
import TransactionLog from "./components/TransactionLog";
import AgentPanel from "./components/AgentPanel";
import { useProfitableWallets, ProfitableWallet } from "./hooks/useProfitableWallets";

type Tab = "discover" | "copytrade";

export default function Home() {
  const [tab, setTab] = useState<Tab>("discover");
  const [filters, setFilters] = useState<Filters>(defaultFilters);

  // Discovered wallets automatically feed into PnL dashboard
  const [pnlWallets, setPnlWallets] = useState<string[]>([]);

  // Copy trade state
  const [trackedWallets, setTrackedWallets] = useState<string[]>([]);
  const [copyTradeInput, setCopyTradeInput] = useState("");
  const [activeWalletTab, setActiveWalletTab] = useState<string | null>(null);
  const [agentOpen, setAgentOpen] = useState(false);

  const profitable = useProfitableWallets({
    lookbackDays: filters.lookbackDays,
    minCostBasis: filters.minCostBasis,
    maxCostBasis: filters.maxCostBasis,
    minTokens: filters.minTokens,
    maxTokens: filters.maxTokens,
    minSales: filters.minSales,
    maxSales: filters.maxSales,
    minTotalPnl: filters.minTotalPnl,
    maxAvgSalesPerToken: filters.maxAvgSalesPerToken,
    minHoldMinutes: filters.minHoldMinutes,
    minWinRate: filters.minWinRate,
    minProfitFactor: filters.minProfitFactor,
  });

  const [pnlInput, setPnlInput] = useState("");

  const [copied, setCopied] = useState(false);

  function copyAddresses(addresses: string[]) {
    navigator.clipboard.writeText(addresses.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex h-screen flex-col bg-black text-white">
      {/* Top bar with tabs */}
      <header className="shrink-0 border-b border-zinc-800 bg-black/80 backdrop-blur-sm z-10">
        <div className="flex items-center justify-between px-6 pt-4 pb-0">
          <h1 className="text-xl font-bold tracking-tight">CopyTrader</h1>
          <span className="text-xs text-zinc-600">Powered by Allium</span>
        </div>
        <nav className="flex gap-0 px-6 mt-3">
          <TabButton active={tab === "discover"} onClick={() => setTab("discover")}>
            Discover Wallets
          </TabButton>
          <TabButton active={tab === "copytrade"} onClick={() => setTab("copytrade")}>
            Copy Trade
          </TabButton>
        </nav>
      </header>

      {/* Content area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Main content */}
        <div className="flex flex-1 overflow-hidden">
          {tab === "discover" && (
            <>
              <Sidebar
                filters={filters}
                onChange={setFilters}
                onExecutePnl={profitable.refetch}
                onCancelPnl={profitable.cancel}
                pnlLoading={profitable.loading}
              />
              <div className="flex-1 overflow-y-auto">
                <DiscoverContent
                  profitable={profitable}
                  pnlWallets={pnlWallets}
                  pnlInput={pnlInput}
                  onPnlInputChange={setPnlInput}
                  onLoadPnl={() => {
                    const addrs = pnlInput.split(/[\n,]+/).map((s) => s.trim()).filter((s) => s.length > 0);
                    setPnlWallets(addrs);
                  }}
                  filters={filters}
                  copied={copied}
                  onCopy={copyAddresses}
                  onClearPnl={() => { setPnlWallets([]); setPnlInput(""); }}
                />
              </div>
            </>
          )}

          {tab === "copytrade" && (
            <div className="flex-1 overflow-y-auto">
              <CopyTradeContent
                wallets={trackedWallets}
                input={copyTradeInput}
                onInputChange={setCopyTradeInput}
                onAdd={(addrs) => {
                  setTrackedWallets((prev) => [
                    ...prev,
                    ...addrs.filter((a) => !prev.includes(a)),
                  ]);
                  setCopyTradeInput("");
                }}
                onRemove={(addr) =>
                  setTrackedWallets((prev) => prev.filter((a) => a !== addr))
                }
                onClearAll={() => { setTrackedWallets([]); setCopyTradeInput(""); setActiveWalletTab(null); }}
                activeWalletTab={activeWalletTab}
                onWalletTabChange={setActiveWalletTab}
              />
            </div>
          )}
        </div>

        {/* Agent FAB */}
        {!agentOpen && (
          <button
            onClick={() => setAgentOpen(true)}
            className="fixed bottom-6 right-6 z-50 rounded-full shadow-lg shadow-black/40 hover:scale-105 transition-transform"
          >
            <img src="/logo.png" alt="Agent" className="h-14 w-14 rounded-full" />
          </button>
        )}

        {/* Agent side panel */}
        <div
          className={`shrink-0 border-l border-zinc-800 bg-zinc-950 transition-all duration-300 overflow-hidden ${
            agentOpen ? "w-[420px]" : "w-0"
          }`}
        >
          <div className="w-[420px] h-full flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-200">Agent</h2>
                <p className="text-[10px] text-zinc-600">Autonomous wallet discovery</p>
              </div>
              <button
                onClick={() => setAgentOpen(false)}
                className="text-zinc-600 hover:text-zinc-300 transition"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex-1 overflow-hidden p-4">
              <AgentPanel
                trackedWallets={trackedWallets}
                onWalletUpdate={(wallets) => setTrackedWallets(wallets)}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Tab button ─────────────────────────────────────────── */

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-4 py-2.5 text-sm font-medium transition border-b-2 -mb-px ${
        active
          ? "border-emerald-500 text-white"
          : "border-transparent text-zinc-500 hover:text-zinc-300"
      }`}
    >
      {children}
    </button>
  );
}

/* ── Discover + PnL Dashboard (combined) ───────────────── */

function DiscoverContent({
  profitable,
  pnlWallets,
  pnlInput,
  onPnlInputChange,
  onLoadPnl,
  filters,
  copied,
  onCopy,
  onClearPnl,
}: {
  profitable: { data: ProfitableWallet[]; loading: boolean; error: string | null };
  pnlWallets: string[];
  pnlInput: string;
  onPnlInputChange: (v: string) => void;
  onLoadPnl: () => void;
  filters: Filters;
  copied: boolean;
  onCopy: (addresses: string[]) => void;
  onClearPnl: () => void;
}) {
  const inputCount = pnlInput.split(/[\n,]+/).filter((s) => s.trim()).length;

  return (
    <main className="px-6 py-8 max-w-6xl mx-auto space-y-12">
      {/* Smart Traders table */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-zinc-200">Smart Traders</h2>
            <p className="text-sm text-zinc-500">
              Top wallets by total PnL (realized + unrealized) over the past {filters.lookbackDays} days
            </p>
          </div>
          {profitable.data.length > 0 && (
            <CopyButton
              count={profitable.data.length}
              copied={copied}
              onClick={() => onCopy(profitable.data.map((w) => w.address))}
            />
          )}
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <PnlTable data={profitable.data} loading={profitable.loading} error={profitable.error} />
        </div>
      </section>

      {/* PnL Dashboard — paste addresses */}
      <section>
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-zinc-200">Wallet PnL Analysis</h2>
          <p className="text-sm text-zinc-500">
            Paste wallet addresses to view 30-day PnL charts and holdings
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 mb-5">
          <textarea
            value={pnlInput}
            onChange={(e) => onPnlInputChange(e.target.value)}
            placeholder={"Paste addresses (one per line or comma-separated)\nCopy them from the Smart Traders table above"}
            rows={4}
            className="w-full rounded-lg bg-zinc-800 border border-zinc-700 px-3 py-2 text-sm font-mono text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-600 resize-y"
          />
          <div className="mt-3 flex gap-3">
            <button
              onClick={onLoadPnl}
              disabled={!pnlInput.trim()}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium hover:bg-emerald-500 transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Load PnL Charts ({inputCount} wallet{inputCount !== 1 && "s"})
            </button>
            {pnlWallets.length > 0 && (
              <button
                onClick={onClearPnl}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-400 hover:bg-zinc-800 transition"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {pnlWallets.length > 0 && (
          <div className="space-y-5">
            {pnlWallets.map((addr) => (
              <div key={addr} className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <PnlChart address={addr} chain="solana" />
                <WalletHoldings address={addr} chain="solana" />
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

/* ── Copy Trade tab ─────────────────────────────────────── */

function CopyTradeContent({
  wallets,
  input,
  onInputChange,
  onAdd,
  onRemove,
  onClearAll,
  activeWalletTab,
  onWalletTabChange,
}: {
  wallets: string[];
  input: string;
  onInputChange: (v: string) => void;
  onAdd: (addrs: string[]) => void;
  onRemove: (addr: string) => void;
  onClearAll: () => void;
  activeWalletTab: string | null;
  onWalletTabChange: (addr: string | null) => void;
}) {
  const shortAddr = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`;

  function handleAdd() {
    const addrs = input
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (addrs.length > 0) onAdd(addrs);
  }

  return (
    <main className="px-6 py-8 max-w-6xl mx-auto space-y-10">
      {/* ── My Wallet ── */}
      <section>
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-zinc-200">My Wallet</h2>
          <p className="text-sm text-zinc-500">Your current holdings and performance</p>
        </div>
        <div className="space-y-5">
          <PnlChart
            address={process.env.NEXT_PUBLIC_MY_WALLET!}
            chain="solana"
            label="My Wallet"
            pollInterval={10_000}
          />
          <MyWalletHoldings />
        </div>
        <div className="space-y-5 mt-5">
          {wallets.length > 0 && <RebalancePanel wallets={wallets} />}
          <TransactionLog />
        </div>
      </section>

      {wallets.length > 0 && (
        <>
          {/* ── Target Allocation ── */}
          <section>
            <div className="mb-4">
              <h2 className="text-lg font-semibold text-zinc-200">
                Target Allocation
              </h2>
              <p className="text-sm text-zinc-500">
                Equal-weight average across {wallets.length} tracked wallet{wallets.length !== 1 && "s"}
              </p>
            </div>
            <CombinedHoldings wallets={wallets} chain="solana" />
          </section>

          {/* ── Individual Tracked Wallets ── */}
          <section>
            <div className="mb-4">
              <h2 className="text-lg font-semibold text-zinc-200">
                Tracked Wallets
              </h2>
            </div>

            {/* Sub-tabs */}
            <div className="flex gap-0 border-b border-zinc-800 mb-5 overflow-x-auto">
              {wallets.map((addr) => (
                <button
                  key={addr}
                  onClick={() =>
                    onWalletTabChange(activeWalletTab === addr ? null : addr)
                  }
                  className={`shrink-0 px-4 py-2.5 text-xs font-mono font-medium transition border-b-2 -mb-px ${
                    activeWalletTab === addr
                      ? "border-emerald-500 text-white"
                      : "border-transparent text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  {shortAddr(addr)}
                </button>
              ))}
            </div>

            <div className="space-y-5">
              {(activeWalletTab
                ? wallets.filter((a) => a === activeWalletTab)
                : wallets
              ).map((addr) => (
                <div key={addr} className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <PnlChart address={addr} chain="solana" />
                  <WalletHoldings address={addr} chain="solana" />
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* ── Add / Manage Wallets (bottom) ── */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-zinc-200">
              Manage Tracked Wallets
            </h2>
            <p className="text-sm text-zinc-500">
              Add or remove wallet addresses to copy trade
            </p>
          </div>
          {wallets.length > 0 && (
            <button
              onClick={onClearAll}
              className="text-xs text-zinc-600 hover:text-red-400 transition"
            >
              Clear all
            </button>
          )}
        </div>

        {/* Current tracked chips */}
        {wallets.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-4">
            {wallets.map((addr) => (
              <div
                key={addr}
                className="flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-mono text-zinc-400"
              >
                {shortAddr(addr)}
                <button
                  onClick={() => onRemove(addr)}
                  className="text-zinc-600 hover:text-red-400 transition"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Add input */}
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <textarea
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            placeholder={"Paste address(es), one per line or comma-separated\nJDJ5MxjmwrCR...\nHN7cABqLq46E..."}
            rows={3}
            className="w-full rounded-lg bg-zinc-800 border border-zinc-700 px-3 py-2 text-sm font-mono text-zinc-300 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-600 resize-y"
          />
          <button
            onClick={handleAdd}
            disabled={!input.trim()}
            className="mt-3 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium hover:bg-emerald-500 transition disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Add Wallets
          </button>
        </div>
      </section>
    </main>
  );
}

/* ── Copy button ────────────────────────────────────────── */

function CopyButton({
  count,
  copied,
  onClick,
}: {
  count: number;
  copied: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-700 transition"
    >
      {copied ? (
        "Copied!"
      ) : (
        <>
          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
          </svg>
          Copy {count} addresses
        </>
      )}
    </button>
  );
}
