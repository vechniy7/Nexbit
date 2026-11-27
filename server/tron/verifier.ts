import type { Config } from '../config.js';
import { tronConfigReady } from '../config.js';

export type VerificationResult =
  | { kind:'confirming'; confirmations:number; amountBaseUnits:bigint }
  | { kind:'verified'; confirmations:number; amountBaseUnits:bigint; txHash:string }
  | { kind:'rejected'; code:'transaction_failed'|'wrong_network'|'wrong_token'|'wrong_recipient'|'invalid_amount' }
  | { kind:'review'; code:'verification_unavailable'|'transaction_unknown'|'ambiguous_transfer'|'unconfigured' };

type IndexerTransaction = {
  network?: string; confirmed?: boolean; success?: boolean; txID?: string;
  confirmations?: number; tokenTransfers?: Array<{ contract?: string; from?: string; to?: string; value?: string; decimals?: number }>;
};

export async function verifyTrc20Transfer(txHash: string, config: Config, fetcher: typeof fetch = fetch): Promise<VerificationResult> {
  if (!tronConfigReady(config)) return { kind:'review', code:'unconfigured' };
  if (!/^[a-fA-F0-9]{64}$/.test(txHash)) return { kind:'review', code:'transaction_unknown' };
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), config.TRON_VERIFICATION_TIMEOUT_MS);
  try {
    const url = new URL(`/v1/transactions/${txHash}`, config.TRON_INDEXER_URL);
    const headers: Record<string,string> = { accept:'application/json' };
    if (config.TRON_INDEXER_API_KEY) headers.authorization = `Bearer ${config.TRON_INDEXER_API_KEY}`;
    const response = await fetcher(url, { headers, signal:controller.signal });
    if (response.status === 404) return { kind:'review', code:'transaction_unknown' };
    if (!response.ok) return { kind:'review', code:'verification_unavailable' };
    const data = await response.json() as IndexerTransaction;
    if (data.network !== 'mainnet') return { kind:'rejected', code:'wrong_network' };
    if (data.success !== true) return { kind:'rejected', code:'transaction_failed' };
    const transfers = data.tokenTransfers ?? [];
    if (transfers.length !== 1) return { kind:'review', code:'ambiguous_transfer' };
    const t = transfers[0];
    if (t.contract !== config.USDT_CONTRACT_ADDRESS) return { kind:'rejected', code:'wrong_token' };
    if (t.to !== config.DEPOSIT_RECIPIENT_ADDRESS) return { kind:'rejected', code:'wrong_recipient' };
    if (!t.value || !/^\d+$/.test(t.value) || t.decimals !== 6) return { kind:'rejected', code:'invalid_amount' };
    const amountBaseUnits = BigInt(t.value); if (amountBaseUnits <= 0n) return { kind:'rejected', code:'invalid_amount' };
    const confirmations = Number.isSafeInteger(data.confirmations) && data.confirmations! >= 0 ? data.confirmations! : 0;
    if (data.confirmed !== true || confirmations < config.REQUIRED_CONFIRMATIONS!) return { kind:'confirming', confirmations, amountBaseUnits };
    if (data.txID && data.txID.toLowerCase() !== txHash.toLowerCase()) return { kind:'review', code:'ambiguous_transfer' };
    return { kind:'verified', confirmations, amountBaseUnits, txHash:txHash.toLowerCase() };
  } catch { return { kind:'review', code:'verification_unavailable' }; }
  finally { clearTimeout(timer); }
}
