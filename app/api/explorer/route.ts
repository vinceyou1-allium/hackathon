import { NextRequest, NextResponse } from "next/server";

// export const maxDuration = 300;

const ALLIUM_API_KEY = process.env.ALLIUM_API_KEY!;
const QUERIES_URL = "https://api.allium.so/api/v1/explorer/queries";
const RUNS_URL = "https://api.allium.so/api/v1/explorer/query-runs";

// POST: start a query run, poll for results, cancel on client disconnect
export async function POST(req: NextRequest) {
  const { queryId, parameters } = await req.json();

  // Start the run
  const runRes = await fetch(`${QUERIES_URL}/${queryId}/run-async`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": ALLIUM_API_KEY,
    },
    body: JSON.stringify({ parameters }),
  });

  if (!runRes.ok) {
    const err = await runRes.text();
    return NextResponse.json({ error: err }, { status: runRes.status });
  }

  const runData = await runRes.json();
  const runId = runData.run_id ?? runData.runId ?? runData.id;

  if (!runId) {
    return NextResponse.json(
      { error: "No run_id returned", details: runData },
      { status: 500 }
    );
  }

  // Poll using the correct endpoint: /query-runs/{run_id}/status
  if (req.signal.aborted) {
    await cancelRun(runId);
    return NextResponse.json({ error: "Cancelled" }, { status: 499 });
  }

  while (true) {
    await new Promise((r) => setTimeout(r, 2000));

    if (req.signal.aborted) {
      await cancelRun(runId);
      return NextResponse.json({ error: "Cancelled" }, { status: 499 });
    }

    const statusRes = await fetch(`${RUNS_URL}/${runId}/status`, {
      headers: { "X-API-Key": ALLIUM_API_KEY },
    });

    if (!statusRes.ok) continue;

    const status = await statusRes.json();
    const state = typeof status === "string" ? status : status.state;

    if (state === "failed" || state === "canceled") {
      return NextResponse.json(
        { error: `Query ${state}`, details: status },
        { status: 500 }
      );
    }

    if (state === "success") {
      const resultsRes = await fetch(`${RUNS_URL}/${runId}/results?f=json`, {
        headers: { "X-API-Key": ALLIUM_API_KEY },
      });
      const data = await resultsRes.json();
      return NextResponse.json(data);
    }
  }
}

// DELETE: explicitly cancel a running query
export async function DELETE(req: NextRequest) {
  const { runId } = await req.json();
  await cancelRun(runId);
  return NextResponse.json({ ok: true });
}

async function cancelRun(runId: string) {
  try {
    await fetch(`${RUNS_URL}/${runId}/cancel`, {
      method: "POST",
      headers: { "X-API-Key": ALLIUM_API_KEY },
    });
  } catch {
    // best-effort cancellation
  }
}
