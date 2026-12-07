/** Swappable rate limiter interface; in-memory token bucket for now. */

export interface RateLimiter {
  /** Returns true when the request should be rejected. */
  check(key: string, limit: number, windowMs: number): boolean;
}

class InMemoryTokenBucket implements RateLimiter {
  private readonly buckets = new Map<
    string,
    { window: number; count: number }
  >();

  check(key: string, limit: number, windowMs: number): boolean {
    const window = Math.floor(Date.now() / windowMs);
    const current = this.buckets.get(key);
    if (current?.window === window && current.count >= limit) return true;
    this.buckets.set(key, {
      window,
      count: current?.window === window ? current.count + 1 : 1,
    });
    return false;
  }
}

export const rateLimiter: RateLimiter = new InMemoryTokenBucket();
