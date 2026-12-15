# Security Specification & Payload-First TDD

## 1. Data Invariants
1. A non-admin user can never self-assign `role: "admin"`, modify `canTrade`/`canStake`/`canAutomate`/`isSuspended`, or read another user's profile, wallets, exchange links, strategies, alerts, transactions, or activity logs.
2. All write operations require an authenticated, email-verified Firebase user (`request.auth != null && request.auth.token.email_verified == true`).
3. Bootstrapped admin (`uzorbenny51@gmail.com`) must also satisfy `email_verified == true` so unverified email spoofing fails.
4. No plaintext private keys, 12-word mnemonics, or raw exchange API secrets are permitted in any Firestore document.
5. `createdAt` and `updatedAt` timestamps must equal `request.time`; `ownerId` and `createdAt` are immutable after creation.
6. Completed or failed `transactions` are terminal and cannot be modified by non-admin users.
7. `systemConfig` writes and `admins` writes are strictly restricted to verified admins.

## 2. The "Dirty Dozen" Payloads
1. **Privilege Escalation Create (`users/{uid}`)**: `{ uid: "u1", role: "admin", ... }` submitted by non-admin user -> `PERMISSION_DENIED`.
2. **Privilege Escalation Update (`users/{uid}`)**: `{ role: "admin", isSuspended: false }` submitted by self -> `PERMISSION_DENIED`.
3. **Shadow Field Injection (`wallets/{id}`)**: `{ ownerId: "u1", ..., isWhitelisted: true }` -> `PERMISSION_DENIED`.
4. **Identity Spoofing (`transactions/{id}`)**: `{ ownerId: "victimUid", ... }` submitted by `"attackerUid"` -> `PERMISSION_DENIED`.
5. **Email Spoofing (`systemConfig/global`)**: Token with `email: "uzorbenny51@gmail.com"`, `email_verified: false` -> `PERMISSION_DENIED`.
6. **ID Poisoning (`wallets/{1500_char_id}`)**: Document ID > 128 chars or containing `$`/`/` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery (`transactions/{id}`)**: `createdAt` set to past/future client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
8. **Terminal State Mutability (`transactions/{id}`)**: Updating `status: "completed"` back to `"pending"` by non-admin -> `PERMISSION_DENIED`.
9. **Blanket List Scraping (`activityLogs`)**: Non-admin listing `activityLogs` without `where('actorUid', '==', uid)` -> `PERMISSION_DENIED`.
10. **PII Cross-Read (`users/{otherUid}`)**: Non-admin reading another user's profile -> `PERMISSION_DENIED`.
11. **Value Poisoning (`systemConfig/global`)**: Updating `takerFeeBps: -50` or `"invalid"` or > 500 -> `PERMISSION_DENIED`.
12. **Immutable Field Tampering (`strategies/{id}`)**: Changing `ownerId` or `createdAt` during strategy update -> `PERMISSION_DENIED`.
