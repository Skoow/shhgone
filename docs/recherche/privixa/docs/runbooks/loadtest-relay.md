# Relay load test runbook

Audit P5-026 — how to exercise the relay's connection-handling under
10k concurrent WebSocket clients before the production launch. The
k6 script lives at `server/loadtest/relay_10k.js` ; this runbook
covers the operator-facing pre-flight, execution, and post-mortem
steps.

## Why 10k

10k concurrent connections is the 99th-percentile target for the
launch window (organic launch + press), well above the 1k-3k
expected on day 1. We don't load-test beyond 10k because :
- The relay's per-conn write goroutine model linearly scales until
  the OS hits FD exhaustion (typically 65k on Linux, raisable to 1M).
- Beyond 10k VUs from a single k6 runner, network bottleneck on the
  runner host dominates over actual relay behaviour.
- A distributed multi-runner k6 setup is V1.1+ work.

## Pre-flight (10 min)

1. **Provision a staging relay** with realistic Postgres pool
   sizing (cf. `postgres-tuning.md`). Use the same instance type
   as production.

2. **Disable the per-IP cap** for the duration of the test :
   ```bash
   export PRIVIXA_MAX_CONN_PER_IP=999999
   ```
   The default 100 / IP cap would eat the k6 runner traffic — all
   10k VUs share the runner's IP. Re-enable immediately after.

3. **Issue a single loadtest bearer token** :
   ```bash
   # On the staging server :
   export PRIVIXA_LOADTEST_BEARER=$(openssl rand -hex 32)
   ```
   The k6 script presents this token to bypass the full OPAQUE auth
   path. This is a **temporary backdoor** — never deploy a server
   with this env set to production. Rotate AND unset immediately
   after the test.

4. **Raise the runner's FD limit** :
   ```bash
   ulimit -n 65535
   ```
   k6 opens one FD per VU + sockets. The default 1024 will cap you
   at ~900 VUs.

5. **Pre-create the staging contact graph** : the test sends
   messages to peer-{vuId+1}. If those peer accounts don't exist,
   the relay will route to /dev/null and the RTT measurement is
   meaningless. Run :
   ```bash
   ./scripts/staging/seed-loadtest-peers.sh 10000
   ```
   (Script not yet shipped — manual seeding via SQL works for V1.0.)

## Execution (8 min — 2 ramp-up + 5 plateau + 1 ramp-down)

```bash
PRIVIXA_RELAY=wss://staging.privixa.app/ws \
PRIVIXA_LOADTEST_TOKEN="<token-from-pre-flight-step-3>" \
k6 run server/loadtest/relay_10k.js
```

Watch the relay's Prometheus dashboard live :
- `privixa_ws_open_connections` should climb to 10k linearly.
- `privixa_db_pool_open_conns` should plateau well below
  `PRIVIXA_PG_MAX_CONNS` (typical sizing : 50 conns for the relay,
  loadtest peaks at ~30).
- `privixa_push_drop_total` MUST stay at 0 — any drops mean the
  push worker pool is saturating.

Watch the k6 output too. The PASS line at the end of the run looks
like :

```
✓ ws_connecting_ms ... p(95)=1247ms < 2000ms
✓ message_rtt_ms ... p(99)=312ms < 500ms
✓ ws_errors ... count=3 < 50
✓ unexpected_close ... count=0 < 10
```

If any threshold fails, the run exits non-zero ; investigate before
the launch.

## Post-mortem (5 min)

1. **Unset the loadtest bearer** :
   ```bash
   unset PRIVIXA_LOADTEST_BEARER
   # And rotate it on disk if it was persisted in any env file.
   ```

2. **Re-enable the per-IP cap** :
   ```bash
   export PRIVIXA_MAX_CONN_PER_IP=100  # or whatever you had before
   ```

3. **Snapshot the Grafana dashboard** to `docs/runbooks/loadtest-results/<date>.png`
   for the launch readiness review.

4. **Update this runbook** if you found a sharp edge that the
   pre-flight checklist missed.

## What this runbook does NOT cover

- **Group fan-out load** — V1.1+. Adding M VUs in groups of N, all
  posting at once, exercises the broadcast path which is structurally
  different from 1:1.
- **Media upload load** — separate k6 script with different VU model
  (low concurrency, high bandwidth). Future runbook.
- **Distributed runner** — multi-host k6 needs a coordinator. V1.1
  if we ever want to push beyond 10k from a single test.
- **Realistic geographic distribution** — all VUs hit from the runner's
  region. Geo-replicated relay (V2.0) needs k6 instances per region.

## Cross-references

- Source : `server/loadtest/relay_10k.js`
- Related runbook : `docs/runbooks/postgres-tuning.md` (size the pool
  before running the load test ; an under-sized pool surfaces as
  artificially capped relay throughput).
- Pre-launch checklist : "Performance baseline established — 10k WS
  sustained for 5 min on staging".
