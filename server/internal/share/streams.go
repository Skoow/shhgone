package share

import (
	"context"
	"io"
	"strconv"

	"github.com/skoow/shhdrop/server/internal/segments"
)

// Streams, ErrRevoked : flux de segments qu'on peut couper (segments/streams.go).
type Streams = segments.Streams

var ErrRevoked = segments.ErrRevoked

// ShareKey : clé de révocation d'une ouverture de partage.
func ShareKey(id string, openN int) string { return "s:" + id + ":" + strconv.Itoa(openN) }

// ctxReader refuse toute lecture dès que ctx est annulé : la copie d'un segment vers la
// réponse s'arrête à la tranche suivante (io.Copy lit par 32 Kio).
type ctxReader struct {
	ctx context.Context
	r   io.Reader
}

func (c ctxReader) Read(p []byte) (int, error) {
	if c.ctx.Err() != nil {
		return 0, context.Cause(c.ctx)
	}
	return c.r.Read(p)
}
