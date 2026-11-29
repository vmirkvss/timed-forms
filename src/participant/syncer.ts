import { RpcError, saveResponse, type SavePayload } from '../lib/rest';

export type SyncStatus = 'idle' | 'saving' | 'retrying' | 'closed';

/**
 * Sends the latest snapshot of a response to the server.
 * - Only the newest payload matters (the server ignores lower seq numbers).
 * - Network/server errors are retried with backoff forever while the page is open.
 * - "form not available" stops retrying and reports `closed`.
 */
export class Syncer {
  private latest: SavePayload | null = null;
  private ackedSeq = -1;
  private inflight = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private waiters: Array<{ seq: number; resolve: () => void }> = [];
  private listeners = new Set<(s: SyncStatus) => void>();
  status: SyncStatus = 'idle';

  constructor(private readonly onAck: (seq: number) => void) {}

  subscribe(fn: (s: SyncStatus) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Queue a snapshot. Resolves once this seq (or a newer one) is stored. */
  push(p: SavePayload): Promise<void> {
    if (!this.latest || p.seq >= this.latest.seq) this.latest = p;
    const done = new Promise<void>((resolve) => {
      if (this.ackedSeq >= p.seq) resolve();
      else this.waiters.push({ seq: p.seq, resolve });
    });
    if (this.status !== 'closed') this.kick();
    return done;
  }

  /** Retry right now (e.g. the participant pressed "Try again"). */
  retryNow(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    this.kick();
  }

  dispose(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.listeners.clear();
  }

  private set(s: SyncStatus) {
    this.status = s;
    this.listeners.forEach((fn) => fn(s));
  }

  private kick() {
    if (this.inflight || this.retryTimer || !this.latest || this.latest.seq <= this.ackedSeq) return;
    void this.send(this.latest);
  }

  private async send(p: SavePayload) {
    this.inflight = true;
    this.set(this.attempt > 0 ? 'retrying' : 'saving');
    try {
      await saveResponse(p);
      this.attempt = 0;
      this.ackedSeq = Math.max(this.ackedSeq, p.seq);
      this.onAck(this.ackedSeq);
      this.waiters = this.waiters.filter((w) => {
        if (w.seq <= this.ackedSeq) {
          w.resolve();
          return false;
        }
        return true;
      });
      this.inflight = false;
      if (this.latest && this.latest.seq > this.ackedSeq) this.kick();
      else this.set('idle');
    } catch (e) {
      this.inflight = false;
      if (e instanceof RpcError && !e.retryable) {
        this.set('closed');
        return;
      }
      this.attempt += 1;
      const delay = Math.min(15000, 1000 * 2 ** (this.attempt - 1));
      this.set('retrying');
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.kick();
      }, delay);
    }
  }
}
