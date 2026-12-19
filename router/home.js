const express = require('express');
const home = express.Router();

const HomeController = require('../controller/home_cotroller');
const AuthController = require('../controller/auth_controller');
const MasterController = require('../controller/master_controller');

const upload = require('../services/multer');
const { security, adminOnly } = require('../services/auth');

// Import all rate limiters
const {
    publicLimiter,
    authLimiter,
    otpLimiter,
    userActionLimiter,
    complaintLimiter,
    adminLimiter
} = require('../services/rate_limiting');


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


// ==================== ADMIN ROUTES ====================
// Note: 'adminLimiter' ko 'adminOnly' se pehle rakha hai taaki unauthorized flood bhi block ho

// Master Dashboard
home.get('/master', adminLimiter, adminOnly, MasterController.GetMaster);

// Product Upload
home.post('/master/upload', adminLimiter, adminOnly,
    upload.fields([
        { name: 'main_image', maxCount: 1 },
        { name: 'images', maxCount: 10 }
    ]),
    MasterController.PostUpload
);

// Product Update (GET data + PUT/POST save)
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

// WorkProof Management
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

// Admin Products & Customers
home.get('/master/products', adminLimiter, adminOnly,
    HomeController.GetAllProducts
);

home.get('/master/costomer_data', adminLimiter, adminOnly,
    MasterController.GetCostomer
);

// Admin Quote Management
home.get('/master/quotes', adminLimiter, adminOnly,
    MasterController.GetAllQuotes
);

home.get('/master/quotes/:id', adminLimiter, adminOnly,
    MasterController.GetQuoteDetails
);

home.patch('/master/quotes/status/:id', adminLimiter, adminOnly,
    MasterController.PostUpdateQuoteStatus
);

home.post('/master/quotes/status/:id', adminLimiter, adminOnly,
    MasterController.PostUpdateQuoteStatus
);

home.delete('/master/quotes/:id', adminLimiter, adminOnly,
    MasterController.DeleteQuote
);

home.post('/master/quotes/delete/:id', adminLimiter, adminOnly,
    MasterController.DeleteQuote
);


// ==================== CUSTOMER / USER ROUTES ====================

// User Dashboard & Profile
home.get('/user', userActionLimiter, security, HomeController.GetUser);

// Change Password & Account Deletion (Strict Limiters for security)
home.post('/user/change_pass', authLimiter, security, AuthController.PostChangePassword);
home.post('/user/delete-account/send-otp', otpLimiter, security, AuthController.SendDeleteAccountOtp);
home.post('/user/delete-account/confirm', authLimiter, security, AuthController.ConfirmDeleteAccount);

// Customer Quotes
home.get('/costomer/quote/:id', userActionLimiter, security,
    HomeController.GetQuote
);

home.get('/costomer/quote', userActionLimiter, security,
    HomeController.GetQuotes
);

home.get('/costomer/quotes', userActionLimiter, security,
    HomeController.GetQuotes
);

home.post('/costomer/quote', userActionLimiter, security,
    HomeController.PostQuote
);

// Shopping Cart
home.get('/user/card', userActionLimiter, security,
    HomeController.GetCard
);

home.post('/user/card/:id', userActionLimiter, security,
    HomeController.PostCard
);

home.get('/user/card/:id', userActionLimiter, security,
    HomeController.PostCard
);

home.delete('/user/cart/:id', userActionLimiter, security,
    HomeController.DeleteCart
);

home.post('/user/delete_cart/:id', userActionLimiter, security,
    HomeController.DeleteCart
);

// Orders & Quotes
home.get('/user/orders', userActionLimiter, security,
    HomeController.GetOrders
);

home.get('/user/quotes', userActionLimiter, security,
    HomeController.GetQuotes
);

// Complaints
home.post('/user/complaint', complaintLimiter, security, HomeController.PostComplaint);

home.get('/master/complaints', adminLimiter, adminOnly, HomeController.GetComplaint);

home.get('/master/complaints/:id', adminLimiter, adminOnly, HomeController.UserComplaint);

home.patch(
    '/master/complaints/:id/status',
    adminLimiter,
    adminOnly,
    HomeController.UpdateComplaintStatus
);

home.get(
    '/user/complaints',
    userActionLimiter,
    security,
    HomeController.GetMyComplaints
);

module.exports = home;