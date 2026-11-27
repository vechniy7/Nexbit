import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, tronConfigReady } from './config.js';
import { createPool } from './db.js';

const base:NodeJS.ProcessEnv={NODE_ENV:'test',SESSION_SECRET:'x'.repeat(40)};
test('requires a sufficiently strong session secret and secure production cookies',()=>{
  assert.throws(()=>loadConfig({NODE_ENV:'production',SESSION_SECRET:'x'.repeat(40),COOKIE_SECURE:'false'}),/COOKIE_SECURE=true/);
  assert.throws(()=>loadConfig({...base,SESSION_SECRET:'short'}),/32 bytes/);
  assert.throws(()=>loadConfig({...base,MIN_DEPOSIT_USDT:'0'}),/positive/);
});
test('does not consider partial TRON settings configured',()=>{
  const config=loadConfig({...base,TRON_NETWORK:'mainnet',TRON_INDEXER_URL:'https://index.example'});
  assert.equal(tronConfigReady(config),false);
});
test('creates persistent file store in production without a database URL',()=>{
  const config=loadConfig({NODE_ENV:'production',SESSION_SECRET:'x'.repeat(40),COOKIE_SECURE:'true'});
  assert.equal(createPool(config).mode,'persistent-file');
});
