import { rateLimit } from 'express-rate-limit';

const MINUTE = 60 * 1000;

const tooMany = (windowMs: number, limit: number, options: { skipSuccessfulRequests?: boolean } = {}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many requests' },
    ...options,
  });

export const loginLimiter = tooMany(15 * MINUTE, 10, { skipSuccessfulRequests: true });

export const registerLimiter = tooMany(15 * MINUTE, 10);

export const usernameExistsLimiter = tooMany(MINUTE, 30);
