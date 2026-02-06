// In-memory shared state between the agent SSE loop and the frontend sync endpoint.
// This works because both run in the same Next.js server process.

let trackedWallets: string[] = [];
let userPrompt: string | null = null;

export function getTrackedWallets(): string[] {
  return trackedWallets;
}

export function setTrackedWallets(wallets: string[]): void {
  trackedWallets = wallets;
}

export function setUserPrompt(prompt: string | null): void {
  userPrompt = prompt;
}

export function consumeUserPrompt(): string | null {
  const p = userPrompt;
  userPrompt = null;
  return p;
}
