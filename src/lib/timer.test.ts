import { describe, expect, it } from 'vitest';
import { PageTimer, type Clock } from './timer';

function fakeClock(startWall = 1_700_000_000_000) {
  let mono = 0;
  let wall = startWall;
  const clock: Clock = { mono: () => mono, wall: () => wall };
  return {
    clock,
    advance(ms: number) {
      mono += ms;
      wall += ms;
    },
    /** Simulate a reload: performance.now() restarts, wall clock keeps going. */
    reload(gapMs: number) {
      mono = 0;
      wall += gapMs;
    },
  };
}

describe('PageTimer', () => {
  it('measures a single page', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(3000);
    t.stop();
    expect(t.currentRecords().a.durationMs).toBe(3000);
    expect(t.currentRecords().a.visits).toBe(1);
    expect(t.currentRecords().a.endedAt).not.toBeNull();
  });

  it('starting a new page stops the previous one', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(1000);
    t.start('b');
    c.advance(500);
    t.stop();
    const r = t.currentRecords();
    expect(r.a.durationMs).toBe(1000);
    expect(r.b.durationMs).toBe(500);
  });

  it('uses the click time passed to stop()', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(2000);
    const clickAt = c.clock.mono();
    c.advance(40); // validation and rendering after the click
    t.stop(clickAt);
    expect(t.currentRecords().a.durationMs).toBe(2000);
  });

  it('tracks hidden time separately and keeps it inside duration', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(1000);
    t.setHidden(true);
    t.blur();
    c.advance(4000);
    t.setHidden(false);
    c.advance(1000);
    t.stop();
    const r = t.currentRecords().a;
    expect(r.durationMs).toBe(6000);
    expect(r.hiddenMs).toBe(4000);
    expect(r.blurCount).toBe(1);
  });

  it('closes an open hidden interval on stop', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(1000);
    t.setHidden(true);
    c.advance(2000);
    t.stop();
    expect(t.currentRecords().a.hiddenMs).toBe(2000);
  });

  it('sums repeated visits', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(1000);
    t.start('b');
    c.advance(1000);
    t.start('a');
    c.advance(500);
    t.stop();
    const r = t.currentRecords();
    expect(r.a.durationMs).toBe(1500);
    expect(r.a.visits).toBe(2);
  });

  it('survives a reload: counts time until the last heartbeat, excludes the reload gap', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(2000);
    t.beat();
    const saved = t.snapshot();
    c.reload(5000); // 5 s of reloading should not be counted
    const t2 = new PageTimer(c.clock, saved);
    expect(t2.activePage).toBe('a');
    c.advance(1000);
    t2.stop();
    const r = t2.currentRecords().a;
    expect(r.durationMs).toBe(3000);
    expect(r.reloads).toBe(1);
    expect(r.visits).toBe(1);
  });

  it('elapsed() includes the running segment', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(1234);
    expect(t.elapsed('a')).toBe(1234);
    expect(t.elapsed('zzz')).toBe(0);
  });

  it('currentRecords() does not stop the timer', () => {
    const c = fakeClock();
    const t = new PageTimer(c.clock);
    t.start('a');
    c.advance(1000);
    expect(t.currentRecords().a.durationMs).toBe(1000);
    c.advance(1000);
    t.stop();
    expect(t.currentRecords().a.durationMs).toBe(2000);
  });
});
