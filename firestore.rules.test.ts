/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Intended for Firebase Rules Unit Testing Emulator verification.
 */
import assert from 'node:assert';

export const DIRTY_DOZEN_CASES = [
  { name: 'Privilege escalation on user create', path: 'users/u1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Privilege escalation on user update', path: 'users/u1', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection on wallet', path: 'wallets/w1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Identity spoofing on transaction', path: 'transactions/t1', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email spoofing as admin', path: 'systemConfig/global', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized document ID poisoning', path: 'wallets/' + 'a'.repeat(200), op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Client timestamp forgery', path: 'transactions/t2', op: 'create', expected: 'PERMISSION_DENIED' },
  { name: 'Terminal transaction status rollback', path: 'transactions/t3', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Blanket activityLogs scraping', path: 'activityLogs', op: 'list', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user PII profile read', path: 'users/otherUser', op: 'get', expected: 'PERMISSION_DENIED' },
  { name: 'Negative fee value poisoning', path: 'systemConfig/global', op: 'update', expected: 'PERMISSION_DENIED' },
  { name: 'Immutable ownerId tampering on strategy', path: 'strategies/s1', op: 'update', expected: 'PERMISSION_DENIED' },
];

assert.strictEqual(DIRTY_DOZEN_CASES.length, 12);
