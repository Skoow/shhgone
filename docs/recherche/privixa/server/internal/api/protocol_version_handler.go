package api

// protocol_version_handler.go — SemVer wire-protocol negotiation.
//
// Implements the `hello` / `hello_ack` handshake documented in
// docs/audit/PROTOCOL_VERSIONING.md.
//
// Flow (optional, opt-in):
//   1. Client opens WebSocket.
//   2. Server emits `register_challenge` (audit C-01, unchanged).
//   3. Client may send `hello { protocol_version_str: "1.0" }` as its first
//      frame BEFORE the usual pow_challenge / register pair.
//   4. Server validates the client SemVer against
//      MinCompatibleProtocolVersion. If incompatible, server emits an
//      `error { protocol_version_unsupported: ... }` envelope and closes
//      the connection. If compatible, server emits
//      `hello_ack { protocol_version_str: model.ProtocolVersion }` and
//      reads the next frame normally.
//   5. Client receiving `hello_ack` cross-checks the server SemVer against
//      its own MIN_COMPATIBLE_VERSION; on mismatch, client disconnects
//      gracefully and surfaces "your app version is too old, please
//      update" to the user.
//
// Backward compatibility:
//   • Pre-handshake clients (today's V1.0 launch fleet) skip the hello
//     frame entirely and go straight to pow_challenge → register; the
//     legacy integer `protocol_version` field gated by
//     handleWS.MinProtocolVersion remains the only enforcement path for
//     them. This preserves connectivity through the rollout window.
//   • Forward compat (server N talking to client N+1, or vice versa) is
//     handled by JSON encoders ignoring unknown fields — see
//     docs/audit/PROTOCOL_VERSIONING.md §"Forward compatibility".

import (
	"encoding/json"
	"strconv"
	"strings"
	"time"

	"github.com/gorilla/websocket"
	"github.com/skoow/privixa/server/internal/model"
)

// semVer is the parsed form of a "MAJOR.MINOR" or "MAJOR.MINOR.PATCH"
// version string. Missing components default to 0 so "1" parses as
// 1.0.0 and "1.2" as 1.2.0.
type semVer struct {
	Major int
	Minor int
	Patch int
}

// parseSemVer parses a "MAJOR[.MINOR[.PATCH]]" string. Components must be
// non-negative decimal integers. Any other form (extra components, empty
// segments, negative numbers, suffixes like "-rc1") returns ok=false.
//
// The strict shape is intentional: a malformed version on the wire must
// be treated as "incompatible" rather than silently masked into 0.0.0
// (which would compare as the lowest possible version and risk a quiet
// downgrade).
func parseSemVer(s string) (semVer, bool) {
	s = strings.TrimSpace(s)
	if s == "" {
		return semVer{}, false
	}
	parts := strings.Split(s, ".")
	if len(parts) == 0 || len(parts) > 3 {
		return semVer{}, false
	}
	out := semVer{}
	for i, p := range parts {
		if p == "" {
			return semVer{}, false
		}
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return semVer{}, false
		}
		switch i {
		case 0:
			out.Major = n
		case 1:
			out.Minor = n
		case 2:
			out.Patch = n
		}
	}
	return out, true
}

// lessThan reports whether a < b in SemVer ordering (major, then minor,
// then patch).
func (a semVer) lessThan(b semVer) bool {
	if a.Major != b.Major {
		return a.Major < b.Major
	}
	if a.Minor != b.Minor {
		return a.Minor < b.Minor
	}
	return a.Patch < b.Patch
}

// isProtocolCompatible reports whether a client advertising `clientVer`
// is accepted by a server running `minServerAccepts`.
//
// Compatibility rule (see PROTOCOL_VERSIONING.md):
//   - Server accepts any clientVer >= MinCompatibleProtocolVersion.
//   - There is no upper bound: a client at N+1 (newer than the server)
//     is still accepted; the server simply won't understand any new
//     envelope types the client may send, and forward compat on the
//     envelope-level keeps the session viable (unknown envelopes are
//     logged, not fatal).
//   - A malformed clientVer is treated as incompatible.
func isProtocolCompatible(clientVer, minServerAccepts string) bool {
	c, okC := parseSemVer(clientVer)
	if !okC {
		return false
	}
	m, okM := parseSemVer(minServerAccepts)
	if !okM {
		// Misconfigured server constant — fail closed.
		return false
	}
	return !c.lessThan(m)
}

// handleHelloRaw is invoked by handleWS when the very first client frame
// has Type == hello. It writes either `hello_ack` (compatible) or an
// `error { protocol_version_unsupported }` envelope (incompatible) back
// to `conn`, returning ok=true in the compatible case so the caller can
// proceed to read the next frame, or ok=false when the connection should
// be closed.
//
// The function never closes `conn` itself — that responsibility stays
// with handleWS so the existing defer-driven cleanup (register-challenge
// reclaim, etc.) remains correct.
func handleHelloRaw(conn *websocket.Conn, env *model.Envelope) (ok bool) {
	clientVer := env.ProtocolVersionStr
	if !isProtocolCompatible(clientVer, model.MinCompatibleProtocolVersion) {
		// Anti-tampering: emit a dedicated force_update envelope so iOS can
		// route through MessageRouter and present UpdateRequiredView (full-
		// screen, non-dismissable) rather than just a generic error toast.
		// The legacy "error: protocol_version_unsupported" envelope is still
		// sent for backward compatibility with pre-force_update clients.
		writeForceUpdate(conn, model.MinCompatibleProtocolVersion)
		writeHelloError(conn, clientVer)
		return false
	}
	writeHelloAck(conn)
	return true
}

// writeForceUpdate emits a TypeForceUpdate envelope carrying the lowest
// SemVer this server still accepts. iOS routes this through
// MessageRouter.handle()'s .forceUpdate branch which posts
// .forceUpdateRequired so the UI presents UpdateRequiredView modally.
// Best-effort: a failed write doesn't abort the connection close that
// follows in handleWS.
func writeForceUpdate(conn *websocket.Conn, minVersion string) {
	env := &model.Envelope{
		Type:           model.TypeForceUpdate,
		MinimumVersion: minVersion,
	}
	data, err := json.Marshal(env)
	if err != nil {
		return
	}
	conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	_ = conn.WriteMessage(websocket.TextMessage, data)
}

func writeHelloAck(conn *websocket.Conn) {
	ack := &model.Envelope{
		Type:               model.TypeHelloAck,
		ProtocolVersionStr: model.ProtocolVersion,
	}
	data, err := json.Marshal(ack)
	if err != nil {
		return
	}
	conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	_ = conn.WriteMessage(websocket.TextMessage, data)
}

func writeHelloError(conn *websocket.Conn, clientVer string) {
	// "code: msg" matches the shape produced by sendErrorRaw so existing
	// test helpers and client-side error parsers keep working.
	msg := "client protocol " + clientVer +
		" is incompatible with server (server speaks " + model.ProtocolVersion +
		", minimum " + model.MinCompatibleProtocolVersion + " required) — please update"
	sendErrorRaw(conn, "protocol_version_unsupported", msg)
}
