const rateLimit = require('express-rate-limit');

const noopLimiter = (req, res, next) => next();

const makeLimiter = (opts) => (process.env.NODE_ENV === 'test' ? noopLimiter : rateLimit(opts));

// Login: 10 attempts per 15 minutes per IP (relaxed in dev/test)
const loginLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 10 : 1000,
  message: { error: 'Too many login attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Registration: 5 per hour per IP (relaxed in dev/test)
const registerLimiter = makeLimiter({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 5 : 1000,
  message: { error: 'Too many registration attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Password reset: 3 per 15 minutes per IP (relaxed in dev/test)
const forgotPasswordLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 3 : 1000,
  message: { error: 'Too many password reset requests. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Password reset submission / change: 10 per 15 minutes per IP (relaxed in dev/test)
const resetPasswordLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 10 : 1000,
  message: { error: 'Too many password reset attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Resume / artifact uploads: 20 per hour per IP (relaxed in dev/test)
const uploadLimiter = makeLimiter({
  windowMs: 60 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 20 : 1000,
  message: { error: 'Too many file uploads. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Sensitive evidence/appeal mutations: 60 per 15 minutes per IP (relaxed in dev/test)
const mutationLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 60 : 1000,
  message: { error: 'Too many requests. Please slow down and try again shortly.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// SSE connection churn protection: 30 connections per minute per IP (relaxed in dev/test)
const sseLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: process.env.NODE_ENV === 'production' ? 30 : 1000,
  message: { error: 'Too many real-time connection attempts. Please retry in a moment.' },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = {
  loginLimiter,
  registerLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
  uploadLimiter,
  mutationLimiter,
  sseLimiter,
};
