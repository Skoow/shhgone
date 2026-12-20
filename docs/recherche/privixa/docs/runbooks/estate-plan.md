# Privixa estate / continuity plan

> Bus factor = 1 is the single largest non-technical risk to the
> project. This document captures what happens to Privixa if the
> founder is incapacitated (hospitalised, detained, deceased,
> coerced into silence). Read by : the founder, the trusted
> cosigner (one person), and the project's lawyer.

## What this is NOT

- NOT a transfer of control or beneficial ownership
- NOT a workaround for warrant canary obligations
- NOT a "dead man's switch" that publishes secrets if the founder
  goes dark — that would be a coercion lever against the founder
- NOT a public document

It IS a written instruction set so the project doesn't die silently
when the founder is unreachable, and so users get a truthful signal
about what happened.

## Identified single points of failure (founder-side)

1. **Apple Developer account** — re-signing the iOS app requires this
   account. Loss = no future releases.
2. **GitHub `prod` branch** push access — sole committer.
3. **Domain registrar** (api.privixa.app) — relay routing.
4. **Cloud account holding production VM + Postgres**.
5. **age recovery file backup private key** — see
   `postgres-backup-restore.md` (3-copy redundant storage already
   covers this ; relisted for completeness).
6. **Canary statement signing key** — same as
   `PRIVIXA_SERVER_SIGN_KEY` ; rotation procedure documented in
   `key-rotation.md`.

## Procedures by scenario

### A — Founder unreachable < 14 days

- Trusted cosigner does NOTHING. The canary will go stale (7d) but
  not yet hard-expire (30d). Users will see the warning ; this is
  the truthful signal that "operator is not currently signing".
- Cosigner monitors public PGP-signed status page (TBD) for
  founder updates.

### B — Founder unreachable 14-29 days

- Cosigner contacts the founder via PRE-AGREED secondary channels
  (lawyer, family, in-person check).
- If contact confirms founder is alive and intentionally silent (e.g.
  retreat, hospitalised but recovering) : continue waiting.
- If contact CANNOT be made AND there is reason to believe the
  founder is detained / coerced : escalate to scenario D.

### C — Founder unreachable ≥ 30 days, no coercion evidence

- Canary HARD-expires. iOS / Android clients refuse to connect.
- Cosigner publishes a signed statement (using founder's known PGP
  key only if cosigner holds it ; otherwise plain text) on the
  project's public-known canary URL stating :
  "Operator unreachable since DATE. Project is paused. Users should
  assume no future updates and DELETE their installs."
- Cosigner does NOT attempt to re-sign canary or release new builds.

### D — Detention / coercion suspected

- Cosigner does NOTHING that the coercing party would want done.
- DO NOT publish a "we're fine" statement.
- DO NOT re-sign the canary on the founder's behalf.
- The HARD-expired canary at 30d IS the truthful signal to users
  that something is wrong.

### E — Confirmed death

- Lawyer holds the inheritance instructions for the technical
  estate (domain, cloud accounts, code).
- Recommended : transfer signed-but-undelivered iOS app to an
  open-source non-profit (Privacy International, Tor Project) for
  archival ; do NOT continue silent operation under new ownership.

## Trusted cosigner profile

The trusted cosigner must :
- Be technically capable of reading these instructions
- Be willing to NOT take action under coercion
- Be reachable by lawyer / family
- Have NO access to production keys, signing keys, or secrets
  (the canary mechanism is the public safety net, not the cosigner)

The cosigner is informed verbally + has one printed copy of this
document. They do not hold any cryptographic material.

## What the cosigner DOES hold

- A printed copy of this document
- The lawyer's contact information
- The lawyer holds the inheritance instructions + the founder's
  known PGP public key (for verifying any post-incapacity statements)

## What the cosigner DOES NOT hold

- Apple Developer credentials
- GitHub credentials
- Cloud / hosting credentials
- Any cryptographic key
- age recovery file backup private key (separate 3-copy storage)

## Review cadence

- Every 6 months, founder confirms cosigner is still alive +
  willing to be the cosigner.
- Every 12 months, founder reviews this document with the lawyer
  for changes to legal jurisdiction / inheritance law.

## Last review

YYYY-MM-DD — placeholder. Founder to fill in at first agreed
review.

## Cross-references

- `docs/runbooks/postgres-backup-restore.md` (age key storage)
- `docs/runbooks/key-rotation.md` (server signing key rotation)
- `docs/audit/WARRANT_CANARY.md` (canary semantics)
