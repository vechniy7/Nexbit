import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  DATABASE_URL: z.string().url().optional(),
  SESSION_SECRET: z.string().optional(),
  CORS_ORIGIN: z.string().url().default('http://localhost:5173'),
  TRON_NETWORK: z.string().optional(),
  TRON_INDEXER_URL: z.string().url().optional(),
  TRON_INDEXER_API_KEY: z.string().optional(),
  USDT_CONTRACT_ADDRESS: z.string().optional(),
  DEPOSIT_RECIPIENT_ADDRESS: z.string().optional(),
  MIN_DEPOSIT_USDT: z.string().default('1'),
  REQUIRED_CONFIRMATIONS: z.coerce.number().int().positive().optional(),
  TRON_VERIFICATION_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(8000),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
  COOKIE_SECURE: z.string().default('false')
});

export type Config = z.infer<typeof envSchema> & { sessionSecret: string; databaseUrl?: string };

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.parse(env);
  const production = parsed.NODE_ENV === 'production';
  if (!parsed.DATABASE_URL && parsed.NODE_ENV !== 'development') throw new Error('DATABASE_URL is required outside development');
  if (!parsed.SESSION_SECRET || Buffer.byteLength(parsed.SESSION_SECRET) < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 bytes');
  }
  if (production && (!parsed.CORS_ORIGIN || parsed.COOKIE_SECURE !== 'true')) {
    throw new Error('Production requires explicit CORS_ORIGIN and COOKIE_SECURE=true');
  }
  const min = Number(parsed.MIN_DEPOSIT_USDT);
  if (!Number.isFinite(min) || min <= 0) throw new Error('MIN_DEPOSIT_USDT must be positive');
  if (parsed.TRON_INDEXER_URL && new URL(parsed.TRON_INDEXER_URL).protocol !== 'https:' && parsed.NODE_ENV !== 'development' && parsed.NODE_ENV !== 'test') throw new Error('TRON_INDEXER_URL must use HTTPS outside development');
  if (parsed.DEPOSIT_RECIPIENT_ADDRESS && parsed.DEPOSIT_RECIPIENT_ADDRESS !== 'TQ87fufE8esHCdQNX5SYBDUgigQeJWfdp6') throw new Error('DEPOSIT_RECIPIENT_ADDRESS does not match the configured NexBit receiver');
  return { ...parsed, sessionSecret: parsed.SESSION_SECRET, databaseUrl: parsed.DATABASE_URL };
}

export function tronConfigReady(c: Config): boolean {
  return c.TRON_NETWORK === 'mainnet' && !!c.TRON_INDEXER_URL && !!c.USDT_CONTRACT_ADDRESS &&
    !!c.DEPOSIT_RECIPIENT_ADDRESS && !!c.REQUIRED_CONFIRMATIONS && c.REQUIRED_CONFIRMATIONS > 0;
}

export function minDepositBaseUnits(c: Config): bigint {
  const [whole, fraction = ''] = c.MIN_DEPOSIT_USDT.split('.');
  if (fraction.length > 6) throw new Error('MIN_DEPOSIT_USDT supports at most 6 decimals');
  return BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, '0') || '0');
}
