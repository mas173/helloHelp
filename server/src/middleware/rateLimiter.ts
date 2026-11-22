import rateLimit from 'express-rate-limit';

// ─── Per-phone rate limiter (in-memory) ───────────────────────────────────────

interface PhoneRateEntry {
  count: number;
  resetAt: number; // epoch ms
}

const phoneRateLimitMap = new Map<string, PhoneRateEntry>();

/**
 * Check if a phone number has exceeded the rate limit.
 * @returns true if the request is allowed, false if rate limit exceeded.
 */
export function checkRateLimit(phone: string, maxPerMinute = 10): boolean {
  const now = Date.now();
  const entry = phoneRateLimitMap.get(phone);

  if (!entry || now >= entry.resetAt) {
    // New window
    phoneRateLimitMap.set(phone, { count: 1, resetAt: now + 60_000 });
    return true;
  }

  if (entry.count >= maxPerMinute) {
    return false; // Rate limit exceeded
  }

  entry.count += 1;
  return true;
}

// Periodically clean up expired entries to prevent memory leak
setInterval(() => {
  const now = Date.now();
  for (const [phone, entry] of phoneRateLimitMap.entries()) {
    if (now >= entry.resetAt) {
      phoneRateLimitMap.delete(phone);
    }
  }
}, 5 * 60 * 1000); // every 5 minutes

// ─── HTTP route rate limiter via express-rate-limit ───────────────────────────

/**
 * Creates an express-rate-limit middleware for HTTP routes.
 * Limits each IP to 100 requests per 15 minutes.
 */
export function createRateLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too Many Requests',
      message: 'You have exceeded the rate limit. Please try again after 15 minutes.',
    },
    skip: (req) => req.path === '/health', // Health checks are not rate limited
  });
}
