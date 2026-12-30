const express = require('express');
const home = express.Router();

const HomeController = require('../controller/home_cotroller');
const AuthController = require('../controller/auth_controller');
const MasterController = require('../controller/master_controller');
const AiChatController = require('../controller/ai_chat_controller');

const upload = require('../services/multer');
const { security, adminOnly, staffOnly, requireRoles } = require('../services/auth');

const {
    publicLimiter,
    authLimiter,
    otpLimiter,
    userActionLimiter,
    complaintLimiter,
    quoteSubmitLimiter,
    trackLimiter,
    adminLimiter,
    aiChatLimiter
} = require('../services/rate_limiting');

// Clean Multer error wrapper for complaint media uploads (max 5 images + max 2 videos, 15MB each)
const complaintMediaUpload = (req, res, next) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
        return next();
    }
    const handler = upload.complaintUpload.fields([
        { name: 'images', maxCount: 5 },
        { name: 'videos', maxCount: 2 }
    ]);
    handler(req, res, (err) => {
        if (!err) return next();
        const code = err.code === 'LIMIT_FILE_SIZE'
            ? 413
            : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
                ? 400
                : 400;
        const message = err.code === 'LIMIT_FILE_SIZE'
            ? 'Each photo or video must be 15 MB or smaller.'
            : err.code === 'LIMIT_UNEXPECTED_FILE'
                ? 'Maximum 5 images and 2 videos are allowed per complaint.'
                : err.message || 'Invalid attachment upload.';
        return res.status(code).json({ success: false, message });
    });
};


// ==================== PUBLIC ROUTES ====================

home.get('/', publicLimiter, HomeController.GetHome);

// User Authentication (Strict Limits)
home.post('/login', authLimiter, AuthController.PostLogin);
home.post('/signup', authLimiter, AuthController.PostSignup);
home.post('/send-otp', otpLimiter, AuthController.sendOtp);
home.post('/verify-otp', authLimiter, AuthController.verifyOtp);
home.post('/forgot-password', otpLimiter, AuthController.PostForgotPassword);
home.post('/reset-password', authLimiter, AuthController.PostResetPassword);

// Master / Admin Login (Strict Limit)
home.post('/master/login', authLimiter, MasterController.AdminLogin);

// Public Catalog & Info
home.get('/workproof', publicLimiter, HomeController.GetWorkProofs);
home.get('/products', publicLimiter, HomeController.GetAllProducts);
home.get('/products/setup', publicLimiter, HomeController.GetSetup);
home.get('/products/:id', publicLimiter, HomeController.GetDetails);

// Public Guest-Friendly Quotation & Complaint Submission + Public Status Tracking
home.get('/costomer/quote/:id', publicLimiter, HomeController.GetQuote);
home.post('/costomer/quote', quoteSubmitLimiter, HomeController.PostQuote);

home.post('/user/complaint', complaintLimiter, complaintMediaUpload, HomeController.PostComplaint);
home.post('/complaint', complaintLimiter, complaintMediaUpload, HomeController.PostComplaint);

home.get('/track/complaint/:id', trackLimiter, HomeController.TrackComplaint);
home.get('/track/quotation/:id', trackLimiter, HomeController.TrackQuotation);
home.get('/media/complaint/:folder/:filename', publicLimiter, HomeController.GetComplaintMedia);
home.post('/ai/chat', aiChatLimiter, AiChatController.PostAiChat);

// Mobile App Version & Force Update Config (configurable via .env without code deploy)
home.get('/app/version', publicLimiter, (req, res) => {
    const minAndroid = String(process.env.APP_MIN_ANDROID_VERSION || '1.0.4').trim();
    const latestAndroid = String(process.env.APP_LATEST_ANDROID_VERSION || minAndroid).trim();
    const forceAndroid = String(process.env.APP_FORCE_UPDATE_ANDROID || 'true').trim().toLowerCase() !== 'false';
    const androidStoreUrl = String(
        process.env.APP_ANDROID_STORE_URL || 'https://play.google.com/store/apps/details?id=com.ezytekglobal.app'
    ).trim();

    const minIos = String(process.env.APP_MIN_IOS_VERSION || '1.0.4').trim();
    const latestIos = String(process.env.APP_LATEST_IOS_VERSION || minIos).trim();
    const forceIos = String(process.env.APP_FORCE_UPDATE_IOS || 'false').trim().toLowerCase() === 'true';
    const iosStoreUrl = String(process.env.APP_IOS_STORE_URL || '').trim();

    const updateTitle = String(process.env.APP_UPDATE_TITLE || 'Update Required').trim();
    const updateMessage = String(
        process.env.APP_UPDATE_MESSAGE ||
        'A new version of Ezytek Clean is available with AI Assistant, upgraded Service Complaints, and security improvements. Please update to continue.'
    ).trim();

    return res.status(200).json({
        success: true,
        data: {
            android: {
                minVersion: minAndroid,
                latestVersion: latestAndroid,
                forceUpdate: forceAndroid,
                storeUrl: androidStoreUrl,
                title: updateTitle,
                message: updateMessage
            },
            ios: {
                minVersion: minIos,
                latestVersion: latestIos,
                forceUpdate: forceIos,
                storeUrl: iosStoreUrl,
                title: updateTitle,
                message: updateMessage
            }
        }
    });
});

home.get('/contact', publicLimiter, (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            companyName: 'Ezytek Clean Pvt. Ltd.',
            whatsappNumber: '9217175025'
        }
    });
});


// ==================== AUTHENTICATION ROUTES ====================

home.get('/logout', userActionLimiter, security, AuthController.Logout);
home.post('/logout', userActionLimiter, security, AuthController.Logout);


// ==================== STAFF & ADMIN RBAC ROUTES ====================

// Staff Overview Dashboard (Admin, Support Manager, Sales Manager)
home.get('/master', adminLimiter, staffOnly, MasterController.GetMaster);

// Product Management (Admin Only)
home.post('/master/upload', adminLimiter, adminOnly,
    upload.fields([
        { name: 'main_image', maxCount: 1 },
        { name: 'images', maxCount: 10 }
    ]),
    MasterController.PostUpload
);

home.get('/master/update/:id', adminLimiter, adminOnly,
    MasterController.GetUpdateProduct
);

home.put('/master/update/:id', adminLimiter, adminOnly,
    upload.fields([
        { name: 'main_image', maxCount: 1 },
        { name: 'images', maxCount: 10 }
    ]),
    MasterController.PostUpdateProduct
);

home.post('/master/update/:id', adminLimiter, adminOnly,
    upload.fields([
        { name: 'main_image', maxCount: 1 },
        { name: 'images', maxCount: 10 }
    ]),
    MasterController.PostUpdateProduct
);

home.get('/master/products', adminLimiter, adminOnly,
    HomeController.GetAllProducts
);

// WorkProof Management (Admin Only)
home.get('/master/workproof', adminLimiter, adminOnly,
    MasterController.GetAddWorkProof
);

home.post('/master/workproof', adminLimiter, adminOnly,
    MasterController.PostWorkProof
);

home.delete('/master/workproof/:id', adminLimiter, adminOnly,
    MasterController.DeleteWorkProof
);

home.post('/master/workproof/delete/:id', adminLimiter, adminOnly,
    MasterController.DeleteWorkProof
);

// Customers & Role Assignment
// View Customers: Admin + Sales Manager
home.get('/master/costomer_data', adminLimiter, requireRoles('Admin', 'Sales Manager'),
    MasterController.GetCostomer
);

// Assign / Update User Roles: Admin Only
home.patch('/master/users/:id/roles', adminLimiter, adminOnly,
    MasterController.UpdateUserRoles
);
home.post('/master/users/:id/roles', adminLimiter, adminOnly,
    MasterController.UpdateUserRoles
);

// Quote Management
// View Quotes: Admin + Sales Manager + Support Manager (Support Manager is read-only)
home.get('/master/quotes', adminLimiter, requireRoles('Admin', 'Sales Manager', 'Support Manager'),
    MasterController.GetAllQuotes
);

home.get('/master/quotes/:id', adminLimiter, requireRoles('Admin', 'Sales Manager', 'Support Manager'),
    MasterController.GetQuoteDetails
);

// Update / Reject / Delete Quotes: Admin + Sales Manager ONLY
home.patch('/master/quotes/status/:id', adminLimiter, requireRoles('Admin', 'Sales Manager'),
    MasterController.PostUpdateQuoteStatus
);

home.post('/master/quotes/status/:id', adminLimiter, requireRoles('Admin', 'Sales Manager'),
    MasterController.PostUpdateQuoteStatus
);

home.delete('/master/quotes/:id', adminLimiter, requireRoles('Admin', 'Sales Manager'),
    MasterController.DeleteQuote
);

home.post('/master/quotes/delete/:id', adminLimiter, requireRoles('Admin', 'Sales Manager'),
    MasterController.DeleteQuote
);

// Complaint Management
// View Complaints: Admin + Support Manager + Sales Manager (Sales Manager is read-only)
home.get('/master/complaints', adminLimiter, requireRoles('Admin', 'Support Manager', 'Sales Manager'),
    HomeController.GetComplaint
);

home.get('/master/complaints/:id', adminLimiter, requireRoles('Admin', 'Support Manager', 'Sales Manager'),
    HomeController.UserComplaint
);

// Update Complaint Status / Resolution Note: Admin + Support Manager ONLY
home.patch(
    '/master/complaints/:id/status',
    adminLimiter,
    requireRoles('Admin', 'Support Manager'),
    HomeController.UpdateComplaintStatus
);


// ==================== AUTHENTICATED USER ROUTES ====================

home.get('/user', userActionLimiter, security, HomeController.GetUser);

home.post('/user/change_pass', authLimiter, security, AuthController.PostChangePassword);
home.post('/user/delete-account/send-otp', otpLimiter, security, AuthController.SendDeleteAccountOtp);
home.post('/user/delete-account/confirm', authLimiter, security, AuthController.ConfirmDeleteAccount);

home.get('/costomer/quote', userActionLimiter, security, HomeController.GetQuotes);
home.get('/costomer/quotes', userActionLimiter, security, HomeController.GetQuotes);

home.get('/user/card', userActionLimiter, security, HomeController.GetCard);
home.post('/user/card/:id', userActionLimiter, security, HomeController.PostCard);
home.get('/user/card/:id', userActionLimiter, security, HomeController.PostCard);
home.delete('/user/cart/:id', userActionLimiter, security, HomeController.DeleteCart);
home.post('/user/delete_cart/:id', userActionLimiter, security, HomeController.DeleteCart);

home.get('/user/orders', userActionLimiter, security, HomeController.GetOrders);
home.get('/user/quotes', userActionLimiter, security, HomeController.GetQuotes);

home.get('/user/complaints', userActionLimiter, security, HomeController.GetMyComplaints);

module.exports = home;
