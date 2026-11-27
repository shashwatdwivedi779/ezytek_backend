const jwt = require('jsonwebtoken');
const Users = require('../model/user_data');

// 1. Universal Auth Middleware (Supports Mobile App Bearer Token & Web Cookies)
const auth = async (req, res, next) => {
    req.isLoggedIn = false;
    req.userId = null;
    req.user = null;
    req.authError = null;

    // Mobile App (Authorization Header) को प्राथमिकता, फिर Web (Cookies)
    let token = null;
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies?.token) {
        token = req.cookies.token;
    }

    if (!token) {
        req.authError = 'NO_TOKEN';
        return next(); // Public routes (जैसे GetHome, GetDetails) के लिए आगे बढ़ने दें
    }

    try {
        if (!process.env.JWT_SECRET_KEY) {
            throw new Error('JWT_SECRET_KEY is missing in environment variables.');
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);

        // Case A: .env Master Admin Login (AdminLogin controller से बना टोकन)
        if (decoded.isMaster && decoded.role === 'Admin') {
            req.user = {
                userName: 'Master Admin',
                email: decoded.email,
                role: 'Admin',
                isMaster: true
            };
            req.isLoggedIn = true;
            return next();
        }

        // Case B: Regular Customer या Database Admin
        if (decoded.userId) {
            const user = await Users.findById(decoded.userId)
                .select('-password')
                .lean();

            if (!user) {
                req.authError = 'USER_NOT_FOUND';
                return next();
            }

            if (user.isActive === false) {
                req.authError = 'ACCOUNT_DISABLED';
                return next();
            }

            req.userId = user._id;
            req.user = user;
            req.isLoggedIn = true;
        }
    } catch (err) {
        req.isLoggedIn = false;
        req.userId = null;
        req.user = null;

        if (err.name === 'TokenExpiredError') {
            req.authError = 'TOKEN_EXPIRED';
        } else {
            req.authError = 'INVALID_TOKEN';
        }
    }

    return next();
};

// Backward compatibility के लिए (अगर routes में कहीं लगा रह गया हो तो एरर न आए)
const userMiddleware = (req, res, next) => {
    return next();
};

// 2. Protected Routes Middleware (Login Required)
const security = (req, res, next) => {
    if (req.isLoggedIn && req.user) {
        return next();
    }

    const messages = {
        NO_TOKEN: 'Authentication token missing. Please login first.',
        TOKEN_EXPIRED: 'Session expired. Please login again.',
        INVALID_TOKEN: 'Invalid authentication token.',
        USER_NOT_FOUND: 'User account not found.',
        ACCOUNT_DISABLED: 'Your account has been disabled. Contact support.'
    };

    return res.status(401).json({
        success: false,
        code: req.authError || 'UNAUTHORIZED',
        message: messages[req.authError] || 'Unauthorized: Please login first'
    });
};

// 3. Admin Only Middleware (Admin/Master Routes के लिए)
const adminOnly = (req, res, next) => {
    if (!req.isLoggedIn || !req.user) {
        return res.status(401).json({
            success: false,
            code: req.authError || 'UNAUTHORIZED',
            message: 'Unauthorized: Please login first'
        });
    }

    if (req.user.role !== 'Admin') {
        return res.status(403).json({
            success: false,
            code: 'FORBIDDEN',
            message: 'Access Denied: Admin Only'
        });
    }

    return next();
};

module.exports = { auth, userMiddleware, security, adminOnly };