# Firestore Security Specification

## 1. Data Invariants
1. **Identity Isolation (PII)**: `users/{userId}` and `reservations/{reservationId}` store PII (`email`, `phoneNumber`, `cardholderName`, `receiptEmail`) and may only be mutated by the verified owner (`request.auth.uid == userId`), while `users` listing is strictly restricted to verified `SuperAdmin` accounts (`isSuperAdmin()`).
2. **Bounded Multi-Spot Limit**: Every `Reservation.spots` array MUST contain between 1 and 3 spot entries (`size() >= 1 && size() <= 3`), matching the specification.
3. **Temporal & Slot Integrity**: `startSlot` (0..46) < `endSlot` (1..47), `spotNumber` in 1..30, and `createdAt`/`updatedAt` MUST equal `request.time`.
4. **Terminal State Locking**: Once a `Reservation` has `status != 'active'` (`'cancelled'` or `'completed'`) or a `SpotLock` has `status != 'reserved'` (`'released'`), no further updates are permitted.
5. **Atomic Parent-Child Sync**: Every `SpotLock` created or updated MUST verify via `existsAfter` / `getAfter` that its parent `/reservations/{reservationId}` exists and belongs to `request.auth.uid`.
6. **Non-PII Availability Queries**: Public/unauthenticated availability queries operate strictly on `spotLocks` where `resource.data.status == 'reserved'`, which stores zero PII.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on User Create**: Write `/users/victim_uid` with `uid: "victim_uid"` while signed in as `attacker_uid` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: Write `/reservations/res_1` with `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
3. **Shadow / Ghost Field Injection**: Write `/reservations/res_1` including extra field `isAdminApproved: true` -> `PERMISSION_DENIED` (`hasOnly` check).
4. **4-Spot Limit Bypass**: Write `/reservations/res_1` with `spots` length `4` -> `PERMISSION_DENIED` (`spots.size() <= 3`).
5. **Inverted Time Slot**: Write `/reservations/res_1` with `startSlot: 20, endSlot: 10` -> `PERMISSION_DENIED`.
6. **PII Blanket Read**: Read `/reservations/other_user_res` as non-owner -> `PERMISSION_DENIED`.
7. **Unscoped List Scrape on Reservations**: `list /reservations` without `where('userId', '==', auth.uid)` -> `PERMISSION_DENIED`.
8. **Non-SuperAdmin User Enumeration**: `list /users` as client, admin, or parking agent -> `PERMISSION_DENIED`.
9. **Resource Exhaustion / ID Poisoning**: Create `/reservations/${'a'.repeat(500)}` -> `PERMISSION_DENIED` (`isValidId`).
10. **Terminal State Re-activation**: Update a `cancelled` reservation back to `active` -> `PERMISSION_DENIED`.
11. **Orphaned SpotLock Injection**: Create `/spotLocks/lock_1` without a matching parent `/reservations/{reservationId}` in the batch -> `PERMISSION_DENIED` (`existsAfter`).
12. **Client Timestamp Forgery**: Create `/reservations/res_1` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
