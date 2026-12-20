# Privixa load-test harness

A self-contained Go program that drives synthetic WebSocket load against
a Privixa relay (typically a **staging** instance — see safety notes
below).

## What it measures

- **Concurrency:** N WebSocket clients held open simultaneously.
- **Throughput:** each client sends a configurable
  messages-per-second rate.
- **Latency:** per-message round-trip (echo) p50 / p95 / p99.
- **Server-side capacity:** the harness optionally scrapes the
  relay's `/metrics` endpoint during the run and prints the deltas
  for `privixa_ws_connections_active`,
  `privixa_ws_envelopes_in_total`, and
  `privixa_ws_global_fifo_drops_total`.

## Safety: opt-in only

The binary refuses to run unless the environment variable
`PRIVIXA_LOADTEST=true` is set. This is a deliberate guard against
someone accidentally pointing the harness at production by running
`go run .` in this directory.

Additionally, the default target host is `localhost:8080` — you must
explicitly pass `-host` to hit anything else, and the program will
**refuse to connect to any host containing `prod`, `production`, or
the registered production domain** unless `PRIVIXA_LOADTEST_PROD=true`
is also set (two interlocks).

## Running a baseline

```bash
export PRIVIXA_LOADTEST=true

# 10 K concurrent users, 1 msg/s each, 60 second run
go run ./infra/load-test \
    -host staging.privixa.example:443 \
    -tls \
    -users 10000 \
    -rate 1 \
    -duration 60s

# 1 K msg/s aggregate throughput (100 users × 10 msg/s)
go run ./infra/load-test \
    -host staging.privixa.example:443 \
    -tls \
    -users 100 \
    -rate 10 \
    -duration 60s

# Channel fan-out: 1 post → 100 K subscribers
go run ./infra/load-test \
    -host staging.privixa.example:443 \
    -tls \
    -users 100000 \
    -mode channel-fanout \
    -duration 120s
```

## Target benchmarks (production SLO)

| Scenario | Target | Alert threshold |
|----------|--------|-----------------|
| 10 K concurrent users (sustained) | p99 ≤ 250 ms | p99 > 500 ms |
| 1 K msg/s aggregate throughput | 0 server FIFO drops | > 0.1 drops/s |
| Channel fan-out 1 → 100 K subscribers | complete in ≤ 60 s | > 120 s |
| Memory footprint per WS connection | ≤ 25 KiB | > 50 KiB |

Source these alerts from the metrics added in
`server/internal/metrics/metrics.go` (`privixa_ws_global_fifo_drops_total`,
`privixa_channel_fanout_latency_seconds`, `privixa_messages_routed_total`).

## Flags

| Flag | Default | Meaning |
|------|---------|---------|
| `-host` | `localhost:8080` | Relay host:port. |
| `-tls` | `false` | Use `wss://` instead of `ws://`. |
| `-path` | `/ws` | WebSocket path. |
| `-users` | `100` | Number of concurrent virtual users. |
| `-rate` | `1.0` | Messages per second per user. |
| `-duration` | `30s` | Total test duration. |
| `-warmup` | `5s` | Ramp-up time before measurement starts. |
| `-mode` | `direct` | One of `direct`, `channel-fanout`, `idle`. |
| `-metrics-url` | `""` | If set, scrape this URL before + after for deltas. |
| `-metrics-token` | `""` | Bearer token for `/metrics` (matches `PRIVIXA_METRICS_TOKEN`). |

## Interpreting the report

The program prints a final summary:

```
=== Privixa load-test report ===
duration              : 60s
virtual users         : 10000
total messages sent   : 600234
total messages echoed : 600191
errors                : 43
latency p50           : 38 ms
latency p95           : 112 ms
latency p99           : 246 ms
throughput            : 10003.6 msg/s
```

A healthy run has:
- `errors / sent` < 0.1 %
- `p99` under the SLO from the table above
- `messages_echoed ≈ messages_sent` (≤ 0.5 % loss).

## CI integration (future)

The harness exits non-zero if any of these are true:
- `errors / sent` > 1 %
- p99 latency > 1 second
- `messages_echoed / messages_sent` < 99 %

So it can be wired into the staging-deploy pipeline as a smoke test.
We have intentionally NOT done that wiring yet — see Production-launch
checklist.

## Architecture notes

- **stdlib + `gorilla/websocket` only.** No metrics/test/HDR-histogram
  dependencies — the harness implements its own p50/p95/p99 via a
  reservoir of samples (good enough for ≤ 1 M points; explicit
  sampling above that).
- **Each virtual user is one goroutine** with one WS connection. Go's
  scheduler handles 10 K goroutines trivially; we have tested up to
  50 K in a single process before exhausting ephemeral ports.
- **No registration / no real keys.** The harness uses synthetic
  `loadtest-<uuid>` usernames and dummy ed25519 keys generated at
  start. The relay's registration logic accepts these; **never point
  at production** because they pollute the username space.
