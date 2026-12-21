import { MemoryStore } from 'express-rate-limit';

// Keep the library's per-key windows and two-generation cleanup. Never evict
// a live quota to make room for a new key, even under high IP churn.
export class BoundedStore extends MemoryStore {
  override async increment(key: string) {
    if (this.current.size + this.previous.size >= 10_000 &&
        !this.current.has(key) && !this.previous.has(key)) {
      return { totalHits: Number.MAX_SAFE_INTEGER, resetTime: new Date(Date.now() + this.windowMs) };
    }
    return super.increment(key);
  }
}
