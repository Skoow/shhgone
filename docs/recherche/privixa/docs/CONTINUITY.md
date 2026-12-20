# Continuity plan — bus factor mitigation

> If the founder is unreachable for 2 days, 2 weeks, or 2 months, can
> Privixa keep running ? This document answers that question for each
> of those time windows. It is the single artefact a successor /
> co-founder / acquirer would need on day 1.

The bus factor of Privixa today is **1**. This is a known risk and an
explicit choice — see "Posture" at the bottom for why. The mitigations
below trade off cost vs. resilience without forcing premature hiring.

---

## What needs to keep working

1. **The relay server** : if it dies, all messaging stops within minutes.
2. **Postgres** : if it dies, message metadata + friend graph are lost.
3. **Push notifications (APNS)** : if the cert expires, all background
   message delivery breaks silently.
4. **TLS certificate on the relay** : expiry = full outage.
5. **App Store presence** : the app must stay listed (no removal for
   policy / metadata issues).
6. **DNS** : if the domain expires, the relay endpoint disappears.
7. **Wallet vendor uptime** : BDK Esplora backends + Breez Greenlight
   node. If both go down at once, wallet UX breaks (messaging unaffected).

For each of the above, the failure mode AND the recovery procedure are
documented in [`runbooks/`](runbooks/). If a runbook is missing for an
item above, **stop reading and write it before doing anything else**.

---

## Window 1 — Founder unreachable < 48 h

**Acceptable risk** : yes. Privixa is designed to operate without daily
human intervention for short windows.

What still works automatically :
- Relay server (auto-restart on systemd / orchestrator).
- Postgres (continuous online; backups run nightly via
  `scripts/backup-postgres.sh`).
- Push notifications (APNS cert is valid for the cert lifetime, not for
  founder presence).
- TLS cert (Let's Encrypt or equivalent must be on auto-renewal).
- DNS (registrar must be on auto-renewal AND payment method must NOT
  expire in the next 30 days).

What is at risk during a 48 h window :
- Incident response (e.g. relay crash that auto-restart doesn't fix).
- New CVE disclosure in a deployed dep that needs an emergency bump.
- Press inquiry / App Store review board response.

**Mitigation today** : nothing extra. The dependencies above are all
either auto-renewing or designed to weather a 2-day outage of human
attention without losing data.

---

## Window 2 — Founder unreachable 1-4 weeks

**Acceptable risk** : partial. Most things keep working but no new
problem can be fixed.

Probable failures in this window :
- APNS cert renewal if it falls inside the window (Apple sends
  reminders at T-30 / T-7).
- Domain renewal if auto-pay fails (e.g. card expired).
- A new vuln in libsignal / pgx / x/crypto going unpatched.
- A regression introduced by a Dependabot PR that wasn't reviewed.

**Mitigation to put in place NOW** :

1. **Designate a delegate** with read access to :
   * GitHub repo `Skoow/Privixa` (Maintain role or higher).
   * Apple Developer team (App Manager role).
   * Google Play Console (Admin role).
   * DNS registrar account.
   * Server SSH access (their public key in `authorized_keys`).
   * Postgres backup decryption key (the age private key for
     `scripts/backup-postgres.sh`).
   The delegate's name, email, PGP fingerprint, and "what they can do"
   live in a sealed envelope in your jurisdiction (not in this repo).

2. **Standing instructions for the delegate** :
   * Merge Dependabot PRs only after reading
     `docs/DEPENDENCIES_MAINTENANCE.md` cadence column. Anything in the
     `immediate` tier may be auto-merged ; anything else, leave for
     review.
   * If the relay goes down, run `runbooks/relay-down.md`.
   * Do NOT publish app updates without explicit founder go-ahead.

3. **Monthly self-test** : forward your inbox to a backup email account
   you can access from another device — so a stolen / locked primary
   device doesn't sever you from your own infrastructure.

---

## Window 3 — Founder unreachable / out > 1 month

**Acceptable risk** : low. Privixa can keep running technically, but
business continuity erodes : App Store metadata may go stale, no
roadmap progress, partner contracts go untended.

What MUST exist before extended absence :

1. **A signed power-of-attorney** in the founder's jurisdiction
   identifying who can :
   * Approve App Store / Play Store submissions.
   * Sign / renew the corporate entity.
   * Access the corporate bank account for renewals.
   * Communicate with regulators (ANSSI, CNIL).

2. **A "go-dark playbook"** describing the minimum to keep the service
   alive for 90 days without code changes :
   * Lock the repo to read-only for non-delegates.
   * Disable the Beta TestFlight feed (no new bugs slip in).
   * Reduce Dependabot to `immediate`-only auto-merges.
   * Standing Slack / email response template : "Privixa is under
     restricted maintenance ; security@ remains monitored ; non-urgent
     inquiries paused".

3. **A successor reading list** — start with :
   * This file.
   * [`audit/MASTER.md`](audit/MASTER.md).
   * [`../README.md`](../README.md).
   * [`../ROADMAP.md`](../ROADMAP.md).
   * [`DEPENDENCIES_MAINTENANCE.md`](DEPENDENCIES_MAINTENANCE.md).
   * [`audit/CRYPTO_PRIMITIVES_MAP.md`](audit/CRYPTO_PRIMITIVES_MAP.md).
   * [`audit/THREAT_MODEL.md`](audit/THREAT_MODEL.md).

---

## Window 4 — Founder permanently out (incapacity / decease)

This is governed by corporate law in the registered jurisdiction, not
by this document. The successor will inherit :

* The repo (`Skoow/Privixa`) via GitHub's account inactive / digital
  legacy process.
* The Apple Developer + Google Play Console entitlements via the
  corporate entity's continuation.
* The Postgres data and the relay infrastructure via the registered
  hosting account.
* The domain registration via the registrar's bereavement process.

If the corporate entity itself dissolves, the only thing that survives
is the open-source repo (Apache-2.0). At that point, any party may
fork and run their own relay.

**Estate / will instructions must reference** :
* This file by path : `docs/CONTINUITY.md`.
* The sealed envelope holding the delegate's credentials.
* The PGP private key location (offline storage, not on a device).

---

## Posture statement

The bus factor is 1 by design for V1.0. Adding a co-founder pre-launch
would slow shipping more than it would reduce risk : Privixa's core
codebase is small enough to be audited end-to-end by one person, and
that auditability is itself part of the privacy promise.

Post-launch (V1.1+), the calculus changes :
* TestFlight feedback channels create a real-time obligation.
* Bug bounty / security@ inbox becomes legally meaningful.
* App Store policy changes can land at any time and need response.

The plan is to bring in a co-maintainer (paid or equity-aligned) within
60 days of TestFlight opening. Until then, the windows above are the
contingency.

---

## Checklist — does the delegate setup actually exist ?

- [ ] Delegate identified, contacted, briefed.
- [ ] Delegate has GitHub Maintain access to `Skoow/Privixa`.
- [ ] Delegate has Apple Developer App Manager role.
- [ ] Delegate has Google Play Console Admin role.
- [ ] Delegate has DNS registrar access.
- [ ] Delegate has SSH access to the relay host.
- [ ] Delegate holds the backup-decryption age private key (sealed).
- [ ] Sealed envelope content reviewed against this checklist last
      quarter.
- [ ] Power-of-attorney signed and notarised.
- [ ] Successor reading list (above) actually exists and is current.
- [ ] Estate / will references this document by path.

If any box is unticked, write down the date when it will be ticked.

Last review : 2026-05-31 (created).
