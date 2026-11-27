import 'dotenv/config';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { DepositService } from './deposits/service.js';

loadConfig(process.env);
console.log('The NexBit demo has no background payment worker: all deposit decisions are manual and local.');
