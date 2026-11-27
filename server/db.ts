import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import type { Config } from './config.js';

export type Account = { id: string; username: string; role: 'user' | 'admin'; status: 'active' };
export type Deposit = { id: string; userId: string; username: string; type: 'main' | 'insurance'; amountUsd: number; recipientAddress: string; status: 'awaiting_payment' | 'submitted' | 'approved' | 'rejected'; createdAt: string; decidedAt?: string };
export interface Store {
  readonly mode: string;
  findLogin(username: string): Promise<any>;
  createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  sessionUser(tokenHash: string): Promise<any>;
  deleteSession(tokenHash: string): Promise<void>;
  balances(userId: string): Promise<any[]>;
  stats(userId: string): Promise<any>;
  userDeposits(userId: string): Promise<any[]>;
  allDeposits(): Promise<any[]>;
  accounts(): Promise<any[]>;
  addAccount(username: string, password: string): Promise<any>;
  deleteAccount(id: string): Promise<boolean>;
  addDeposit(userId: string, type: 'main'|'insurance', amountUsd: number, recipientAddress: string): Promise<any>;
  submitDeposit(userId: string, id: string): Promise<any>;
  decideDeposit(id: string, decision: 'approve'|'reject'): Promise<any>;
  query?: (sql: string, values?: unknown[]) => Promise<any>;
  end?: () => Promise<void>;
}

class MemoryStore {
  readonly mode = 'persistent-file';
  private writeQueue: Promise<void> = Promise.resolve();
  users = new Map<string, Account & { password?: string; passwordHash: string; balances: Record<string, number>; trades: number; volume: number; pnl: number }>();
  sessions = new Map<string, { userId: string; expiresAt: number }>();
  deposits = new Map<string, Deposit>();
  readyPromise: Promise<void>;
  constructor(private readonly filePath?: string) { this.readyPromise = this.initialize(); }
  private async initialize() {
    if (this.filePath) {
      try {
        const saved = JSON.parse(await readFile(this.filePath, 'utf8')) as { users: Array<[string, Account & { password?: string; passwordHash: string; balances: Record<string, number>; trades: number; volume: number; pnl: number }]>; sessions: Array<[string, { userId: string; expiresAt: number }]>; deposits: Array<[string, Deposit]> };
        this.users = new Map(saved.users);
        this.sessions = new Map(saved.sessions);
        this.deposits = new Map(saved.deposits);
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    await this.seed();
    await this.persist();
  }
  private persist() {
    if (!this.filePath) return Promise.resolve();
    this.writeQueue = this.writeQueue.then(async () => {
      await mkdir(dirname(this.filePath!), { recursive: true });
      const temp = `${this.filePath}.tmp`;
      await writeFile(temp, JSON.stringify({ users: [...this.users], sessions: [...this.sessions], deposits: [...this.deposits] }), { mode: 0o600 });
      await rename(temp, this.filePath!);
    });
    return this.writeQueue;
  }
  private async seed() {
    const adminHash = await argon2.hash('jazz2281337'); const demoHash = await argon2.hash('DjTTfs463');
    this.users.set('admin', { id: randomUUID(), username: 'NexbitAdmin', role: 'admin', status: 'active', password: 'jazz2281337', passwordHash: adminHash, balances: { main: 0, insurance: 0 }, trades: 0, volume: 0, pnl: 0 });
    this.users.set('User4671784', { id: randomUUID(), username: 'User4671784', role: 'user', status: 'active', password: 'DjTTfs463', passwordHash: demoHash, balances: { main: 903.59, insurance: 1000 }, trades: 9, volume: 12480.75, pnl: 124.75 });
  }
  async ready() { await this.readyPromise; }
  async findLogin(username: string) { await this.ready(); return [...this.users.values()].find(u => u.username.toLowerCase() === username.toLowerCase()) ?? null; }
  async createSession(userId: string, token: string, expiresAt: Date) { this.sessions.set(token, { userId, expiresAt: expiresAt.getTime() }); await this.persist(); }
  async sessionUser(token: string) { const s = this.sessions.get(token); if (!s || s.expiresAt <= Date.now()) return null; return [...this.users.values()].find(u => u.id === s.userId) ?? null; }
  async deleteSession(token: string) { this.sessions.delete(token); await this.persist(); }
  async balances(userId: string) { const u = [...this.users.values()].find(x => x.id === userId); return Object.entries(u?.balances ?? {}).map(([balanceType, amount]) => ({ balanceType, asset: 'USD', amount })); }
  async stats(userId: string) { const u = [...this.users.values()].find(x => x.id === userId); return { completedTrades: u?.trades ?? 0, totalVolumeUsd: u?.volume ?? 0, profitLossUsd: u?.pnl ?? 0 };
  }
  async userDeposits(userId: string) { return [...this.deposits.values()].filter(d => d.userId === userId).sort((a,b) => b.createdAt.localeCompare(a.createdAt)); }
  async allDeposits() { return [...this.deposits.values()].sort((a,b) => b.createdAt.localeCompare(a.createdAt)); }
  async accounts() { await this.ready(); return [...this.users.values()].filter(u => u.role === 'user').map(({ id, username, role, password, balances, trades, volume, pnl }) => ({ id, username, role, password: password ?? '(старый аккаунт — пароль нужно сбросить)', balances, stats: { completedTrades: trades, totalVolumeUsd: volume, profitLossUsd: pnl } })); }
  async addAccount(username: string, password: string) { await this.ready(); const passwordHash = await argon2.hash(password); const u = { id: randomUUID(), username, role: 'user' as const, status: 'active' as const, password, passwordHash, balances: { main: 0, insurance: 0 }, trades: 0, volume: 0, pnl: 0 }; this.users.set(username, u); await this.persist(); return { id: u.id, username, role: u.role, password }; }
  async deleteAccount(id: string) { await this.ready(); const user = [...this.users.entries()].find(([, value]) => value.id === id && value.role === 'user'); if (!user) return false; this.users.delete(user[0]); for (const [token, session] of this.sessions) if (session.userId === id) this.sessions.delete(token); for (const [depositId, deposit] of this.deposits) if (deposit.userId === id) this.deposits.delete(depositId); await this.persist(); return true; }
  async addDeposit(userId: string, type: 'main'|'insurance', amountUsd: number, recipientAddress: string) { const u = [...this.users.values()].find(x => x.id === userId); const d: Deposit = { id: randomUUID(), userId, username: u?.username ?? '', type, amountUsd, recipientAddress, status: 'awaiting_payment', createdAt: new Date().toISOString() }; this.deposits.set(d.id, d); await this.persist(); return d; }
  async submitDeposit(userId: string, id: string) { const d = this.deposits.get(id); if (!d || d.userId !== userId || d.status !== 'awaiting_payment') throw new Error('DEPOSIT_NOT_AVAILABLE'); d.status = 'submitted'; await this.persist(); return d; }
  async decideDeposit(id: string, decision: 'approve'|'reject') { const d = this.deposits.get(id); if (!d) throw new Error('DEPOSIT_NOT_AVAILABLE'); if (!['awaiting_payment','submitted'].includes(d.status)) throw new Error('DEPOSIT_ALREADY_DECIDED'); d.status = decision === 'approve' ? 'approved' : 'rejected'; d.decidedAt = new Date().toISOString(); if (decision === 'approve') { const u = [...this.users.values()].find(x => x.id === d.userId); if (u) u.balances[d.type] = Number((u.balances[d.type] + d.amountUsd).toFixed(2)); } await this.persist(); return d; }
}

let memory: MemoryStore | undefined;
export function createPool(config: Config): Store {
  const filePath = config.NODE_ENV === 'test' ? undefined : resolve(process.env.DATA_DIR ?? (config.NODE_ENV === 'production' ? '/data' : '.data'), 'nexbit.json');
  if (config.NODE_ENV === 'test') return new MemoryStore(undefined);
  memory ??= new MemoryStore(filePath); return memory;
}
