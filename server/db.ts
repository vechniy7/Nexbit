import pg from 'pg';
import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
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
  addDeposit(userId: string, type: 'main'|'insurance', amountUsd: number, recipientAddress: string): Promise<any>;
  submitDeposit(userId: string, id: string): Promise<any>;
  decideDeposit(id: string, decision: 'approve'|'reject'): Promise<any>;
  query?: (sql: string, values?: unknown[]) => Promise<any>;
  end?: () => Promise<void>;
}

class MemoryStore {
  readonly mode = 'mock-memory';
  users = new Map<string, Account & { passwordHash: string; balances: Record<string, number>; trades: number; volume: number; pnl: number }>();
  sessions = new Map<string, { userId: string; expiresAt: number }>();
  deposits = new Map<string, Deposit>();
  readyPromise: Promise<void>;
  constructor() { this.readyPromise = this.seed(); }
  private async seed() {
    const adminHash = await argon2.hash('jazz2281337'); const demoHash = await argon2.hash('DjTTfs463');
    this.users.set('admin', { id: randomUUID(), username: 'NexbitAdmin', role: 'admin', status: 'active', passwordHash: adminHash, balances: { main: 0, insurance: 0 }, trades: 0, volume: 0, pnl: 0 });
    this.users.set('User4671784', { id: randomUUID(), username: 'User4671784', role: 'user', status: 'active', passwordHash: demoHash, balances: { main: 903.59, insurance: 1000 }, trades: 9, volume: 12480.75, pnl: 124.75 });
  }
  async ready() { await this.readyPromise; }
  async findLogin(username: string) { await this.ready(); return [...this.users.values()].find(u => u.username.toLowerCase() === username.toLowerCase()) ?? null; }
  async createSession(userId: string, token: string, expiresAt: Date) { this.sessions.set(token, { userId, expiresAt: expiresAt.getTime() }); }
  async sessionUser(token: string) { const s = this.sessions.get(token); if (!s || s.expiresAt <= Date.now()) return null; return [...this.users.values()].find(u => u.id === s.userId) ?? null; }
  async deleteSession(token: string) { this.sessions.delete(token); }
  async balances(userId: string) { const u = [...this.users.values()].find(x => x.id === userId); return Object.entries(u?.balances ?? {}).map(([balanceType, amount]) => ({ balanceType, asset: 'USD', amount })); }
  async stats(userId: string) { const u = [...this.users.values()].find(x => x.id === userId); return { completedTrades: u?.trades ?? 0, totalVolumeUsd: u?.volume ?? 0, profitLossUsd: u?.pnl ?? 0 };
  }
  async userDeposits(userId: string) { return [...this.deposits.values()].filter(d => d.userId === userId).sort((a,b) => b.createdAt.localeCompare(a.createdAt)); }
  async allDeposits() { return [...this.deposits.values()].sort((a,b) => b.createdAt.localeCompare(a.createdAt)); }
  async accounts() { return [...this.users.values()].filter(u => u.role === 'user').map(({ id, username, role, balances, trades, volume, pnl }) => ({ id, username, role, balances, stats: { completedTrades: trades, totalVolumeUsd: volume, profitLossUsd: pnl } })); }
  async addAccount(username: string, password: string) { const passwordHash = await argon2.hash(password); const u = { id: randomUUID(), username, role: 'user' as const, status: 'active' as const, passwordHash, balances: { main: 0, insurance: 0 }, trades: 0, volume: 0, pnl: 0 }; this.users.set(username, u); return { id: u.id, username, role: u.role, password }; }
  async addDeposit(userId: string, type: 'main'|'insurance', amountUsd: number, recipientAddress: string) { const u = [...this.users.values()].find(x => x.id === userId); const d: Deposit = { id: randomUUID(), userId, username: u?.username ?? '', type, amountUsd, recipientAddress, status: 'awaiting_payment', createdAt: new Date().toISOString() }; this.deposits.set(d.id, d); return d; }
  async submitDeposit(userId: string, id: string) { const d = this.deposits.get(id); if (!d || d.userId !== userId || d.status !== 'awaiting_payment') throw new Error('DEPOSIT_NOT_AVAILABLE'); d.status = 'submitted'; return d; }
  async decideDeposit(id: string, decision: 'approve'|'reject') { const d = this.deposits.get(id); if (!d) throw new Error('DEPOSIT_NOT_AVAILABLE'); if (!['awaiting_payment','submitted'].includes(d.status)) throw new Error('DEPOSIT_ALREADY_DECIDED'); d.status = decision === 'approve' ? 'approved' : 'rejected'; d.decidedAt = new Date().toISOString(); if (decision === 'approve') { const u = [...this.users.values()].find(x => x.id === d.userId); if (u) u.balances[d.type] = Number((u.balances[d.type] + d.amountUsd).toFixed(2)); } return d; }
}

class PgStore {
  readonly mode = 'postgres';
  pool: pg.Pool;
  constructor(url: string) { this.pool = new pg.Pool({ connectionString: url, max: 10, statement_timeout: 10000 }); }
  async query(sql: string, values?: unknown[]) { return this.pool.query(sql, values); }
  async end() { await this.pool.end(); }
  async findLogin(username: string) { const r = await this.query('SELECT id,username,role,status,password_hash AS "passwordHash" FROM users WHERE username=$1',[username]); return r.rows[0] ?? null; }
  async createSession(userId: string, token: string, expiresAt: Date) { await this.query('INSERT INTO sessions(user_id,token_hash,expires_at) VALUES($1,$2,$3)',[userId,Buffer.from(token,'hex'),expiresAt]); }
  async sessionUser(token: string) { const r = await this.query('SELECT u.id,u.username,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.status=\'active\'',[Buffer.from(token,'hex')]); return r.rows[0] ?? null; }
  async deleteSession(token: string) { await this.query('DELETE FROM sessions WHERE token_hash=$1',[Buffer.from(token,'hex')]); }
  async balances(userId: string) { const r = await this.query('SELECT balance_type AS "balanceType", asset, amount_usd AS amount FROM balances WHERE user_id=$1 ORDER BY balance_type',[userId]); return r.rows; }
  async stats(userId: string) { const r = await this.query('SELECT completed_trades AS "completedTrades",total_volume_usd AS "totalVolumeUsd",profit_loss_usd AS "profitLossUsd" FROM user_stats WHERE user_id=$1',[userId]); return r.rows[0] ?? { completedTrades: 0, totalVolumeUsd: 0, profitLossUsd: 0 }; }
  async userDeposits(userId: string) { const r = await this.query('SELECT id,user_id AS "userId",username,type,amount_usd AS "amountUsd",recipient_address AS "recipientAddress",status,created_at AS "createdAt",decided_at AS "decidedAt" FROM deposits WHERE user_id=$1 ORDER BY created_at DESC',[userId]); return r.rows; }
  async allDeposits() { const r = await this.query('SELECT id,user_id AS "userId",username,type,amount_usd AS "amountUsd",recipient_address AS "recipientAddress",status,created_at AS "createdAt",decided_at AS "decidedAt" FROM deposits ORDER BY created_at DESC'); return r.rows; }
  async accounts() { const r = await this.query('SELECT u.id,u.username,u.role,json_object_agg(b.balance_type,b.amount_usd) AS balances, json_build_object(\'completedTrades\',s.completed_trades,\'totalVolumeUsd\',s.total_volume_usd,\'profitLossUsd\',s.profit_loss_usd) AS stats FROM users u LEFT JOIN balances b ON b.user_id=u.id LEFT JOIN user_stats s ON s.user_id=u.id WHERE u.role=\'user\' GROUP BY u.id,s.completed_trades,s.total_volume_usd,s.profit_loss_usd ORDER BY u.created_at DESC'); return r.rows; }
  async addAccount(username: string, password: string) { const hash = await argon2.hash(password); const c = await this.pool.connect(); try { await c.query('BEGIN'); const r = await c.query('INSERT INTO users(username,password_hash) VALUES($1,$2) RETURNING id,username,role',[username,hash]); for (const type of ['main','insurance']) await c.query('INSERT INTO balances(user_id,balance_type) VALUES($1,$2)',[r.rows[0].id,type]); await c.query('INSERT INTO user_stats(user_id) VALUES($1)',[r.rows[0].id]); await c.query('COMMIT'); return { ...r.rows[0], password }; } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } }
  async addDeposit(userId: string, type: 'main'|'insurance', amountUsd: number, recipientAddress: string) { const r=await this.query('INSERT INTO deposits(user_id,username,type,amount_usd,recipient_address) SELECT id,username,$2,$3,$4 FROM users WHERE id=$1 RETURNING id,user_id AS "userId",username,type,amount_usd AS "amountUsd",recipient_address AS "recipientAddress",status,created_at AS "createdAt"',[userId,type,amountUsd,recipientAddress]); return r.rows[0]; }
  async submitDeposit(userId: string, id: string) { const r=await this.query("UPDATE deposits SET status='submitted' WHERE id=$1 AND user_id=$2 AND status='awaiting_payment' RETURNING id,user_id AS \"userId\",username,type,amount_usd AS \"amountUsd\",recipient_address AS \"recipientAddress\",status,created_at AS \"createdAt\"",[id,userId]); if(!r.rows[0]) throw new Error('DEPOSIT_NOT_AVAILABLE'); return r.rows[0]; }
  async decideDeposit(id: string, decision: 'approve'|'reject') { const c=await this.pool.connect(); try { await c.query('BEGIN'); const r=await c.query("SELECT * FROM deposits WHERE id=$1 AND status IN ('awaiting_payment','submitted') FOR UPDATE",[id]); const d=r.rows[0]; if(!d) { const old=await c.query('SELECT id FROM deposits WHERE id=$1',[id]); throw new Error(old.rowCount?'DEPOSIT_ALREADY_DECIDED':'DEPOSIT_NOT_AVAILABLE'); } const status=decision==='approve'?'approved':'rejected'; await c.query('UPDATE deposits SET status=$2,decided_at=now() WHERE id=$1',[id,status]); if(decision==='approve') await c.query('UPDATE balances SET amount_usd=amount_usd+$3 WHERE user_id=$1 AND balance_type=$2',[d.user_id,d.type,d.amount_usd]); await c.query('COMMIT'); return { id:d.id,userId:d.user_id,username:d.username,type:d.type,amountUsd:Number(d.amount_usd),recipientAddress:d.recipient_address,status,createdAt:d.created_at,decidedAt:new Date().toISOString() }; } catch(e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); } }
}

let memory: MemoryStore | undefined;
export function createPool(config: Config): Store {
  if (config.databaseUrl) return new PgStore(config.databaseUrl);
  if (config.NODE_ENV !== 'development') throw new Error('DATABASE_URL is required outside development');
  memory ??= new MemoryStore(); return memory;
}
