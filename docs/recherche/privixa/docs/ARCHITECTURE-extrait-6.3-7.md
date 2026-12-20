### 6.3 Crash reporting — Sentry / Firebase / etc. rejected

V1.0 ships Option A: **no crash SDK**. Verifiable:

- `grep -rn "Firebase\|Crashlytics\|Sentry\|Bugsnag\|Datadog\|Amplitude\|Mixpanel" ios/ android/`
  returns only docs + stubbed (unlinked) `PrivixaMessagingService`.
- `ios/Privixa/PrivacyInfo.xcprivacy` declares `NSPrivacyTracking = false` + empty `NSPrivacyTrackingDomains`.
- No `ASIdentifierManager` import.

UX path: **Settings → Help → Email crash logs** opens a system mail composer
with a redacted text dump (strips usernames, hex strings ≥ 32 chars).
- No automatic upload.
- No network call from the app.
- No third-party SDK linked.

V1.1 may add Apple MetricKit (Option B): aggregated signed crashes via App
Store Connect, no PII transferred, opt-in via Settings toggle (default OFF).
Would update `PrivacyInfo.xcprivacy` (`NSPrivacyCollectedDataTypeCrashData`,
linked-to-user=false, tracking=false).

Sentry self-hosted (Option C) rejected for SDK weight + breadcrumb PII risk
+ operational cost (Postgres + Redis + Kafka + Snuba + ClickHouse for full
functionality).

### 6.4 Other removals (consolidated)

- `BitcoinTx.swift` (569 LOC hand-rolled UTXO/secp256k1/BIP-143) — replaced by BDK v0.31.
- `server/wallet/btc_broadcast.go` (679 LOC) — replaced by BDK Esplora backend direct.
- `VideoTransport.swift` — entirely commented DEPRECATED; deleted.
- `SecureBytes.swift` (110 LOC, zero callers) — deleted.
- `SignalProtocolClient.swift` (191 LOC, dormant, referenced missing `PrivixaSignalStore`) — deleted.
- `MoneroSubaddressDerivation.swift` (59 LOC) — deleted.
- `@available(iOS 13/14)` guards (min target 17) — removed (5 sites).
- `MessageTranslator.translate(...)` (always-throws stub) — deleted.
- Custom `DoubleRatchet.swift` (677 LOC) — to be removed V1.1 after 90 d libsignal-swift fallback retention.
- Custom `SealedSender.swift` / `SenderCert.swift` (~677 LOC) — V2.0 after libsignal-swift compile.
- Tor scaffolding — removed in V1.0; V1.2+ Arti candidate.

---

## 7. Privacy / GDPR / ATT positions

### 7.1 Apple App Store Privacy "Nutrition" Labels (V1.0)

| Section | Declared |
|---------|----------|
| Data Used to Track You | **None** |
| Data Linked to You | **User ID (username)** — solely for app functionality |
| Data Not Linked to You | **None** (V1.0; V1.1 may add Diagnostics → Crash Data if MetricKit lands) |

Per-category answers (Apple's ~14 categories):

| Category | Collected? | Why |
|---|---|---|
| Contact Info | No | — |
| Health & Fitness | No | — |
| Financial Info | No | Wallet keys are device-only; we never see them |
| Location | No | — |
| Sensitive Info | No | — |
| Contacts | No | Address-book sync is local-only, hashed against directory; no hashes stored |
| User Content | No | E2EE — ciphertext only, no plaintext access, deleted after delivery |
| Browsing/Search History | No | — |
| **Identifiers** | **Yes** | User ID (chosen username), Linked, **Not used for tracking**, App Functionality only |
| Purchases | No | App Store Subscriptions handled by Apple |
| Usage Data | No | — |
| Diagnostics | No (V1.0) | See §6.3 crash reporting decision |
| Other Data | No | — |

Privacy manifest cross-check (`ios/Privixa/PrivacyInfo.xcprivacy`):

| App Store Connect | PrivacyInfo.xcprivacy | Match? |
|---|---|---|
| Identifiers → User ID, Linked, App Functionality, no tracking | `NSPrivacyCollectedDataTypeUserID`, `Linked=true`, `Tracking=false`, purposes `AppFunctionality` | yes |
| Data Used to Track You = None | `NSPrivacyTracking=false`, `NSPrivacyTrackingDomains=[]` | yes |
| Diagnostics = None | (no `NSPrivacyCollectedDataTypeCrashData` entry) | yes |

Encryption export compliance:

- `ITSAppUsesNonExemptEncryption: false` (mass-market exemption EAR §740.17(b)(1)).
- Standard cryptographic algorithms only (Ed25519, X25519, AES-GCM, HKDF, ML-KEM).
- Aligns with Signal/Wire/Threema/Element.
- ECCN: **5D002.c.1**.
- France: ANSSI declaration filed by Privixa Inc.

### 7.2 App Tracking Transparency (ATT)

**Privixa does NOT collect IDFA, does NOT call `ATTrackingManager`, NOT
required to display Apple's tracking-consent prompt.**

- `grep -rn "ASIdentifierManager\|advertisingIdentifier\|ATTrackingManager\|AppTrackingTransparency" ios/` → no matches.
- `AdSupport.framework` unlinked.
- `NSPrivacyTracking=false` in privacy manifest.
- `NSUserTrackingUsageDescription` absent from `Info.plist`.

CI guard (`.github/workflows/ios-lint.yml`):

```yaml
- name: Verify no IDFA / ATT usage
  run: |
    if grep -rIn "ASIdentifierManager\|ATTrackingManager\|advertisingIdentifier\|AdSupport\|AppTrackingTransparency" ios/Privixa ios/PrivixaNotificationService; then exit 1; fi
    if grep -rIn "NSUserTrackingUsageDescription" ios/Privixa ios/PrivixaNotificationService; then exit 1; fi
    if grep -n "AdSupport\.framework\|AppTrackingTransparency\.framework" ios/project.yml; then exit 1; fi
```

Re-audit triggers: new third-party SDK, analytics product decision, Apple
ATT scope change, web traffic with cookies/fingerprinting beyond
`privixa.app`.

### 7.3 GDPR — Username retention post-deletion

After account deletion, the **username string only** is retained in
server-side `username_history` table for **12 months**, with a `held_by`
linkage to prevent impersonation re-registration during that window.

`username_history` schema:

| Column | Type | PII? | Notes |
|---|---|---|---|
| `username` | `VARCHAR(24)` PK | Identifier | Released username string |
| `held_by` | `VARCHAR(24)` | Identifier | Username that previously held it |
| `changed_at` | `TIMESTAMPTZ` | No | When change/deletion occurred |
| `reclaimable_until` | `TIMESTAMPTZ` | No | 30-day reclaim deadline for original owner |

What is NOT stored: emails (never collected), phone numbers (never
collected), public keys (deleted with `users` row), avatar/bio/push token
(erased together), friendship graph (wiped in same transaction), message
content (`pending_messages` dropped + `VACUUM`-ed), IP/device/session IDs
(never persisted).

Defensibility:

- Art. 17(3)(d) legitimate-interest exemption (statistical/historical/archival + service-level fraud prevention per EDPB Guidelines 4/2020).
- Art. 15 subject-access preserved: GDPR export (`gdpr_export.go`) includes the row.
- Bounded retention: background job `pruneUsernameHistoryV1_1` deletes rows older than 12 mo. Until ships, operators run monthly:

```sql
DELETE FROM username_history WHERE changed_at < NOW() - INTERVAL '12 months';
```

Right-to-be-forgotten escape hatch (manual operator SQL):

```sql
DELETE FROM username_history WHERE username = $1 OR held_by = $1;
```

This collapses the impersonation defence to zero for that identifier;
operator MUST log via
`auditlog.append("gdpr.username_history.purge", logID(username), ...)`.

### 7.4 Warrant canary

Daily Ed25519-signed canary at `GET /canary` (`server/internal/api/canary.go`),
signed every request using `cfg.ServerSigningKey`. Operator provides
`PRIVIXA_CANARY_STATEMENT`, `PRIVIXA_CANARY_FRESHNESS`,
`PRIVIXA_CANARY_ISSUED_AT` as env vars at deploy. Empty `STATEMENT` returns
503 (explicit signal).

Response 200:

