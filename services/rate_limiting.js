const rateLimit = require('express-rate-limit');

// Reusable helper function taaki har baar same config likhna na pade
const createLimiter = (windowMinutes, maxRequests, customMessage) => {
    return rateLimit({
        windowMs: windowMinutes * 60 * 1000,
        limit: maxRequests,
        message: {
            success: false,
            message: customMessage || 'Too many requests, please try again later.'
        },
        standardHeaders: 'draft-8',
        legacyHeaders: false
    });
};

// 1. General Public Limiter (Normal browsing, products, home page)
const publicLimiter = createLimiter(
    15, // 15 minutes
    150, // 150 requests
    'Too many requests from this IP. Please slow down.'
);

// 2. Strict Auth Limiter (Login, Signup, Password Change - Brute-force protection)
const authLimiter = createLimiter(
    15, // 15 minutes
    10, // Max 10 attempts
    'Too many login/authentication attempts. Please try again after 15 minutes.'
);

// 3. Super Strict OTP Limiter (SMS/Email spam & cost protection)
const otpLimiter = createLimiter(
    10, // 10 minutes
    3,  // Max 3 OTP requests
    'Too many OTP requests. Please wait 10 minutes before requesting again.'
);

// 4. User Actions Limiter (Cart updates, Quotes, Orders)
const userActionLimiter = createLimiter(
    15, // 15 minutes
    60, // 60 requests
    'You are performing actions too quickly. Please wait a moment.'
);

// 5. Complaint Limiter (Aapka existing strict limiter)
const complaintLimiter = createLimiter(
    15, // 15 minutes
    5,  // Max 5 complaints
    'Too many complaint requests. Please try again later.'
);

// 6. Admin Limiter (Dashboard, Uploads, Updates)
const adminLimiter = createLimiter(
    15, // 15 minutes
    200, // Admin ko kaam karne ke liye thodi zyada limit
    'Too many admin requests. Please try again later.'
);

module.exports = {
    publicLimiter,
    authLimiter,
    otpLimiter,
    userActionLimiter,
    complaintLimiter,
    adminLimiter
};
