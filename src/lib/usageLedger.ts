import { getClientId } from './localDb';

export interface UsageLedger {
  deepseek: {
    budgetCny: number;
    spentCny: number;
    remainingCny: number;
    calls: number;
    promptTokens: number;
    completionTokens: number;
  };
  pixverse: {
    budgetUsd: number;
    spentUsd: number;
    remainingUsd: number;
    calls: number;
  };
  recent: Array<{
    ts: number;
    service: 'deepseek' | 'pixverse';
    model?: string;
    kind?: string;
    promptTokens?: number;
    completionTokens?: number;
    costCny?: number;
    costUsd?: number;
    estimated?: boolean;
  }>;
}

export const QUOTA_EVENT = 'c2g:quota-exhausted';
export const USAGE_EVENT = 'c2g:usage-updated';
export const GLOBAL_CAP_EVENT = 'c2g:global-cap';

export interface QuotaEventDetail {
  service: 'deepseek' | 'pixverse';
  ledger?: UsageLedger;
}

export function sponsorHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { ...extra, 'X-Client-Id': getClientId() };
}

function emit(name: string, detail?: unknown) {
  try {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  } catch {
    // ignore
  }
}

/** Inspect a sponsor-proxy response for quota exhaustion (402) / global cap (503). */
export async function inspectSponsorResponse(resp: Response): Promise<void> {
  const ds = resp.headers.get('X-C2G-DeepSeek-Remaining');
  const px = resp.headers.get('X-C2G-PixVerse-Remaining');
  if (ds !== null || px !== null) emit(USAGE_EVENT);
  if (resp.status === 402) {
    let body: { error?: string; service?: 'deepseek' | 'pixverse'; ledger?: UsageLedger } = {};
    try {
      body = (await resp.clone().json()) as typeof body;
    } catch {
      // ignore
    }
    if (!body.error || body.error === 'FREE_QUOTA_EXHAUSTED') {
      emit(QUOTA_EVENT, { service: body.service || 'deepseek', ledger: body.ledger } satisfies QuotaEventDetail);
    }
  } else if (resp.status === 503) {
    try {
      const body = (await resp.clone().json()) as { error?: string; message?: string };
      if (body.error === 'GLOBAL_DAILY_CAP_REACHED') emit(GLOBAL_CAP_EVENT, body.message);
    } catch {
      // ignore
    }
  }
}

export async function fetchUsageLedger(proxyUrl: string): Promise<UsageLedger | null> {
  const proxy = proxyUrl.trim();
  if (!proxy) return null;
  try {
    const resp = await fetch(`${proxy.replace(/\/+$/, '')}/api/usage`, {
      headers: sponsorHeaders(),
      cache: 'no-store',
    });
    if (!resp.ok) return null;
    return (await resp.json()) as UsageLedger;
  } catch {
    return null;
  }
}

export function formatCny(n: number): string {
  return `¥${(Number(n) || 0).toFixed(2)}`;
}

export function formatUsd(n: number): string {
  return `$${(Number(n) || 0).toFixed(2)}`;
}
