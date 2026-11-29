const express = require('express');
const home = express.Router();

const HomeController = require('../controller/home_cotroller');
const AuthController = require('../controller/auth_controller');
const MasterController = require('../controller/master_controller');

const upload = require('../services/multer');
const { security, adminOnly } = require('../services/auth');

const complaintLimiter = require('../services/rate_limiting') ; 


// ==================== PUBLIC ROUTES ====================

home.get('/', HomeController.GetHome);

// User Authentication
home.post('/login', AuthController.PostLogin);
home.post('/send-otp', AuthController.sendOtp);
home.post('/verify-otp', AuthController.verifyOtp);
home.post('/signup', AuthController.PostSignup);

// Master / Admin Login
home.post('/master/login', MasterController.AdminLogin);

// Public Catalog & Info
home.get('/workproof', HomeController.GetWorkProofs);
home.get('/products', HomeController.GetAllProducts);
home.get('/products/setup', HomeController.GetSetup);
home.get('/products/:id', HomeController.GetDetails);

home.get('/contact', (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            companyName: 'Ezytek Clean Pvt. Ltd.',
            whatsappNumber: '9311313886'
        }
    });
});


// ==================== AUTHENTICATION ROUTES ====================

home.get('/logout', security, AuthController.Logout);
home.post('/logout', security, AuthController.Logout);


// ==================== ADMIN ROUTES ====================

// Master Dashboard
home.get('/master', adminOnly, MasterController.GetMaster);

// Product Upload
home.post('/master/upload', adminOnly,
    upload.fields([
        { name: 'main_image', maxCount: 1 },
        { name: 'images', maxCount: 10 }
    ]),
    MasterController.PostUpload
);

// Product Update (GET data + PUT/POST save)
home.get('/master/update/:id', adminOnly,
    MasterController.GetUpdateProduct
);

home.put('/master/update/:id', adminOnly,
    upload.fields([
        { name: 'main_image', maxCount: 1 },
        { name: 'images', maxCount: 10 }
    ]),
    MasterController.PostUpdateProduct
);

home.post('/master/update/:id', adminOnly,
    upload.fields([
        { name: 'main_image', maxCount: 1 },
        { name: 'images', maxCount: 10 }
    ]),
    MasterController.PostUpdateProduct
);

// WorkProof Management
home.get('/master/workproof', adminOnly,
    MasterController.GetAddWorkProof
);

home.post('/master/workproof', adminOnly,
    MasterController.PostWorkProof
);

home.delete('/master/workproof/:id', adminOnly,
    MasterController.DeleteWorkProof
);

home.post('/master/workproof/delete/:id', adminOnly,
    MasterController.DeleteWorkProof
);

// Admin Products & Customers
home.get('/master/products', adminOnly,
    HomeController.GetAllProducts
);

home.get('/master/costomer_data', adminOnly,
    MasterController.GetCostomer
);

// Admin Quote Management
home.get('/master/quotes', adminOnly,
    MasterController.GetAllQuotes
);

home.get('/master/quotes/:id', adminOnly,
    MasterController.GetQuoteDetails
);

home.patch('/master/quotes/status/:id', adminOnly,
    MasterController.PostUpdateQuoteStatus
);

home.post('/master/quotes/status/:id', adminOnly,
    MasterController.PostUpdateQuoteStatus
);

home.delete('/master/quotes/:id', adminOnly,
    MasterController.DeleteQuote
);

home.post('/master/quotes/delete/:id', adminOnly,
    MasterController.DeleteQuote
);


// ==================== CUSTOMER / USER ROUTES ====================

// User Dashboard & Profile
home.get('/user', security, HomeController.GetUser);

// Change Password (Customer & Admin authenticated users)
home.post('/user/change_pass', security, AuthController.PostChangePassword);

// Customer Quotes
home.get('/costomer/quote/:id', security,
    HomeController.GetQuote
);

home.get('/costomer/quote', security,
    HomeController.GetQuotes
);

home.get('/costomer/quotes', security,
    HomeController.GetQuotes
);

home.post('/costomer/quote', security,
    HomeController.PostQuote
);

// Shopping Cart (POST & GET दोनों सपोर्टेड ताकि पुराना फ्रंटएंड और नया ऐप दोनों चलें)
home.get('/user/card', security,
    HomeController.GetCard
);

home.post('/user/card/:id', security,
    HomeController.PostCard
);

home.get('/user/card/:id', security,
    HomeController.PostCard
);

home.delete('/user/cart/:id', security,
    HomeController.DeleteCart
);

home.post('/user/delete_cart/:id', security,
    HomeController.DeleteCart
);

// Orders & Quotes
home.get('/user/orders', security,
    HomeController.GetOrders
);

home.get('/user/quotes', security,
    HomeController.GetQuotes
);

home.post('/user/complaint', security, complaintLimiter, HomeController.PostComplaint) ;
home.get('/master/complaints', adminOnly, HomeController.GetComplaint ) ;
home.get('/master/complaints/:id', adminOnly, HomeController.UserComplaint ) ;
home.patch(
    '/master/complaints/:id/status',
    adminOnly,
    HomeController.UpdateComplaintStatus
);
home.get(
    '/user/complaints',
    security,
    HomeController.GetMyComplaints
);

module.exports = home;
