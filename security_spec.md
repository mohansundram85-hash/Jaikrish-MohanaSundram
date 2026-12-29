# ABC 100 Academy Security Specification

## 1. Data Invariants
1. Every permanent username in `/usernames/{usernameKey}` is unique, lowercase (`^[a-z0-9_]{3,20}$`), immutable, and can only be claimed atomically alongside `/players/{userId}`.
2. `/players/{userId}` contains zero PII (no email, phone, or address) and can only be read or updated by `request.auth.uid == userId`.
3. `ownerId`, `username`, `usernameKey`, and `createdAt` on `/players/{userId}` are immutable after creation, enforcing permanent usernames.
4. `/players/{userId}/matches/{matchId}` requires the parent `/players/{userId}` document to exist (Master Gate), is append-only (no client updates/deletes), and enforces strict numeric bounds (`playerScore` and `rivalScore` between 0 and 100, `totalMoves` between 1 and 100).
5. `/leaderboard/{userId}` contains only non-PII display stats and requires `isPublic == true` for list queries.
6. Every timestamp uses `request.time` strictly (`createdAt == request.time` on create, `updatedAt == request.time` on create/update).
7. Every write requires `request.auth != null && request.auth.token.email_verified == true`.

## 2. Dirty Dozen Attack Payloads
1. **Identity Spoof (Username)**: Claim `/usernames/alice` with `ownerId: "victim_uid"`. -> Denied.
2. **Duplicate Username Hijack**: Overwrite existing `/usernames/alice` via `update`. -> Denied.
3. **Orphan Username Claim**: Create `/usernames/ghost` without creating `/players/{uid}` in same batch. -> Denied.
4. **Shadow Field Injection (Player)**: Create `/players/{uid}` with extra field `isAdmin: true`. -> Denied.
5. **Username Rename Attempt**: Update `/players/{uid}` changing `username` or `usernameKey`. -> Denied.
6. **Fake Client Timestamp**: Create `/players/{uid}` with backdated `createdAt` != `request.time`. -> Denied.
7. **Unbounded Array Poisoning**: Update `/players/{uid}` with 100 items in `lessonsCompleted`. -> Denied (`size() <= 24`).
8. **Score Poisoning (Match)**: Create match with `playerScore: 9999`. -> Denied (`<= 100`).
9. **Cross-User Match Read**: User A reads `/players/userB/matches/m1`. -> Denied.
10. **Match History Tampering**: Update an existing match doc to turn `loss` into `win`. -> Denied (`allow update: if false`).
11. **Leaderboard Spoofing**: User A writes to `/leaderboard/userB`. -> Denied.
12. **Unverified Email Spoof**: Signed-in token with `email_verified: false` writes to `/players/{uid}`. -> Denied.
