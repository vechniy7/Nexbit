import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, tronConfigReady } from './config.js';

const base:NodeJS.ProcessEnv={NODE_ENV:'test',DATABASE_URL:'postgres://localhost/nexbit',SESSION_SECRET:'x'.repeat(40)};
test('requires database URL and a sufficiently strong session secret',()=>{
  assert.throws(()=>loadConfig({NODE_ENV:'production',SESSION_SECRET:'x'.repeat(40),DATABASE_URL:'postgres://localhost/db'}),/Production requires/);
  assert.throws(()=>loadConfig({...base,SESSION_SECRET:'short'}),/32 bytes/);
  assert.throws(()=>loadConfig({...base,MIN_DEPOSIT_USDT:'0'}),/positive/);
});
test('does not consider partial TRON settings configured',()=>{
  const config=loadConfig({...base,TRON_NETWORK:'mainnet',TRON_INDEXER_URL:'https://index.example'});
  assert.equal(tronConfigReady(config),false);
});
