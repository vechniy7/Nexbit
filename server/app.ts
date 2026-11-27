import 'dotenv/config';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { z } from 'zod';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { loadConfig, type Config } from './config.js';
import { createPool, type Store } from './db.js';
import { AuthService, type User } from './auth/service.js';
import { DepositService } from './deposits/service.js';

type Dependencies = { config: Config; db: Store; auth?: AuthService; deposits?: DepositService };
const cookieName = 'nexbit_session';
const loginSchema = z.object({ username: z.string().trim().min(1).max(32), password: z.string().min(8).max(128) }).strict();
const depositSchema = z.object({ type: z.enum(['main', 'insurance']), amountUsd: z.coerce.number().positive().max(1_000_000) }).strict();
const decisionSchema = z.object({ decision: z.enum(['approve', 'reject']) }).strict();

export function createApp(deps: Dependencies): FastifyInstance {
  const app = Fastify({ logger: true, trustProxy: false });
  const auth = deps.auth ?? new AuthService(deps.db, deps.config);
  const deposits = deps.deposits ?? new DepositService(deps.db, deps.config);
  const production = deps.config.NODE_ENV === 'production';
  app.register(cookie);
  app.register(cors, { origin: true, credentials: true, methods: ['GET', 'POST', 'DELETE', 'OPTIONS'] });
  app.register(rateLimit, { max: 100, timeWindow: '1 minute' });
  app.get('/', async (_req, reply) => {
    try {
      const html = await readFile(resolve(process.cwd(), 'dist/client/index.html'), 'utf8');
      return reply.type('text/html; charset=utf-8').send(html);
    } catch {
      return reply.code(404).send({ error: 'not_found' });
    }
  });
  app.get('/styles.css', async (_req, reply) => {
    try {
      const css = await readFile(resolve(process.cwd(), 'dist/client/styles.css'));
      return reply.type('text/css; charset=utf-8').send(css);
    } catch {
      return reply.code(404).send({ error: 'not_found' });
    }
  });
  app.get('/assets/*', async (req, reply) => {
    const assetPath = (req.params as { '*': string })['*'];
    if (!assetPath || assetPath.includes('..') || assetPath.includes('\\')) return reply.code(400).send({ error: 'invalid_path' });
    try {
      const asset = await readFile(resolve(process.cwd(), 'dist/client/assets', assetPath));
      const contentType = assetPath.endsWith('.js') ? 'text/javascript; charset=utf-8' : assetPath.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/octet-stream';
      return reply.type(contentType).send(asset);
    } catch {
      return reply.code(404).send({ error: 'not_found' });
    }
  });
  app.addHook('onRequest', async (req, reply) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) || req.url === '/api/auth/login') return;
    const origin = req.headers.origin;
    if (origin && deps.config.CORS_ORIGIN !== 'http://localhost:5173' && origin !== deps.config.CORS_ORIGIN) return reply.code(403).send({ error: 'origin_not_allowed' });
  });
  const requireUser = async (req: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply): Promise<User | undefined> => {
    const user = await auth.authenticate(req.cookies[cookieName]);
    if (!user) { await reply.code(401).send({ error: 'unauthorized' }); return; }
    return user;
  };
  const requireAdmin = async (req: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    const user = await requireUser(req, reply);
    if (!user) return;
    if (user.role !== 'admin') { await reply.code(403).send({ error: 'forbidden' }); return; }
    return user;
  };

  app.get('/api/health', async () => ({ status: 'ok', mode: deps.db.mode, mockOnly: true }));
  app.post('/api/auth/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' });
    try {
      const session = await auth.login(parsed.data.username, parsed.data.password);
      reply.setCookie(cookieName, session.token, { httpOnly: true, secure: production || deps.config.COOKIE_SECURE === 'true', sameSite: 'strict', path: '/api', expires: session.expiresAt });
      return { user: session.user };
    } catch (e) { if ((e as Error).message === 'INVALID_CREDENTIALS') return reply.code(401).send({ error: 'invalid_credentials' }); throw e; }
  });
  app.post('/api/auth/logout', async (req, reply) => { await auth.logout(req.cookies[cookieName]); reply.clearCookie(cookieName, { path: '/api' }); return { ok: true }; });
  app.get('/api/me', async (req, reply) => { const u = await requireUser(req, reply); return u ? { user: u } : undefined; });
  app.get('/api/balances', async (req, reply) => { const u = await requireUser(req, reply); if (!u) return; return { balances: await deps.db.balances(u.id) }; });
  app.get('/api/stats', async (req, reply) => { const u = await requireUser(req, reply); if (!u) return; return { stats: await deps.db.stats(u.id) }; });
  app.get('/api/deposits', async (req, reply) => { const u = await requireUser(req, reply); if (!u) return; return { deposits: await deps.db.userDeposits(u.id) }; });
  app.post('/api/deposits', async (req, reply) => { const u = await requireUser(req, reply); if (!u) return; const parsed = depositSchema.safeParse(req.body); if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' }); return reply.code(201).send({ deposit: await deposits.createDeposit(u.id, parsed.data.type, parsed.data.amountUsd) }); });
  app.post('/api/deposits/:id/submit', async (req, reply) => { const u = await requireUser(req, reply); if (!u) return; try { return { deposit: await deposits.submitPayment(u.id, (req.params as { id: string }).id) }; } catch (e) { if ((e as Error).message === 'DEPOSIT_NOT_AVAILABLE') return reply.code(404).send({ error: 'deposit_not_available' }); throw e; } });
  app.get('/api/admin/accounts', async (req, reply) => { if (!await requireAdmin(req, reply)) return; return { accounts: await deps.db.accounts() }; });
  app.post('/api/admin/accounts', async (req, reply) => {
    if (!await requireAdmin(req, reply)) return;
    const parsed = z.object({ username: z.string().trim().min(3).max(32).regex(/^[a-zA-Z0-9_]+$/).optional() }).strict().safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_username' });
    try { return reply.code(201).send({ account: await auth.createAccount(parsed.data.username) }); }
    catch (error) { if ((error as Error).message === 'USERNAME_TAKEN') return reply.code(409).send({ error: 'username_taken' }); if ((error as Error).message === 'INVALID_USERNAME') return reply.code(400).send({ error: 'invalid_username' }); throw error; }
  });
  app.delete('/api/admin/accounts/:id', async (req, reply) => { if (!await requireAdmin(req, reply)) return; const deleted = await deps.db.deleteAccount((req.params as { id: string }).id); return deleted ? { ok: true } : reply.code(404).send({ error: 'account_not_found' }); });
  app.get('/api/admin/deposits', async (req, reply) => { if (!await requireAdmin(req, reply)) return; return { deposits: await deps.db.allDeposits() }; });
  app.post('/api/admin/deposits/:id/decision', async (req, reply) => { const admin = await requireAdmin(req, reply); if (!admin) return; const parsed = decisionSchema.safeParse(req.body); if (!parsed.success) return reply.code(400).send({ error: 'invalid_request' }); try { return { deposit: await deposits.decide((req.params as { id: string }).id, admin.id, parsed.data.decision) }; } catch (e) { if ((e as Error).message === 'DEPOSIT_NOT_AVAILABLE') return reply.code(404).send({ error: 'deposit_not_available' }); if ((e as Error).message === 'DEPOSIT_ALREADY_DECIDED') return reply.code(409).send({ error: 'deposit_already_decided' }); throw e; } });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const config = loadConfig({ ...process.env, SESSION_SECRET: process.env.SESSION_SECRET ?? 'local-demo-only-session-secret-not-for-production' }); const db = createPool(config); const app = createApp({ config, db });
  app.listen({ port: config.PORT, host: '0.0.0.0' }).catch(error => { app.log.error(error); process.exit(1); });
}
