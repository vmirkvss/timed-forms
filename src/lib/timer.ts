import type { TimingRecord, Timings } from './types';

/**
 * Per-page stopwatch.
 *
 * - `mono()` must be a monotonic clock (performance.now()). It is used for all
 *   measurements inside one page load.
 * - `wall()` is Date.now(). It is only used to bridge a page reload, because
 *   performance.now() restarts from zero after a reload.
 *
 * The timer is pure: it never touches the DOM or storage. The caller feeds it
 * visibility/blur events and persists `snapshot()`.
 */
export interface Clock {
  mono(): number;
  wall(): number;
}

export interface ActiveSegment {
  pageId: string;
  segStartMono: number;
  segStartWall: number;
  hiddenSinceMono: number | null;
  hiddenSinceWall: number | null;
  lastBeatWall: number;
}

export interface TimerState {
  records: Timings;
  active: ActiveSegment | null;
}

export const browserClock: Clock = {
  mono: () => performance.now(),
  wall: () => Date.now(),
};

function emptyRecord(wall: number): TimingRecord {
  return {
    durationMs: 0,
    hiddenMs: 0,
    blurCount: 0,
    visits: 0,
    reloads: 0,
    startedAt: new Date(wall).toISOString(),
    endedAt: null,
  };
}

export class PageTimer {
  private records: Timings;
  private active: ActiveSegment | null;

  constructor(private readonly clock: Clock, state?: TimerState) {
    this.records = state ? structuredCloneSafe(state.records) : {};
    this.active = null;
    if (state?.active) this.resumeAfterReload(state.active);
  }

  /** Begin timing `pageId`. Stops whatever page was running first. */
  start(pageId: string, hidden = false): void {
    if (this.active) this.stop();
    const mono = this.clock.mono();
    const wall = this.clock.wall();
    const rec = this.records[pageId] ?? emptyRecord(wall);
    rec.visits += 1;
    this.records[pageId] = rec;
    this.active = {
      pageId,
      segStartMono: mono,
      segStartWall: wall,
      hiddenSinceMono: hidden ? mono : null,
      hiddenSinceWall: hidden ? wall : null,
      lastBeatWall: wall,
    };
  }

  /** Stop the running page, if any. `at` lets the caller pass the click time. */
  stop(at?: number): void {
    const a = this.active;
    if (!a) return;
    const mono = Math.max(at ?? this.clock.mono(), a.segStartMono);
    const rec = this.records[a.pageId];
    rec.durationMs += mono - a.segStartMono;
    if (a.hiddenSinceMono !== null) rec.hiddenMs += Math.max(0, mono - a.hiddenSinceMono);
    rec.endedAt = new Date(this.clock.wall()).toISOString();
    round(rec);
    this.active = null;
  }

  setHidden(hidden: boolean): void {
    const a = this.active;
    if (!a) return;
    const mono = this.clock.mono();
    if (hidden && a.hiddenSinceMono === null) {
      a.hiddenSinceMono = mono;
      a.hiddenSinceWall = this.clock.wall();
    } else if (!hidden && a.hiddenSinceMono !== null) {
      this.records[a.pageId].hiddenMs += mono - a.hiddenSinceMono;
      a.hiddenSinceMono = null;
      a.hiddenSinceWall = null;
    }
  }

  blur(): void {
    if (this.active) this.records[this.active.pageId].blurCount += 1;
  }

  /** Call about once per second so a reload can recover the elapsed time. */
  beat(): void {
    if (this.active) this.active.lastBeatWall = this.clock.wall();
  }

  /** Elapsed ms on a page including the running segment (for a visible stopwatch). */
  elapsed(pageId: string): number {
    const base = this.records[pageId]?.durationMs ?? 0;
    if (this.active?.pageId === pageId) return base + (this.clock.mono() - this.active.segStartMono);
    return base;
  }

  get activePage(): string | null {
    return this.active?.pageId ?? null;
  }

  snapshot(): TimerState {
    if (this.active) this.active.lastBeatWall = this.clock.wall();
    return {
      records: structuredCloneSafe(this.records),
      active: this.active ? { ...this.active } : null,
    };
  }

  /** Records with the running segment closed at the current moment (does not stop the timer). */
  currentRecords(): Timings {
    const out = structuredCloneSafe(this.records);
    const a = this.active;
    if (a) {
      const mono = this.clock.mono();
      const rec = out[a.pageId];
      rec.durationMs += mono - a.segStartMono;
      if (a.hiddenSinceMono !== null) rec.hiddenMs += mono - a.hiddenSinceMono;
      round(rec);
    }
    return out;
  }

  /**
   * After a reload the old segment cannot be measured with performance.now().
   * We count it with the wall clock up to the last heartbeat (time spent
   * reloading is excluded), mark the reload and continue with a new segment.
   */
  private resumeAfterReload(old: ActiveSegment): void {
    const rec = this.records[old.pageId] ?? emptyRecord(old.segStartWall);
    const end = Math.max(old.lastBeatWall, old.segStartWall);
    rec.durationMs += end - old.segStartWall;
    if (old.hiddenSinceWall !== null) rec.hiddenMs += Math.max(0, end - old.hiddenSinceWall);
    rec.reloads += 1;
    round(rec);
    this.records[old.pageId] = rec;
    const mono = this.clock.mono();
    const wall = this.clock.wall();
    this.active = {
      pageId: old.pageId,
      segStartMono: mono,
      segStartWall: wall,
      hiddenSinceMono: null,
      hiddenSinceWall: null,
      lastBeatWall: wall,
    };
  }
}

function round(rec: TimingRecord): void {
  rec.durationMs = Math.round(rec.durationMs * 10) / 10;
  rec.hiddenMs = Math.round(rec.hiddenMs * 10) / 10;
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
