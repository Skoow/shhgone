package share

import (
	"context"
	"errors"
	"testing"
)

// ctxReader : lecture refusée dès l'annulation, entre deux tranches.
func TestCtxReader(t *testing.T) {
	ctx, cancel := context.WithCancelCause(context.Background())
	r := ctxReader{ctx: ctx, r: zeroReader{}}
	b := make([]byte, 10)
	if n, err := r.Read(b); n != 10 || err != nil {
		t.Fatal(n, err)
	}
	cancel(ErrRevoked)
	if n, err := r.Read(b); n != 0 || !errors.Is(err, ErrRevoked) {
		t.Fatal(n, err)
	}
}

type zeroReader struct{}

func (zeroReader) Read(p []byte) (int, error) { clear(p); return len(p), nil }
