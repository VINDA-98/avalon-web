package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAnonymousTiming(t *testing.T) {
	for _, code := range []int{200, 409, 503} {
		dst := httptest.NewRecorder()
		a := new(App)
		stats := new(requestTiming)
		ctx := context.WithValue(context.Background(), timingKey{}, stats)
		tracer := poolTiming{}
		span := tracer.TraceAcquireStart(ctx, nil, pgxpool.TraceAcquireStartData{})
		tracer.TraceAcquireEnd(span, nil, pgxpool.TraceAcquireEndData{})
		recordQueue(ctx, time.Now().Add(-time.Second))
		w := &responseStats{ResponseWriter: dst, app: a, stats: stats}
		if code != 200 {
			w.WriteHeader(code)
		}
		if _, err := w.Write([]byte("test")); err != nil {
			t.Fatal(err)
		}
		if dst.Code != code || dst.Body.String() != "test" || dst.Result().Header.Get("X-Avalon-Pool-Us") == "" || stats.queue.Load() < 1000000 || (a.admin.failures.Load() == 1) != (code >= 500) {
			t.Fatalf("changed response or missing measurements for %d", code)
		}
		if w.Unwrap() != http.ResponseWriter(dst) {
			t.Fatal("unexpected underlying writer")
		}
	}
}
