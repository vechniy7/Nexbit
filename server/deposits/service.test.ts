import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../config.js';
import { createPool } from '../db.js';
import { DepositService } from './service.js';
import { AuthService } from '../auth/service.js';

const config = loadConfig({ NODE_ENV: 'test', SESSION_SECRET: 's'.repeat(40) });
test('creates and manually approves a mock deposit without blockchain verification', async () => {
  const db = createPool(config);
  await new Promise(resolve => setTimeout(resolve, 20));
  const account = await db.findLogin('User4671784');
  assert.ok(account);
  const service = new DepositService(db, config);
  const deposit = await service.createDeposit(account.id, 'main', 25.5);
  assert.equal(deposit.status, 'awaiting_payment');
  await service.submitPayment(account.id, deposit.id);
  const approved = await service.decide(deposit.id, 'admin', 'approve');
  assert.equal(approved.status, 'approved');
  const balances = await db.balances(account.id);
  assert.equal(balances.find(x => x.balanceType === 'main')?.amount, 929.09);
});

test('admin can view account credentials and delete an account with sessions and deposits', async () => {
  const db = createPool(config);
  const account = await db.addAccount('User1234567', 'temporary-password');
  const listed = await db.accounts();
  assert.equal(listed.find(item => item.id === account.id)?.password, 'temporary-password');
  await db.createSession(account.id, 'test-token', new Date(Date.now() + 60_000));
  assert.equal(await db.deleteAccount(account.id), true);
  assert.equal(await db.findLogin('User1234567'), null);
  assert.equal(await db.sessionUser('test-token'), null);
  assert.equal(await db.deleteAccount(account.id), false);
});

test('admin account creation accepts a unique custom login and rejects duplicate or invalid logins', async () => {
  const db = createPool(config);
  const auth = new AuthService(db, config);
  const account = await auth.createAccount('Team_User9');
  assert.equal(account.username, 'Team_User9');
  assert.ok(account.password);
  await assert.rejects(auth.createAccount('team_user9'), /USERNAME_TAKEN/);
  await assert.rejects(auth.createAccount('bad login'), /INVALID_USERNAME/);
});
