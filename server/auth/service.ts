import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { Config } from '../config.js';
import type { Store } from '../db.js';
import { createOpaqueToken, hashToken } from '../security.js';

export type User = { id: string; username: string; role: 'user' | 'admin' };
export type Session = { user: User; token: string; expiresAt: Date };
export class AuthService {
  constructor(private db: Store, private config: Config) {}
  async login(username: string, password: string): Promise<Session> {
    const row = await this.db.findLogin(username);
    if (!row || row.status !== 'active' || !(await argon2.verify(row.passwordHash, password).catch(() => false))) throw new Error('INVALID_CREDENTIALS');
    const token = createOpaqueToken(); const expiresAt = new Date(Date.now() + this.config.SESSION_TTL_HOURS * 3600_000);
    await this.db.createSession(row.id, hashToken(token).toString('hex'), expiresAt);
    return { user: { id: row.id, username: row.username, role: row.role }, token, expiresAt };
  }
  async authenticate(token?: string): Promise<User | null> {
    if (!token) return null; const user = await this.db.sessionUser(hashToken(token).toString('hex'));
    return user ? { id: user.id, username: user.username, role: user.role } : null;
  }
  async logout(token?: string) { if (token) await this.db.deleteSession(hashToken(token).toString('hex')); }
  async createAccount(requestedUsername?: string) {
    let username = requestedUsername?.trim();
    if (username) {
      if (!/^[a-zA-Z0-9_]{3,32}$/.test(username)) throw new Error('INVALID_USERNAME');
      if (await this.db.findLogin(username)) throw new Error('USERNAME_TAKEN');
    } else {
      do { username = `User${String(randomBytes(4).readUInt32BE() % 10_000_000).padStart(7, '0')}`; } while (await this.db.findLogin(username));
    }
    const password = randomBytes(9).toString('base64url');
    return this.db.addAccount(username, password);
  }
}
