# Pre-Mac launch checklist

> What to nail down BEFORE the Mac arrives. Items below have external
> delays (Apple, government, hosting providers) that can't be parallelised
> with Mac arrival — start them now or the Mac sits idle.

Track every item: 🟦 not started · 🟨 in progress · ✅ done · ⛔ blocked.

---

## 1. Apple Developer enrollment

**Why first**: 24–72 h normally, weeks if Apple flags the entity. Every
other Apple-side step (App Store Connect, certs, push keys, iCloud
container, App Attest, TestFlight) is blocked on this.

- [ ] Apple ID with 2FA enabled (use a dedicated email, not personal)
- [ ] Apple Developer Program enrollment paid ($99/yr)
  - Individual: instant–24 h
  - Organisation: D-U-N-S number + 1–3 weeks
- [ ] Team ID written down (10-char alphanumeric) → `APPLE_TEAM_ID`
  secret in GitHub Actions
- [ ] Banking + tax info filled in App Store Connect (required to ship
  paid apps OR receive Apple-attributed deeplink revenue, even if app is
  free)

## 2. Export compliance — ERN / CCATS

**Why early**: classification can take 1–4 weeks at BIS. The first App
Store submission asks for it; without a number Apple holds the binary in
"waiting for review" indefinitely.

Privixa uses non-standard crypto (PQXDH ML-KEM-768, custom Double
Ratchet variant, OPAQUE RFC 9807, age v1, ChaCha20-Poly1305 over WebSocket).
That's BIS category 5D002 → mass-market → annual self-classification
(ENC) at minimum.

- [ ] Decide entity of record (you personally vs. SAS/SARL) — affects
  who files
- [ ] Apply for ECCN classification via SNAP-R
  (https://snapr.bis.doc.gov/) — submit BIS-748P
- [ ] File annual self-classification report (yearly, due Feb 1)
- [ ] Save the ERN / CCATS reference for the App Store form
- [ ] Add a `usesNonExemptEncryption` entry in `Info.plist` with the
  ECCN reference once received

## 3. Domain + DNS + TLS certificate

**Why early**: the SPKI hash of your prod cert MUST be baked into
`ios/Privixa/Core/Security/CertPinning.swift` BEFORE you ship. If you
discover this on the Mac you waste a build cycle.

- [ ] Register `privixa.app` (or your chosen domain) at a registrar that
  supports DNSSEC (Gandi, Porkbun, Cloudflare Registrar)
- [ ] Enable DNSSEC
- [ ] DNS provider (Cloudflare or Route 53) — set A/AAAA + CAA records
  - CAA: `0 issue "letsencrypt.org"` (or whichever ACME CA you'll use)
- [ ] Provision the prod TLS certificate (Let's Encrypt via Caddy /
  Traefik in front of the relay)
- [ ] Compute SPKI SHA-256 of the leaf cert + an intermediate, both
  pre-deployed to ease rotation:
  ```bash
  openssl s_client -connect api.privixa.app:443 -showcerts 2>/dev/null \
    | openssl x509 -noout -pubkey \
    | openssl pkey -pubin -outform DER \
    | openssl dgst -sha256 -binary | base64
  ```
- [ ] Add `PRIVIXA_CERT_HASHES` GitHub Actions secret
- [ ] Sub-domain for canary (`canary.privixa.app`) with the same pinning
  policy
- [ ] HSTS preload submission once HSTS header is live ≥ 90 days

## 4. APNs auth keys (TWO different ones — both required)

CallKit will silently fail if you only configure the alert key.

- [ ] Alert push: APNs auth key `.p8` from Apple Developer →
  Certificates / Identifiers / Keys → Keys → +. This is the modern
  token-based key (single key for all your apps, no expiry, no per-app
  cert).
  - Save the key ID + the team ID → server config:
    `PRIVIXA_APNS_KEY_ID`, `PRIVIXA_APNS_TEAM_ID`
  - Server env: `PRIVIXA_APNS_AUTH_KEY_PATH` pointing at the `.p8` file
- [ ] VoIP push: separate certificate-based `.p12`. APNs does NOT
  support token-based for VoIP. From Apple Developer →
  Certificates / Identifiers / Profiles → Certificates → + → Apple Push
  Services: VoIP. Generate CSR from a Mac (or skip until Mac arrives and
  set this up day 1).
  - Server env: `PRIVIXA_APNS_VOIP_CERT_PATH`,
    `PRIVIXA_APNS_VOIP_TOPIC` (your bundle ID + `.voip`)
- [ ] Topic for alert push: bundle ID exactly (`com.yourorg.privixa`)
- [ ] Topic for VoIP push: bundle ID + `.voip`
  (`com.yourorg.privixa.voip`)

## 5. App identifier + provisioning + capabilities

Done in Apple Developer Console BEFORE Xcode opens.

- [ ] Bundle ID registered (`com.yourorg.privixa`)
- [ ] Capabilities enabled on the App ID:
  - Push Notifications
  - Background Modes (VoIP, Audio, Background processing — needed for
    media upload that survives suspend)
  - iCloud (CloudKit + iCloud Drive)
  - Sign in with Apple (if you ever add it)
  - App Attest
  - Associated Domains (for universal links / lightning addresses)
- [ ] iCloud container created (`iCloud.com.yourorg.privixa`)
- [ ] Provisioning profile for Development + Distribution

## 6. Postgres production

- [ ] Provider chosen (Fly Postgres, Supabase, Railway, RDS, Neon)
- [ ] Database created with TLS-only enforced
- [ ] Run the 17 migrations on staging clone, time them, confirm clean
- [ ] `PRIVIXA_AT_REST_KEY` generated (32 bytes random) and stored in a
  secret manager (sops + age, AWS Secrets Manager, Vault); never in
  plain env file
- [ ] `PRIVIXA_AUDIT_LOG_KEY` generated (separate from at-rest key)
- [ ] `PRIVIXA_METRICS_TOKEN` generated for Prometheus scrape auth
- [ ] Daily `pg_dump` to an off-host S3-compat bucket with versioning +
  90-day lifecycle
- [ ] Test a restore drill — restore a dump to a scratch instance, run
  `VerifySchema`, send + receive a message E2E. Document time-to-restore.
- [ ] Connection-pool sizing (`PRIVIXA_PG_MAX_OPEN_CONNS`,
  `PRIVIXA_PG_MAX_IDLE_CONNS`) tuned for the host's `max_connections`
- [ ] `statement_timeout` confirmed via `SHOW statement_timeout` on a
  fresh pool connection (audit B4 ; default 30 s)

## 7. Server deployment target

- [ ] Host provider chosen (Hetzner, OVH Bare Metal, Fly Machines, EC2)
- [ ] Container registry (`ghcr.io/<owner>/privixa-server`)
- [ ] CI/CD pipeline can push to registry (PR check, no auto-deploy)
- [ ] Trusted-proxy CIDR list (`PRIVIXA_TRUSTED_PROXY_CIDRS`) configured
  for your LB / Caddy / Traefik
- [ ] `ALLOWED_ORIGINS` set for the future browser client (or left empty
  to fail-closed for browser clients in V1)
- [ ] `PRIVIXA_TLS_MIN_VERSION` left at 1.3 (default)
- [ ] Single-binary boot tested via `make build && ./privixa-server`
  with a real Postgres + real APNs sandbox key
- [ ] Health endpoints behind LB: `/health`, `/readyz`, `/livez`
- [ ] Prometheus scrape configured with auth header

## 8. App Store Connect metadata

You can fill most of this before the Mac arrives via the web console.

- [ ] App name, primary category (Social Networking), secondary (Finance)
- [ ] Subtitle (30 chars) drafted in en + fr (+ de/it/pt/es if shipping
  v1)
- [ ] Description drafted in same locales
- [ ] Promotional text (170 chars)
- [ ] Keywords (100 chars, comma-separated, no spaces after commas)
- [ ] Support URL (https://privixa.app/support — page must exist)
- [ ] Marketing URL (optional)
- [ ] Privacy policy URL (REQUIRED, page must exist)
- [ ] App Privacy nutrition labels filled (see Apple's questionnaire —
  Privixa "Data Not Collected" for most categories since E2EE)
- [ ] Age rating questionnaire completed
- [ ] App Review contact info (the on-call person + a number Apple can
  reach during review)
- [ ] Notes for review: explain duress PIN, why no demo account is
  possible (E2EE), how Apple reviewers can test (provide a test pair
  username pre-registered)

## 9. Legal + privacy

- [ ] Privacy policy hosted (template under `docs/legal/privacy.md` if
  it doesn't exist — write before submission)
- [ ] Terms of service hosted
- [ ] Warrant canary statement hosted at the canary URL with the first
  signed payload
- [ ] DMCA / abuse contact email + page
- [ ] GDPR Data Protection Officer if EU-targeting and >250 users (the
  DSAR flow is already coded — `TypeGDPRExport`)
- [ ] Apple App Store Review Guidelines compliance read-through —
  particularly 1.2 (user-generated content moderation), 5.1
  (privacy), 5.1.4 (kids — N/A here), and 4.1 (encryption).

## 10. Build / signing prep (last mile, requires Mac for actual signing)

Document for the day the Mac arrives.

- [ ] Xcode installed (latest stable; pin to a major.minor in
  `.xcode-version`)
- [ ] `xcodegen` installed (`brew install xcodegen`)
- [ ] Rust toolchain installed (libsignal-swift wrapper rebuild)
- [ ] `make build-ios` runs cleanly with `xcodegen generate`
- [ ] `.p12` distribution cert imported into Keychain
- [ ] APNs VoIP `.p12` generated + uploaded to server config
- [ ] Provisioning profile installed
- [ ] Bundle version + build number incremented in `project.yml`
- [ ] First TestFlight build uploaded → invite yourself + 1 friend as
  external testers

---

## Things to verify on the Mac, day 1

1. `make build-ios` succeeds (Swift compiles end-to-end including
   recent batches 1–6)
2. App boots in simulator without crashing on first launch
3. Onboarding → create identity → recovery export → restore on the same
   simulator → identity matches
4. Connect to the prod relay over real TLS → cert pinning passes
5. Send a text message to a test peer → delivered + ACK
6. Send a photo → metadata stripped, encrypted, uploaded, decrypted on
   the recipient (this is what batch 6 fixed — easy to verify)
7. Voice message → metadata stripped, sent
8. Wallet receive address → display QR
9. APNs push token registers + alert push from a server-side curl
   delivers as expected
10. CallKit incoming call rings with "Privixa contact" (not the real
    username — anti-leak from batch 2)
