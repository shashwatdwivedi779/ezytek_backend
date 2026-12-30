const jwt = require('jsonwebtoken');
const Users = require('../model/user_data');

const ALL_ROLES = ['Admin', 'Support Manager', 'Sales Manager', 'Customer'];
const STAFF_ROLES = ['Admin', 'Support Manager', 'Sales Manager'];
const ROLE_PRIORITY = ['Admin', 'Support Manager', 'Sales Manager', 'Customer'];

function normalizeRoles(inputRoles, fallbackRole) {
    const raw = [];
    if (Array.isArray(inputRoles)) raw.push(...inputRoles);
    if (typeof fallbackRole === 'string' && fallbackRole.trim()) raw.push(fallbackRole.trim());

    const unique = [];
    for (const r of raw) {
        const clean = String(r || '').trim();
        if (ALL_ROLES.includes(clean) && !unique.includes(clean)) {
            unique.push(clean);
        }
    }

    // If any staff role is assigned, keep staff roles cleanly (drop redundant 'Customer')
    const staffOnly = unique.filter((r) => STAFF_ROLES.includes(r));
    if (staffOnly.length > 0) {
        return staffOnly.sort((a, b) => ROLE_PRIORITY.indexOf(a) - ROLE_PRIORITY.indexOf(b));
    }
    return ['Customer'];
}

function getPrimaryRole(roles) {
    for (const r of ROLE_PRIORITY) {
        if (roles.includes(r)) return r;
    }
    return 'Customer';
}

function getPermissionsForRoles(roles) {
    const has = (r) => roles.includes(r);
    const isAdmin = has('Admin');
    const isSupport = has('Support Manager');
    const isSales = has('Sales Manager');
    const isStaff = isAdmin || isSupport || isSales;

    return {
        isAdmin,
        isSupportManager: isSupport,
        isSalesManager: isSales,
        isStaff,
        canManageProducts: isAdmin,
        canManageWorkProof: isAdmin,
        canAssignRoles: isAdmin,
        canViewCustomers: isAdmin || isSales,
        canViewQuotes: isAdmin || isSales || isSupport,
        canManageQuotes: isAdmin || isSales,
        canViewComplaints: isAdmin || isSupport || isSales,
        canManageComplaints: isAdmin || isSupport
    };
}

function attachRoleInfo(userObj) {
    if (!userObj) return null;
    const roles = userObj.isMaster
        ? ['Admin']
        : normalizeRoles(userObj.roles, userObj.role);
    const role = getPrimaryRole(roles);
    const permissions = getPermissionsForRoles(roles);
    return {
        ...userObj,
        role,
        roles,
        permissions
    };
}

// 1. Universal Auth Middleware
// Supports Mobile Bearer Token & Web Cookies
const auth = async (req, res, next) => {
    req.isLoggedIn = false;
    req.userId = null;
    req.user = null;
    req.authError = null;

    let token = null;

    if (
        req.headers.authorization &&
        req.headers.authorization.startsWith('Bearer ')
    ) {
        token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies?.token) {
        token = req.cookies.token;
    }

    if (!token) {
        req.authError = 'NO_TOKEN';
        return next();
    }

    try {
        if (!process.env.JWT_SECRET_KEY) {
            throw new Error('JWT_SECRET_KEY is missing in environment variables.');
        }

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET_KEY
        );

        // Case A: Master Admin
        if (decoded.isMaster && decoded.role === 'Admin') {
            req.user = attachRoleInfo({
                userName: 'Master Admin',
                email: decoded.email,
                role: 'Admin',
                roles: ['Admin'],
                isMaster: true
            });

            req.isLoggedIn = true;
            return next();
        }

        // Case B: Regular Customer or Database Staff/Admin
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

            const currentTokenVersion = user.tokenVersion ?? 0;

            if (
                !Number.isInteger(decoded.tokenVersion) ||
                decoded.tokenVersion !== currentTokenVersion
            ) {
                req.authError = 'SESSION_REVOKED';
                return next();
            }

            req.userId = user._id;
            req.user = attachRoleInfo(user);
            req.tokenVersion = currentTokenVersion;
            req.isLoggedIn = true;
        } else {
            req.authError = 'INVALID_TOKEN';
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

// 2. Backward Compatibility Middleware
const userMiddleware = (req, res, next) => next();

// 3. Protected Routes Middleware (Any authenticated user)
const security = (req, res, next) => {
    if (req.isLoggedIn && req.user) {
        return next();
    }

    const messages = {
        NO_TOKEN: 'Authentication token missing. Please login first.',
        TOKEN_EXPIRED: 'Session expired. Please login again.',
        INVALID_TOKEN: 'Invalid authentication token.',
        USER_NOT_FOUND: 'User account not found.',
        ACCOUNT_DISABLED: 'Your account has been disabled. Contact support.',
        SESSION_REVOKED: 'Your session has been revoked. Please login again.'
    };

    return res.status(401).json({
        success: false,
        code: req.authError || 'UNAUTHORIZED',
        message: messages[req.authError] || 'Unauthorized: Please login first'
    });
};

// 4. Role-based Access Control Middleware (supports multi-role union)
const requireRoles = (...allowedRoles) => (req, res, next) => {
    if (!req.isLoggedIn || !req.user) {
        return res.status(401).json({
            success: false,
            code: req.authError || 'UNAUTHORIZED',
            message: 'Unauthorized: Please login first'
        });
    }

    const userRoles = Array.isArray(req.user.roles)
        ? req.user.roles
        : normalizeRoles(null, req.user.role);

    const allowed = allowedRoles.some((r) => userRoles.includes(r));
    if (!allowed) {
        return res.status(403).json({
            success: false,
            code: 'FORBIDDEN',
            message: `Access Denied: Requires one of [${allowedRoles.join(', ')}]`
        });
    }

    return next();
};

// 5. Shorthand Middlewares
const adminOnly = requireRoles('Admin');
const staffOnly = requireRoles('Admin', 'Support Manager', 'Sales Manager');

module.exports = {
    ALL_ROLES,
    STAFF_ROLES,
    normalizeRoles,
    getPrimaryRole,
    getPermissionsForRoles,
    attachRoleInfo,
    auth,
    userMiddleware,
    security,
    requireRoles,
    adminOnly,
    staffOnly
};
