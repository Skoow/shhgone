# Runbook: Key Rotation

> Audit OR24 / P5-018. Covers app-signing, transport, push, and
> server-side cryptographic secrets. Rotate on a fixed schedule and
> immediately after any suspected compromise.

## Inventory

| Key                                 | Owner   | Lives in                          | Rotation cadence | Compromise blast radius                                            |
| ----------------------------------- | ------- | --------------------------------- | ---------------- | ------------------------------------------------------------------ |
| Apple distribution `.p12`           | Release | GH Secrets / KMS                  | 12 months / expiry | Cannot ship App Store updates until renewed.                       |
| Apple APNS auth key (`.p8`)         | Server  | GH Secrets / KMS                  | 12 months        | Push delivery to iOS halts; messages still work in-app.            |
| Android upload keystore             | Release | GH Secrets / KMS                  | Per Play policy  | Cannot ship Play Store updates with that key. **Do not lose.**     |
| FCM service account JSON            | Server  | GH Secrets / KMS                  | 12 months        | Push delivery to Android halts.                                    |
| TLS cert (relay endpoint)           | Ops     | Letsencrypt + host                | 60 days (auto)   | Clients refuse to connect (pinning) until rotated.                 |
| Cert pin hashes (`PRIVIXA_CERT_HASHES`) | Release | GH Secrets + app build           | With TLS cert    | New clients cannot connect; ship overlapping pins before rotation. |
| TURN shared secret                  | Server  | Server env                        | 30 days          | Anyone with the secret can mint TURN credentials (DoS bandwidth).  |
| `privixa_recovery.key`              | Server  | Host filesystem (encrypted) + KMS backup | Never (rotation = mass lockout) | Recovery flow attacker can derive old recovery salts.          |
| GHCR push token                     | CI      | GH Actions OIDC (preferred)       | Per-job          | Attacker can publish a poisoned image tag.                         |

## General rules

1. **Overlap before cutover.** New key live alongside old for at least
   one client release cycle.
2. **No long-lived secrets in plaintext.** Move every static credential to
   GH Secrets, KMS, or Vault. Plaintext only inside `.env` files that
   live exclusively on locked-down hosts.
3. **Audit who has access** after every rotation. Revoke old members.
4. **Document the rotation** in `docs/audit/DECISIONS.md` with the key ID
   and date.

## Apple `.p12` rotation

1. Generate new cert in Apple Developer portal, export `.p12` with a
   strong password.
2. Base64-encode: `base64 -i cert.p12 | pbcopy`.
3. Update `APPLE_CERTIFICATE_BASE64` and `APPLE_CERTIFICATE_PASSWORD`
   in GH Secrets. Old values keep working until you revoke.
4. Trigger an iOS CI run on a throwaway branch; confirm `xcodebuild
   archive` signs successfully.
5. Once a release ships with the new cert, revoke the old one.

## APNS `.p8` rotation

1. Create a new APNS auth key in Apple Developer portal (note the Key ID
   and Team ID).
2. Update server secrets: `APNS_KEY_ID`, `APNS_TEAM_ID`,
   `APNS_KEY_P8` (base64).
3. Roll the server (`docker compose up -d server`).
4. Watch `push_send_total{result="success",platform="ios"}` recover.
5. Revoke the old key after 24 h.

## Android keystore

**Do not rotate** without going through Play App Signing — once shipped,
the upload key can be replaced via Play console but the app-signing key
is held by Google and effectively permanent. See Play Console docs
before touching.

## FCM service account

1. Create new key in GCP IAM for the Privixa server service account.
2. Update `FCM_SERVICE_ACCOUNT_JSON` secret.
3. Roll the server.
4. Delete the old key in GCP after success is observed in metrics.

## TLS cert

Letsencrypt renews automatically. **Manual intervention** is needed when
the pin hash changes. Procedure:

1. Pre-publish the upcoming pin in client builds: append the new SPKI
   hash to `PRIVIXA_CERT_HASHES` env at build time. Ship that client
   release at least 14 days before the rotation date.
2. On rotation day, replace the cert on the host; clients with the
   pre-published pin keep working. Old clients without the new pin will
   fail until updated.
3. After 30 days with no error spike, remove the old hash from
   `PRIVIXA_CERT_HASHES`.

See `scripts/extract-cert-hash.sh` for the extraction helper.

## TURN secret

1. Generate: `openssl rand -base64 48`.
2. Update `TURN_SECRET` on the server and in the coturn config.
3. Reload coturn (`coturn -c config -r`).
4. Server mints new credentials on demand; existing call sessions
   continue until renegotiation.

## `privixa_recovery.key`

**Do not rotate routinely.** Rotating this key invalidates every existing
`RecoverySalt` and locks every user out. Only rotate after a confirmed
compromise; combine with a forced re-onboarding flow.

In a compromise scenario, see [`ci-compromise.md`](ci-compromise.md).

## Audit trail

After every rotation, append to `docs/audit/DECISIONS.md`:

```
YYYY-MM-DD — Rotated <KEY>. Old fingerprint <SHA256>. New fingerprint
<SHA256>. Reason: scheduled / compromise. Performed by @<handle>.
```
