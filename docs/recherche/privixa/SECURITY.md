# Security Policy

Privixa is an end-to-end encrypted messenger. We take vulnerability reports
seriously and are committed to coordinated disclosure with security
researchers.

## Reporting a Vulnerability

**Please report security vulnerabilities privately.** Do **not** open a
public GitHub issue for security findings.

- Email: **security@privixa.app**
- PGP fingerprint: `TODO(actor): publish real fingerprint here`
- PGP public key: `https://privixa.app/.well-known/pgp-key.asc` (TODO)

Please include in your report:

1. A clear description of the vulnerability and its impact.
2. Step-by-step reproduction (PoC, scripts, or screenshots).
3. Affected version(s) — commit SHA, release tag, or build number.
4. Your name / handle for credit (optional — anonymous reports are welcome).

## Response Timeline (SLA)

| Stage                                  | Target              |
| -------------------------------------- | ------------------- |
| Acknowledge receipt                    | within **48 hours** |
| Initial triage + severity assessment   | within 7 days       |
| Fix released for HIGH+ severity        | within **30 days**  |
| Fix released for MEDIUM / LOW          | within 90 days      |
| Public disclosure / advisory published | after fix ships     |

If a vulnerability is actively being exploited in the wild, we will
prioritize a hotfix and may shorten this timeline.

## Supported Versions

We provide security fixes for:

| Version            | Supported |
| ------------------ | --------- |
| Latest stable      | yes       |
| Previous minor     | yes       |
| Anything older     | no        |

Pre-1.0 releases (V0.5 / V0.6 / V0.7 betas) receive security fixes on a
best-effort basis. We strongly recommend keeping your client up to date.

## Scope

In scope:

- Client apps (iOS and Android in this repository)
- Relay server (`server/`)
- Shared protocol code (`shared/`)
- **Recovery file format** (V5 — see
  `docs/audit/RECOVERY_FILE_FORMAT_V5.md`) — including offline
  decryption attacks against captured recovery files
- Build pipelines and release artefacts
- Cryptographic protocol design (PQXDH handshake, Double Ratchet,
  recovery split-key, TURN HMAC, etc.)

Out of scope:

- Third-party services we integrate with (Apple APNS, Firebase FCM,
  CoinGecko, TURN provider) — report to those vendors directly.
- Third-party open-source libraries — report upstream first; we'll
  prioritise patching once upstream advisories land.
- Social engineering of Privixa staff or users.
- Physical attacks against user devices.
- Denial-of-service against public test infrastructure (and DoS in
  general, unless you can demonstrate an asymmetric amplification
  that affects production).

## Safe Harbor

We will not pursue civil or criminal action against researchers who:

1. Make a good-faith effort to avoid privacy violations, destruction of
   data, and interruption of service.
2. Report vulnerabilities promptly and do not disclose them publicly
   before a fix is available (or before 90 days, whichever is earlier).
3. Do not exploit the vulnerability beyond what is necessary to confirm
   its existence.
4. Comply with all applicable laws.

## Bug Bounty

We do not currently run a formal bug bounty program — a public program
(HackerOne or Intigriti) is planned **once the V1.1 wallet integration
ships to production**. In the interim, we offer ex-gratia rewards for
high-impact reports at our discretion. Suggested impact tiers (final
amount set case-by-case) :

| Severity        | Range (EUR) | Examples |
|-----------------|-------------|----------|
| Critical        | 5 000 – 15 000 | E2EE break (recover plaintext from a sealed envelope), wallet key extraction, server-side identity forge |
| High            | 1 000 – 5 000  | Cross-platform interop break with silent message loss, recovery file decryption from offline copy, MITM on TLS pinning |
| Medium          | 250 – 1 000    | Authenticated user impersonation in a group, sender-cert forgery without server compromise, push notification leak of metadata |
| Low / Informational | 0 – 250 | UI spoof, log leak of non-secret metadata, missing rate-limit on non-sensitive endpoint |

Out-of-scope for rewards (still appreciated as reports):
- Self-XSS, lack of HSTS preload on debug builds, missing security headers on
  documentation site, theoretical attacks without a working PoC.

## Hall of Fame

We publicly thank researchers who report valid issues, unless they
prefer to remain anonymous. Names appear on
https://privixa.app/security/hall-of-fame/ after the corresponding
fix has shipped and the advisory is public. Tell us in your report
whether you want to be credited and which handle to use.

## Disclosure terms

Privixa's policy follows the structure of the
[disclose.io Core Terms](https://github.com/disclose/dioterms) — see
SAFE HARBOR above. Researchers acting in good faith under these terms
should not need to fear legal reprisal from Privixa. Where the disclose.io
Core Terms and this document conflict, this document controls.

## Warrant Canary

Privixa publishes a daily signed warrant canary at `GET /canary` (Ed25519
signature against the server-signing pubkey already pinned in client
builds). Clients display a transparency banner when the canary expires
(> 7 days stale). See [`docs/audit/WARRANT_CANARY.md`](docs/audit/WARRANT_CANARY.md)
for the operator protocol and verification pseudocode.

A stalled canary IS a security signal — treat it as you would a Snowden-style
silent warning of compromise.

## Public Audits & References

Internal audit findings live in [`docs/audit/`](docs/audit/). Findings
that affect end-user security are tracked in
[`docs/audit/PHASE1-stop-the-bleeding.md`](docs/audit/PHASE1-stop-the-bleeding.md)
and [`docs/audit/PHASE5-ops-resilience.md`](docs/audit/PHASE5-ops-resilience.md).

Library replacement audit (audited open-source vs hand-rolled crypto
ratio) : [`docs/audit/LIB_REPLACEMENT_SCAN_2026-05.md`](docs/audit/LIB_REPLACEMENT_SCAN_2026-05.md).

Third-party penetration test reports will be published in
`docs/audit/external/` once available. A Trail of Bits audit is planned
pre-V1.1-production-launch.
