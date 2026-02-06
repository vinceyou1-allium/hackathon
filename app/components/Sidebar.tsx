"use client";

interface Filters {
  // Smart Traders
  lookbackDays: number;
  minCostBasis: number;
  maxCostBasis: number;
  minTokens: number;
  maxTokens: number;
  minSales: number;
  maxSales: number;
  minTotalPnl: number;
  maxAvgSalesPerToken: number;
  minHoldMinutes: number;
  minWinRate: number;
  minProfitFactor: number;
}

interface Props {
  filters: Filters;
  onChange: (filters: Filters) => void;
  onExecutePnl: () => void;
  onCancelPnl: () => void;
  pnlLoading?: boolean;
}

function QueryButton({
  loading,
  onExecute,
  onCancel,
  label,
}: {
  loading?: boolean;
  onExecute: () => void;
  onCancel: () => void;
  label: string;
}) {
  if (loading) {
    return (
      <div className="flex gap-2 mt-2">
        <button
          onClick={onCancel}
          className="flex-1 py-2 text-xs font-medium rounded-lg bg-red-600/80 hover:bg-red-500 transition"
        >
          Cancel
        </button>
        <button
          onClick={() => { onCancel(); setTimeout(onExecute, 50); }}
          className="flex-1 py-2 text-xs font-medium rounded-lg bg-amber-600/80 hover:bg-amber-500 transition"
        >
          Re-run
        </button>
      </div>
    );
  }
  return (
    <button
      onClick={onExecute}
      className="w-full mt-2 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-500 transition"
    >
      {label}
    </button>
  );
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const safeValue = value ?? min;
  const display = format ? format(safeValue) : String(safeValue);
  return (
    <div className="mb-4">
      <div className="flex items-center justify-between mb-1.5">
        <label className="text-xs text-zinc-400">{label}</label>
        <span className="text-xs font-mono text-zinc-300">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={safeValue}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 bg-zinc-700 rounded-full appearance-none cursor-pointer accent-emerald-500"
      />
    </div>
  );
}

const fmtUsd = (v: number) =>
  v >= 1_000_000
    ? `$${(v / 1_000_000).toFixed(1)}M`
    : v >= 1_000
      ? `$${(v / 1_000).toFixed(0)}K`
      : `$${v}`;

const fmtCount = (v: number) =>
  v >= 1_000 ? `${(v / 1_000).toFixed(0)}K` : String(v);

const fmtPct = (v: number) => `${(v * 100).toFixed(0)}%`;

export const defaultFilters: Filters = {
  lookbackDays: 30,
  minCostBasis: 50,
  maxCostBasis: 500_000,
  minTokens: 5,
  maxTokens: 80,
  minSales: 3,
  maxSales: 400,
  minTotalPnl: 500,
  maxAvgSalesPerToken: 15,
  minHoldMinutes: 10,
  minWinRate: 50,
  minProfitFactor: 2,
};

export type { Filters };

export default function Sidebar({ filters, onChange, onExecutePnl, onCancelPnl, pnlLoading }: Props) {
  const set = (partial: Partial<Filters>) => onChange({ ...filters, ...partial });

  return (
    <aside className="w-72 shrink-0 border-r border-zinc-800 bg-zinc-950 p-5 flex flex-col h-full overflow-y-auto">
      <h2 className="text-sm font-semibold text-zinc-300 mb-5 tracking-wide uppercase">
        Filters
      </h2>

      {/* Smart Trader filters */}
      <div>
        <h3 className="text-xs font-medium text-zinc-500 mb-3 uppercase tracking-wider">
          Smart Traders
        </h3>
        <SliderField
          label="Lookback (days)"
          value={filters.lookbackDays}
          min={1}
          max={90}
          step={1}
          format={(v) => `${v}d`}
          onChange={(v) => set({ lookbackDays: v })}
        />
        <SliderField
          label="Min Position Size"
          value={filters.minCostBasis}
          min={10}
          max={10_000}
          step={10}
          format={fmtUsd}
          onChange={(v) => set({ minCostBasis: v })}
        />
        <SliderField
          label="Max Position Size"
          value={filters.maxCostBasis}
          min={10_000}
          max={1_000_000}
          step={10_000}
          format={fmtUsd}
          onChange={(v) => set({ maxCostBasis: v })}
        />
        <SliderField
          label="Min Tokens"
          value={filters.minTokens}
          min={1}
          max={30}
          step={1}
          onChange={(v) => set({ minTokens: v })}
        />
        <SliderField
          label="Max Tokens"
          value={filters.maxTokens}
          min={10}
          max={200}
          step={5}
          onChange={(v) => set({ maxTokens: v })}
        />
        <SliderField
          label="Min Sales"
          value={filters.minSales}
          min={1}
          max={50}
          step={1}
          onChange={(v) => set({ minSales: v })}
        />
        <SliderField
          label="Max Sales"
          value={filters.maxSales}
          min={50}
          max={2_000}
          step={50}
          format={fmtCount}
          onChange={(v) => set({ maxSales: v })}
        />
        <SliderField
          label="Min Total PnL"
          value={filters.minTotalPnl}
          min={100}
          max={500_000}
          step={100}
          format={fmtUsd}
          onChange={(v) => set({ minTotalPnl: v })}
        />
        <SliderField
          label="Max Avg Sales/Token"
          value={filters.maxAvgSalesPerToken}
          min={2}
          max={50}
          step={1}
          onChange={(v) => set({ maxAvgSalesPerToken: v })}
        />
        <SliderField
          label="Min Hold Time"
          value={filters.minHoldMinutes}
          min={0}
          max={1440}
          step={5}
          format={(v) => v >= 60 ? `${(v / 60).toFixed(1)}h` : `${v}m`}
          onChange={(v) => set({ minHoldMinutes: v })}
        />
        <SliderField
          label="Min Win Rate"
          value={filters.minWinRate}
          min={0}
          max={90}
          step={5}
          format={(v) => `${v}%`}
          onChange={(v) => set({ minWinRate: v })}
        />
        <SliderField
          label="Min Profit Factor"
          value={filters.minProfitFactor}
          min={1}
          max={20}
          step={0.5}
          format={(v) => `${v}x`}
          onChange={(v) => set({ minProfitFactor: v })}
        />
        <QueryButton
          loading={pnlLoading}
          onExecute={onExecutePnl}
          onCancel={onCancelPnl}
          label="Find Smart Traders"
        />
      </div>

      <div className="mt-auto pt-4 border-t border-zinc-800">
        <p className="text-[10px] text-zinc-600 text-center">
          Powered by Allium Explorer
        </p>
      </div>
    </aside>
  );
}
