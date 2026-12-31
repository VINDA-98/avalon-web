package main

import (
	"context"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"sync/atomic"
	"time"
)

// Only durations are collected. No SQL, parameters, client IDs or game data.
type requestTiming struct {
	pool                              atomic.Int64
	queue                             atomic.Int64
	sql, verify, lock, commit, encode atomic.Int64
}
type queryKey struct{}

func recordDuration(ctx context.Context, phase string, at time.Time) {
	t := timing(ctx)
	if t == nil {
		return
	}
	elapsed := time.Since(at).Microseconds()
	switch phase {
	case "sql":
		t.sql.Add(elapsed)
	case "verify":
		t.verify.Add(elapsed)
	case "room":
		t.lock.Add(elapsed)
	case "commit":
		t.commit.Add(elapsed)
	}
}

type timingKey struct{}
type acquisitionKey struct{}
type poolTiming struct{}

func timing(ctx context.Context) *requestTiming {
	t, _ := ctx.Value(timingKey{}).(*requestTiming)
	return t
}
func (poolTiming) TraceQueryStart(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryStartData) context.Context {
	if timing(ctx) == nil {
		return ctx
	}
	return context.WithValue(ctx, queryKey{}, time.Now())
}
func (poolTiming) TraceQueryEnd(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryEndData) {
	if t, ok := ctx.Value(queryKey{}).(time.Time); ok {
		recordDuration(ctx, "sql", t)
	}
}
func (poolTiming) TraceAcquireStart(ctx context.Context, _ *pgxpool.Pool, _ pgxpool.TraceAcquireStartData) context.Context {
	if timing(ctx) == nil {
		return ctx
	}
	return context.WithValue(ctx, acquisitionKey{}, time.Now())
}
func (poolTiming) TraceAcquireEnd(ctx context.Context, _ *pgxpool.Pool, _ pgxpool.TraceAcquireEndData) {
	if start, ok := ctx.Value(acquisitionKey{}).(time.Time); ok {
		timing(ctx).pool.Add(time.Since(start).Microseconds())
	}
}
func recordQueue(ctx context.Context, start time.Time) {
	if t := timing(ctx); t != nil {
		t.queue.Store(time.Since(start).Microseconds())
	}
}
