"use client";

import { ProfitableWallet } from "../hooks/useProfitableWallets";

const shortAddr = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`;

const fmtUsd = (v: number) => {
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v.toFixed(2)}`;
};

function Spinner() {
  return (
    <div className="flex items-center justify-center py-20 text-zinc-600">
      <svg className="animate-spin h-5 w-5 mr-2" viewBox="0 0 24 24">
        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
      </svg>
      Running query...
    </div>
  );
}

export function PnlTable({
  data,
  loading,
  error,
}: {
  data: ProfitableWallet[];
  loading: boolean;
  error: string | null;
}) {
  if (loading) return <Spinner />;
  if (error) return <div className="py-10 text-center text-red-500 text-sm">{error}</div>;
  if (!data.length) return <div className="py-10 text-center text-zinc-600 text-sm">No results</div>;

  const fmtHold = (m: number) => m >= 60 ? `${(m / 60).toFixed(1)}h` : `${m}m`;

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-800 text-left text-xs text-zinc-500 uppercase tracking-wider">
            <th className="py-2 pr-4">#</th>
            <th className="py-2 pr-4">Address</th>
            <th className="py-2 pr-4 text-right">Tokens</th>
            <th className="py-2 pr-4 text-right">Win Rate</th>
            <th className="py-2 pr-4 text-right">Total PnL</th>
            <th className="py-2 pr-4 text-right">Realized</th>
            <th className="py-2 pr-4 text-right">Unrealized</th>
            <th className="py-2 pr-4 text-right">PF</th>
            <th className="py-2 text-right">Hold</th>
          </tr>
        </thead>
        <tbody>
          {data.map((w, i) => (
            <tr key={w.address} className="border-b border-zinc-800/50 hover:bg-zinc-800/30 transition">
              <td className="py-2.5 pr-4 text-zinc-600 font-mono text-xs">{i + 1}</td>
              <td className="py-2.5 pr-4">
                <span className="font-mono text-xs text-zinc-300">{shortAddr(w.address)}</span>
              </td>
              <td className="py-2.5 pr-4 text-right text-zinc-400">
                {w.distinct_tokens}
                <span className="text-zinc-600 ml-1">({w.total_sales}s)</span>
              </td>
              <td className="py-2.5 pr-4 text-right font-medium text-amber-400">{w.token_win_rate_pct}%</td>
              <td className={`py-2.5 pr-4 text-right font-medium ${w.total_pnl_usd >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                {fmtUsd(w.total_pnl_usd)}
              </td>
              <td className={`py-2.5 pr-4 text-right ${w.realized_pnl_usd >= 0 ? "text-emerald-400/70" : "text-red-400/70"}`}>
                {fmtUsd(w.realized_pnl_usd)}
              </td>
              <td className={`py-2.5 pr-4 text-right ${w.unrealized_pnl_usd >= 0 ? "text-emerald-400/70" : "text-red-400/70"}`}>
                {fmtUsd(w.unrealized_pnl_usd)}
              </td>
              <td className="py-2.5 pr-4 text-right font-medium text-cyan-400">{w.profit_factor >= 999 ? "∞" : `${w.profit_factor}x`}</td>
              <td className="py-2.5 text-right text-zinc-300">{fmtHold(w.median_hold_min)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
