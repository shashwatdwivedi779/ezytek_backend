const rateLimitModule = require('express-rate-limit');
const rateLimit = rateLimitModule.rateLimit || rateLimitModule;
const ipKeyGenerator = rateLimitModule.ipKeyGenerator;

function safeClientIp(req) {
    const forwarded = req.headers?.['x-forwarded-for'];
    const firstForwarded = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '';
    const raw = req.ip || firstForwarded || req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown';
    const ip = String(raw || 'unknown').trim() || 'unknown';
    if (ip === 'unknown') return ip;
    return typeof ipKeyGenerator === 'function' ? ipKeyGenerator(ip) : ip;
}

// Reusable helper function taaki har baar same config likhna na pade
const createLimiter = (windowMinutes, maxRequests, customMessage) => {
    return rateLimit({
        windowMs: windowMinutes * 60 * 1000,
        limit: maxRequests,
        keyGenerator: (req) => safeClientIp(req),
        validate: false,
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

// 5. Complaint Limiter (Max 3 complaints per IP per day - anti-spam + S3 abuse protection)
const complaintLimiter = createLimiter(
    24 * 60, // 24 hours (1 day)
    3,       // Max 3 complaints per day
    'Daily complaint limit reached. You can submit a maximum of 3 complaints per day. Please try again tomorrow.'
);

// 6. Guest / Public Quotation Limiter
const quoteSubmitLimiter = createLimiter(
    15, // 15 minutes
    10, // Max 10 quotation submissions per IP per 15 min
    'Too many quotation requests. Please try again after a few minutes.'
);

// 7. Public Tracking Limiter (Prevents ID brute-force / enumeration)
const trackLimiter = createLimiter(
    15, // 15 minutes
    30, // Max 30 lookups per IP per 15 min
    'Too many status check attempts. Please wait a few minutes.'
);

// 8. Admin / Staff Limiter (Dashboard, Uploads, Updates)
const adminLimiter = createLimiter(
    15, // 15 minutes
    200,
    'Too many admin requests. Please try again later.'
);

// 9. AI Assistant Chat Limiter (Strictly max 10 messages per user/IP per 24 hours)
const aiChatLimiter = rateLimit({
    windowMs: 24 * 60 * 60 * 1000, // 24 hours (1 day)
    limit: 10,                     // Max 10 messages per day
    keyGenerator: (req) => (req.isLoggedIn && req.userId ? `u:${String(req.userId)}` : `ip:${safeClientIp(req)}`),
    validate: false,
    message: {
        success: false,
        code: 'DAILY_LIMIT_REACHED',
        limit: 10,
        remaining: 0,
        message: 'Daily AI chat limit reached (10 messages/day). Please try again tomorrow or chat with our sales team on WhatsApp (+91-9217175025).'
    },
    standardHeaders: 'draft-8',
    legacyHeaders: false
});

module.exports = {
    publicLimiter,
    authLimiter,
    otpLimiter,
    userActionLimiter,
    complaintLimiter,
    quoteSubmitLimiter,
    trackLimiter,
    adminLimiter,
    aiChatLimiter
};