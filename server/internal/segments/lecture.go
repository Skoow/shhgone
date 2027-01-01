package segments

import (
	"context"

	"github.com/skoow/shhdrop/server/internal/blob"
)

// Lecture : un segment lu en flux, coupé dès que son fichier est révoqué (Streams). À fermer.
type Lecture struct {
	*blob.Section
	ctx context.Context
	fin func()
}

// NewLecture : ctx et fin rendus par Streams.Start.
func NewLecture(ctx context.Context, sec *blob.Section, fin func()) *Lecture {
	return &Lecture{sec, ctx, fin}
}

func (x *Lecture) Read(p []byte) (int, error) {
	if x.ctx.Err() != nil {
		return 0, context.Cause(x.ctx)
	}
	return x.Section.Read(p)
}

// Context : annulé à la révocation (cause ErrRevoked), ou par le parent.
func (x *Lecture) Context() context.Context { return x.ctx }

func (x *Lecture) Close() error {
	x.fin()
	return x.Section.Close()
}
