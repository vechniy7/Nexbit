import type { Config } from '../config.js';
import type { Store } from '../db.js';

export type BalanceType = 'main' | 'insurance';
export class DepositService {
  constructor(private db: Store, private config: Config) {}
  async createDeposit(userId: string, type: BalanceType, amountUsd: number) {
    if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 1_000_000) throw new Error('INVALID_AMOUNT');
    return this.db.addDeposit(userId, type, Math.round(amountUsd * 100) / 100, this.config.DEPOSIT_RECIPIENT_ADDRESS ?? 'TQ87fufE8esHCdQNX5SYBDUgigQeJWfdp6');
  }
  async submitPayment(userId: string, depositId: string) { return this.db.submitDeposit(userId, depositId); }
  async decide(depositId: string, _adminId: string, decision: 'approve' | 'reject') { return this.db.decideDeposit(depositId, decision); }
}
