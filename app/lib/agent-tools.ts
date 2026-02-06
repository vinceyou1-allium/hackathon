const ALLIUM_API_KEY = process.env.ALLIUM_API_KEY!;
const QUERIES_URL = "https://api.allium.so/api/v1/explorer/queries";
const RUNS_URL = "https://api.allium.so/api/v1/explorer/query-runs";
const BALANCES_URL = "https://api.allium.so/api/v1/developer/wallet/balances";
const PNL_URL = "https://api.allium.so/api/v1/developer/wallet/pnl";

// Create a reusable parameterized query on first use, then reuse it
let agentQueryId: string | null = null;

async function getOrCreateAgentQuery(): Promise<string> {
  if (agentQueryId) return agentQueryId;

  const res = await fetch(QUERIES_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": ALLIUM_API_KEY,
    },
    body: JSON.stringify({
      title: "CopyTrader Agent Query",
      config: {
        sql: "{{query}}",
        limit: 1000,
        parameters: { query: "SELECT 1" },
      },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to create agent query: ${err}`);
  }

  const data = await res.json();
  agentQueryId = data.query_id;
  return agentQueryId!;
}

export async function runAlliumSQL(sql: string): Promise<unknown> {
  const queryId = await getOrCreateAgentQuery();

  // Run with the SQL passed as the {{query}} parameter
  const runRes = await fetch(`${QUERIES_URL}/${queryId}/run-async`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": ALLIUM_API_KEY,
    },
    body: JSON.stringify({ parameters: { query: sql } }),
  });

  if (!runRes.ok) {
    const err = await runRes.text();
    throw new Error(`Failed to start query run: ${err}`);
  }

  const runData = await runRes.json();
  const runId = runData.run_id ?? runData.runId ?? runData.id;

  // Poll for results
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 2000));

    const statusRes = await fetch(`${RUNS_URL}/${runId}/status`, {
      headers: { "X-API-Key": ALLIUM_API_KEY },
    });

    if (!statusRes.ok) continue;

    const status = await statusRes.json();
    const state = typeof status === "string" ? status : status.state;

    if (state === "failed" || state === "canceled") {
      throw new Error(`Query ${state}: ${JSON.stringify(status)}`);
    }

    if (state === "success") {
      const resultsRes = await fetch(`${RUNS_URL}/${runId}/results?f=json`, {
        headers: { "X-API-Key": ALLIUM_API_KEY },
      });
      return await resultsRes.json();
    }
  }

  throw new Error("Query timed out after 4 minutes");
}

export async function getWalletBalances(addresses: string[]): Promise<unknown> {
  const res = await fetch(BALANCES_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": ALLIUM_API_KEY,
    },
    body: JSON.stringify(addresses.map((address) => ({ address, chain: "solana" }))),
  });

  return await res.json();
}

export async function getWalletPnl(addresses: string[]): Promise<unknown> {
  const res = await fetch(PNL_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": ALLIUM_API_KEY,
    },
    body: JSON.stringify(addresses.map((address) => ({ address, chain: "solana" }))),
  });

  return await res.json();
}
