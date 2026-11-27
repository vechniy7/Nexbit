import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { verifyTrc20Transfer } from './verifier.js';

const config=loadConfig({NODE_ENV:'test',DATABASE_URL:'postgres://localhost/db',SESSION_SECRET:'s'.repeat(40),TRON_NETWORK:'mainnet',TRON_INDEXER_URL:'https://index.example',USDT_CONTRACT_ADDRESS:'TContract',DEPOSIT_RECIPIENT_ADDRESS:'TQ87fufE8esHCdQNX5SYBDUgigQeJWfdp6',REQUIRED_CONFIRMATIONS:'20'});
const hash='a'.repeat(64);
const tx={network:'mainnet',confirmed:true,success:true,txID:hash,confirmations:20,tokenTransfers:[{contract:'TContract',from:'TSender',to:'TQ87fufE8esHCdQNX5SYBDUgigQeJWfdp6',value:'1234567',decimals:6}]};
const fake=(body:unknown,status=200):typeof fetch=> (async()=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}})) as unknown as typeof fetch;
test('verifies only exact mainnet USDT transfer to configured receiver at configured finality',async()=>{
  assert.deepEqual(await verifyTrc20Transfer(hash,config,fake(tx)),{kind:'verified',confirmations:20,amountBaseUnits:1234567n,txHash:hash});
});
test('rejects wrong network, token, recipient and failed transaction',async()=>{
  assert.equal((await verifyTrc20Transfer(hash,config,fake({...tx,network:'nile'}))).kind,'rejected');
  assert.equal((await verifyTrc20Transfer(hash,config,fake({...tx,tokenTransfers:[{...tx.tokenTransfers[0],contract:'wrong'}]}))).kind,'rejected');
  assert.equal((await verifyTrc20Transfer(hash,config,fake({...tx,tokenTransfers:[{...tx.tokenTransfers[0],to:'wrong'}]}))).kind,'rejected');
  assert.equal((await verifyTrc20Transfer(hash,config,fake({...tx,success:false}))).kind,'rejected');
});
test('does not confirm incomplete, malformed or unavailable indexer data',async()=>{
  assert.equal((await verifyTrc20Transfer('bad',config,fake(tx))).kind,'review');
  assert.equal((await verifyTrc20Transfer(hash,config,fake({...tx,confirmations:19}))).kind,'confirming');
  assert.equal((await verifyTrc20Transfer(hash,config, (async()=>{throw new Error('timeout')}) as typeof fetch)).kind,'review');
  const unconfigured=loadConfig({NODE_ENV:'test',DATABASE_URL:'postgres://localhost/db',SESSION_SECRET:'s'.repeat(40)});
  assert.deepEqual(await verifyTrc20Transfer(hash,unconfigured),{kind:'review',code:'unconfigured'});
});
