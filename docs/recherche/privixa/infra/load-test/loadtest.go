// Privixa load-test harness.
//
// Self-contained, single-file Go program that drives synthetic load
// against a Privixa relay over WebSocket. See README.md in this
// directory for usage.
//
// Safety guards:
//   - Refuses to run unless PRIVIXA_LOADTEST=true is set.
//   - Refuses to target hosts whose name contains "prod" / "production"
//     / "privixa.app" / "privixa.com" unless PRIVIXA_LOADTEST_PROD=true
//     is ALSO set (two interlocks).
//
// Dependencies:
//   - Standard library.
//   - github.com/gorilla/websocket (already a transitive dep of the
//     server, so no new module is needed).
//
// This file is intentionally NOT part of the server build. It lives
// under /infra/load-test so it can be compiled standalone with
//
//   PRIVIXA_LOADTEST=true go run ./infra/load-test
//
// when invoked from the repository root.

//go:build loadtest
// +build loadtest

package main

import (
	"crypto/tls"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"math/rand"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
)

// -----------------------------------------------------------------------------
// CLI flags
// -----------------------------------------------------------------------------

var (
	flagHost         = flag.String("host", "localhost:8080", "Relay host:port")
	flagTLS          = flag.Bool("tls", false, "Use wss:// instead of ws://")
	flagPath         = flag.String("path", "/ws", "WebSocket path")
	flagUsers        = flag.Int("users", 100, "Number of concurrent virtual users")
	flagRate         = flag.Float64("rate", 1.0, "Messages per second per user")
	flagDuration     = flag.Duration("duration", 30*time.Second, "Total test duration")
	flagWarmup       = flag.Duration("warmup", 5*time.Second, "Warm-up duration before measurement starts")
	flagMode         = flag.String("mode", "direct", "Test mode: direct | channel-fanout | idle")
	flagMetricsURL   = flag.String("metrics-url", "", "If set, scrape this URL for before/after deltas")
	flagMetricsToken = flag.String("metrics-token", "", "Bearer token for /metrics")
	flagInsecure     = flag.Bool("insecure", false, "Skip TLS verification (staging only)")
)

// -----------------------------------------------------------------------------
// Safety interlocks
// -----------------------------------------------------------------------------

// checkSafetyInterlocks aborts the program unless the operator has
// opted in via env vars. We deliberately bail BEFORE flag.Parse so a
// stray "go run ." cannot even reach the network. Returns nil on
// success, otherwise the program exits.
func checkSafetyInterlocks() error {
	if os.Getenv("PRIVIXA_LOADTEST") != "true" {
		return fmt.Errorf("refusing to run: set PRIVIXA_LOADTEST=true to opt in")
	}
	return nil
}

// checkTarget verifies the target host doesn't look like production
// unless a second env var explicitly authorises it.
func checkTarget(host string) error {
	lower := strings.ToLower(host)
	prodMarkers := []string{"prod", "production", "privixa.app", "privixa.com", "privixa.io"}
	for _, m := range prodMarkers {
		if strings.Contains(lower, m) {
			if os.Getenv("PRIVIXA_LOADTEST_PROD") != "true" {
				return fmt.Errorf("refusing to target %q (looks like production); set PRIVIXA_LOADTEST_PROD=true to override", host)
			}
		}
	}
	return nil
}

// -----------------------------------------------------------------------------
// Stats — concurrent-safe sample collection and percentile computation
// -----------------------------------------------------------------------------

type stats struct {
	mu       sync.Mutex
	samples  []time.Duration // round-trip latencies
	sent     atomic.Uint64
	echoed   atomic.Uint64
	errors   atomic.Uint64
	maxSlice int // reservoir cap
	rng      *rand.Rand
}

func newStats(maxSamples int) *stats {
	return &stats{
		samples:  make([]time.Duration, 0, maxSamples),
		maxSlice: maxSamples,
		// nolint:gosec // load-test only — non-cryptographic RNG is fine.
		rng: rand.New(rand.NewSource(time.Now().UnixNano())),
	}
}

// record stores a latency sample using reservoir sampling so we keep a
// uniformly-distributed subset of all observations regardless of total
// volume. This bounds memory to maxSlice samples even for runs that
// produce > 10^7 messages.
func (s *stats) record(d time.Duration) {
	s.echoed.Add(1)
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.samples) < s.maxSlice {
		s.samples = append(s.samples, d)
		return
	}
	// Reservoir: pick a random slot to evict with probability
	// maxSlice / totalSeen. We approximate totalSeen as echoed.Load()
	// (already includes this observation).
	seen := s.echoed.Load()
	idx := s.rng.Int63n(int64(seen))
	if idx < int64(s.maxSlice) {
		s.samples[idx] = d
	}
}

// percentiles returns p50, p95, p99 over the current sample buffer.
func (s *stats) percentiles() (p50, p95, p99 time.Duration) {
	s.mu.Lock()
	snap := make([]time.Duration, len(s.samples))
	copy(snap, s.samples)
	s.mu.Unlock()
	if len(snap) == 0 {
		return 0, 0, 0
	}
	sort.Slice(snap, func(i, j int) bool { return snap[i] < snap[j] })
	q := func(p float64) time.Duration {
		idx := int(float64(len(snap)-1) * p)
		return snap[idx]
	}
	return q(0.50), q(0.95), q(0.99)
}

// -----------------------------------------------------------------------------
// Envelope shape (mirrors server/internal/model)
// -----------------------------------------------------------------------------
//
// We deliberately do NOT import server/internal/model because (a) the
// load-test must build standalone, and (b) tying the harness to internal
// types couples it to server refactors. The few fields we touch are
// stable wire protocol.

type envelope struct {
	Type        string `json:"type"`
	From        string `json:"from,omitempty"`
	To          string `json:"to,omitempty"`
	Body        string `json:"body,omitempty"`
	MessageID   string `json:"message_id,omitempty"`
	Timestamp   int64  `json:"timestamp,omitempty"`
	LoadtestTag string `json:"loadtest_tag,omitempty"` // marks synthetic traffic
}

// -----------------------------------------------------------------------------
// Virtual user
// -----------------------------------------------------------------------------

// runUser opens one WS connection, sends messages at the configured
// rate, and records echo round-trip latencies. It returns when ctx
// (delivered via the done channel) is closed.
func runUser(id int, target url.URL, ratePerSec float64, done <-chan struct{}, st *stats, mode string) {
	dialer := *websocket.DefaultDialer
	dialer.HandshakeTimeout = 10 * time.Second
	if *flagInsecure {
		dialer.TLSClientConfig = &tls.Config{InsecureSkipVerify: true} //nolint:gosec
	}

	conn, _, err := dialer.Dial(target.String(), http.Header{
		"X-Loadtest": []string{"true"},
	})
	if err != nil {
		st.errors.Add(1)
		log.Printf("[user %d] dial error: %v", id, err)
		return
	}
	defer conn.Close()

	username := fmt.Sprintf("loadtest-%08x", rand.Uint32()) //nolint:gosec

	// pendingSends tracks in-flight messages by ID so the reader can
	// match echoes to send-times for latency measurement.
	pendingMu := sync.Mutex{}
	pending := make(map[string]time.Time)

	// Reader goroutine.
	go func() {
		for {
			_, raw, err := conn.ReadMessage()
			if err != nil {
				return
			}
			var env envelope
			if err := json.Unmarshal(raw, &env); err != nil {
				continue
			}
			if env.MessageID == "" {
				continue
			}
			pendingMu.Lock()
			t0, ok := pending[env.MessageID]
			delete(pending, env.MessageID)
			pendingMu.Unlock()
			if ok {
				st.record(time.Since(t0))
			}
		}
	}()

	// Send loop.
	if mode == "idle" || ratePerSec <= 0 {
		<-done
		return
	}
	interval := time.Duration(float64(time.Second) / ratePerSec)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		select {
		case <-done:
			return
		case <-ticker.C:
			msgID := fmt.Sprintf("%s-%d", username, time.Now().UnixNano())
			env := envelope{
				Type:        "loadtest_ping",
				From:        username,
				To:          username, // self-echo: relay's debug/echo path
				MessageID:   msgID,
				Timestamp:   time.Now().UnixMilli(),
				LoadtestTag: "PRIVIXA_LOADTEST",
				Body:        "x", // 1-byte payload; size sweep is a future flag
			}
			payload, err := json.Marshal(&env)
			if err != nil {
				st.errors.Add(1)
				continue
			}
			pendingMu.Lock()
			pending[msgID] = time.Now()
			pendingMu.Unlock()

			conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if err := conn.WriteMessage(websocket.TextMessage, payload); err != nil {
				st.errors.Add(1)
				return
			}
			st.sent.Add(1)
		}
	}
}

// -----------------------------------------------------------------------------
// Metrics scrape (delta before / after the run)
// -----------------------------------------------------------------------------

func scrapeMetrics(rawURL, token string) (string, error) {
	if rawURL == "" {
		return "", nil
	}
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return "", err
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	client := &http.Client{
		Timeout: 10 * time.Second,
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{InsecureSkipVerify: *flagInsecure}, //nolint:gosec
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return "", err
	}
	return string(body), nil
}

// extract grabs the value of a named (label-less) metric from a
// Prometheus text-format payload. Returns 0 on miss.
func extract(payload, name string) float64 {
	for _, line := range strings.Split(payload, "\n") {
		if strings.HasPrefix(line, "#") || line == "" {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		// Strip labels: foo_total{k="v"} -> foo_total
		base := fields[0]
		if i := strings.IndexByte(base, '{'); i >= 0 {
			base = base[:i]
		}
		if base != name {
			continue
		}
		var v float64
		_, _ = fmt.Sscanf(fields[1], "%f", &v)
		return v
	}
	return 0
}

// -----------------------------------------------------------------------------
// Main
// -----------------------------------------------------------------------------

func main() {
	// Safety interlock #1 — env var.
	if err := checkSafetyInterlocks(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	flag.Parse()
	// Safety interlock #2 — target host.
	if err := checkTarget(*flagHost); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}

	scheme := "ws"
	if *flagTLS {
		scheme = "wss"
	}
	target := url.URL{Scheme: scheme, Host: *flagHost, Path: *flagPath}
	log.Printf("target=%s users=%d rate=%.2f/s duration=%s mode=%s",
		target.String(), *flagUsers, *flagRate, *flagDuration, *flagMode)

	// Pre-scrape metrics for delta computation.
	beforeMetrics, err := scrapeMetrics(*flagMetricsURL, *flagMetricsToken)
	if err != nil {
		log.Printf("metrics scrape (before) failed: %v (continuing)", err)
	}

	// Sample-buffer sized so we can hold 1 minute @ 1k msg/s ×
	// safety factor without growing.
	st := newStats(100_000)
	done := make(chan struct{})
	var wg sync.WaitGroup

	// Spawn virtual users staggered across the warmup window so we
	// don't dial-storm the server.
	stagger := time.Duration(0)
	if *flagUsers > 0 {
		stagger = *flagWarmup / time.Duration(*flagUsers)
	}
	if stagger < time.Microsecond {
		stagger = time.Microsecond
	}
	startedAt := time.Now()
	for i := 0; i < *flagUsers; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			runUser(id, target, *flagRate, done, st, *flagMode)
		}(i)
		time.Sleep(stagger)
	}
	log.Printf("all %d users dialed (took %s); steady-state for %s",
		*flagUsers, time.Since(startedAt), *flagDuration)

	// Steady-state measurement window.
	time.Sleep(*flagDuration)
	close(done)
	wg.Wait()

	afterMetrics, err := scrapeMetrics(*flagMetricsURL, *flagMetricsToken)
	if err != nil {
		log.Printf("metrics scrape (after) failed: %v", err)
	}

	// Report.
	sent := st.sent.Load()
	echoed := st.echoed.Load()
	errs := st.errors.Load()
	p50, p95, p99 := st.percentiles()
	throughput := float64(sent) / flagDuration.Seconds()

	fmt.Println("=== Privixa load-test report ===")
	fmt.Printf("duration              : %s\n", *flagDuration)
	fmt.Printf("virtual users         : %d\n", *flagUsers)
	fmt.Printf("total messages sent   : %d\n", sent)
	fmt.Printf("total messages echoed : %d\n", echoed)
	fmt.Printf("errors                : %d\n", errs)
	fmt.Printf("latency p50           : %s\n", p50)
	fmt.Printf("latency p95           : %s\n", p95)
	fmt.Printf("latency p99           : %s\n", p99)
	fmt.Printf("throughput            : %.1f msg/s\n", throughput)

	if beforeMetrics != "" && afterMetrics != "" {
		fmt.Println("--- server metrics delta ---")
		for _, name := range []string{
			"privixa_ws_connections_total",
			"privixa_ws_envelopes_in_total",
			"privixa_ws_envelopes_out_total",
			"privixa_ws_client_queue_drops_total",
			"privixa_ws_global_fifo_drops_total",
		} {
			delta := extract(afterMetrics, name) - extract(beforeMetrics, name)
			fmt.Printf("%-44s : %+.0f\n", name, delta)
		}
	}

	// CI-friendly exit codes.
	if sent > 0 && float64(errs)/float64(sent) > 0.01 {
		log.Printf("FAIL: error ratio %.2f%% > 1%%", 100*float64(errs)/float64(sent))
		os.Exit(1)
	}
	if p99 > time.Second {
		log.Printf("FAIL: p99 %s > 1s SLO", p99)
		os.Exit(1)
	}
	if sent > 0 && float64(echoed)/float64(sent) < 0.99 {
		log.Printf("FAIL: echo ratio %.2f%% < 99%%", 100*float64(echoed)/float64(sent))
		os.Exit(1)
	}
}
