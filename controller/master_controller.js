const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const Product = require('../model/upload_data');
const WorkProof = require('../model/work_proof');
const Quote = require('../model/quote');
const Complaint = require('../model/complaint');
const user_data = require('../model/user_data');
const { ALL_ROLES, attachRoleInfo, getPrimaryRole, normalizeRoles } = require('../services/auth');

const PRICE_ON_REQUEST_CATEGORIES = new Set([
    'Automatic Car Washer',
    'Heavy Vehicle Washing Plant'
]);

// Helper: Regex के विशेष अक्षरों को सुरक्षित करने के लिए (ReDoS सुरक्षा)
const escapeRegex = (text) => String(text).replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');

// Helper: Product videos (YouTube URL + description) safely extract करने के लिए
function parseProductVideos(body) {
    if (body.videos !== undefined) {
        let parsed = body.videos;
        if (typeof parsed === 'string') {
            try { parsed = JSON.parse(parsed); } catch (_) { parsed = []; }
        }
        if (Array.isArray(parsed)) {
            return parsed
                .map((v) => ({
                    youtubeUrl: String(v?.youtubeUrl || v?.url || v?.link || '').trim(),
                    description: String(v?.description || v?.desc || '').trim()
                }))
                .filter((v) => v.youtubeUrl || v.description);
        }
        return [];
    }

    let rawUrls = body.videoUrls || body['videoUrls[]'];
    let rawDescs = body.videoDescriptions || body['videoDescriptions[]'];
    if (rawUrls === undefined && rawDescs === undefined) return undefined;

    if (typeof rawUrls === 'string') {
        try { rawUrls = JSON.parse(rawUrls); } catch (_) { rawUrls = [rawUrls]; }
    }
    if (typeof rawDescs === 'string') {
        try { rawDescs = JSON.parse(rawDescs); } catch (_) { rawDescs = [rawDescs]; }
    }
    const urlsArr = Array.isArray(rawUrls) ? rawUrls : (rawUrls ? [rawUrls] : []);
    const descsArr = Array.isArray(rawDescs) ? rawDescs : (rawDescs ? [rawDescs] : []);
    return urlsArr
        .map((url, idx) => ({
            youtubeUrl: String(url || '').trim(),
            description: String(descsArr[idx] || '').trim()
        }))
        .filter((v) => v.youtubeUrl || v.description);
}

// Helper: JWT Token जनरेट करने और Web Cookie सेट करने के लिए
const issueAdminToken = (res, payload) => {
    if (!process.env.JWT_SECRET_KEY) {
        throw new Error('JWT_SECRET_KEY is missing in environment variables.');
    }

    const token = jwt.sign(
        payload,
        process.env.JWT_SECRET_KEY,
        { expiresIn: '7d' }
    );

    res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    });

    return token;
};

// ─── Staff / Admin Dashboard Overview ───────────────────────────────────────
exports.GetMaster = async (req, res, next) => {
    try {
        const [
            totalProducts,
            totalCustomers,
            totalQuotes,
            pendingQuotes,
            totalComplaints,
            pendingComplaints,
            inProgressComplaints
        ] = await Promise.all([
            Product.countDocuments(),
            user_data.countDocuments(),
            Quote.countDocuments(),
            Quote.countDocuments({ status: 'Pending' }),
            Complaint.countDocuments(),
            Complaint.countDocuments({ status: 'Pending' }),
            Complaint.countDocuments({ status: { $in: ['In Progress', 'Under Review'] } })
        ]);

        return res.status(200).json({
            success: true,
            data: {
                admin: attachRoleInfo(req.user || { role: 'Admin', roles: ['Admin'] }),
                stats: {
                    totalProducts,
                    totalCustomers,
                    totalQuotes,
                    pendingQuotes,
                    totalComplaints,
                    pendingComplaints,
                    inProgressComplaints
                }
            }
        });
    } catch (err) {
        next(err);
    }
};

// ─── Admin Login (Web Cookie + App Bearer Token) ────────────────────────────
exports.AdminLogin = async (req, res, next) => {
    try {
        const { email, password } = req.body || {};

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Please enter both email and password.'
            });
        }

        const masterId = String(process.env.MASTER_ID || '').trim().toLowerCase();
        const masterPass = String(process.env.MASTER_PASS || '');

        if (!masterId || !masterPass) {
            return res.status(500).json({
                success: false,
                message: 'Server authentication configuration error.'
            });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const rawPassword = String(password);

        if (normalizedEmail !== masterId || rawPassword !== masterPass) {
            return res.status(401).json({
                success: false,
                message: 'Invalid admin credentials.'
            });
        }

        // डेटाबेस में Admin अकाउंट ढूंढें (यदि मौजूद हो), वरना मास्टर पेलोड बनाएं
        const adminUser = await user_data.findOne({ email: normalizedEmail }).select('-password').lean();
        const tokenPayload = adminUser
            ? { userId: adminUser._id, role: 'Admin', tokenVersion: adminUser.tokenVersion ?? 0 }
            : { role: 'Admin', isMaster: true, email: normalizedEmail };

        const token = issueAdminToken(res, tokenPayload);

        return res.status(200).json({
            success: true,
            message: 'Admin login successful!',
            token,
            user: attachRoleInfo(adminUser || {
                userName: 'Master Admin',
                email: normalizedEmail,
                role: 'Admin',
                roles: ['Admin'],
                isMaster: true
            })
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'An error occurred during admin sign in. Please try again.'
        });
    }
};

// ─── POST: Upload New Product ───────────────────────────────────────────────
exports.PostUpload = async (req, res, next) => {
    const body = req.body || {};

    // Safely extract specifications (supports both techKeys and techKeys[] or JSON string from App)
    let rawKeys = body.techKeys || body['techKeys[]'] || [];
    let rawVals = body.techValues || body['techValues[]'] || [];

    if (typeof rawKeys === 'string') {
        try { rawKeys = JSON.parse(rawKeys); } catch (_) { rawKeys = [rawKeys]; }
    }
    if (typeof rawVals === 'string') {
        try { rawVals = JSON.parse(rawVals); } catch (_) { rawVals = [rawVals]; }
    }

    const keysArr = Array.isArray(rawKeys) ? rawKeys : [rawKeys];
    const valsArr = Array.isArray(rawVals) ? rawVals : [rawVals];

    // Safely extract image URLs (new S3 upload or retained)
    let main_image = null;
    if (req.files?.main_image?.length > 0) {
        const file = req.files.main_image[0];
        main_image = file.location || file.key || file.filename || null;
    } else if (body.existing_main_image) {
        main_image = Array.isArray(body.existing_main_image) ? body.existing_main_image[0] : body.existing_main_image;
    }

    let images = [];
    if (req.files?.images?.length > 0) {
        images = req.files.images.map(file => file.location || file.key || file.filename).filter(Boolean);
    }
    if (images.length === 0 && body.existing_images) {
        images = Array.isArray(body.existing_images) ? body.existing_images : [body.existing_images];
    }

    try {
        // Build specifications array (supports direct technical_specification JSON array from mobile app too)
        let technical_specification = [];
        if (body.technical_specification) {
            const parsedSpecs = typeof body.technical_specification === 'string'
                ? JSON.parse(body.technical_specification)
                : body.technical_specification;
            if (Array.isArray(parsedSpecs)) {
                technical_specification = parsedSpecs
                    .map(s => ({ key: String(s?.key || '').trim(), value: String(s?.value || '').trim() }))
                    .filter(s => s.key || s.value);
            }
        } else {
            technical_specification = keysArr
                .map((k, i) => ({ key: String(k || '').trim(), value: String(valsArr[i] || '').trim() }))
                .filter(s => s.key || s.value);
        }

        // Save new product (Price-on-request categories do not require price/finalPrice)
        const isPriceOnRequest = PRICE_ON_REQUEST_CATEGORIES.has(body.category);
        const productPrice = isPriceOnRequest ? undefined : (body.price !== undefined && body.price !== '' ? Number(body.price) : undefined);
        const productDiscount = isPriceOnRequest ? 0 : (body.discount !== undefined && body.discount !== '' ? Number(body.discount) : 0);
        const productFinalPrice = isPriceOnRequest ? undefined : (body.finalPrice !== undefined && body.finalPrice !== '' ? Number(body.finalPrice) : productPrice);

        const videos = parseProductVideos(body) || [];

        const product = new Product({
            productName: body.productName,
            category: body.category,
            price: productPrice,
            discount: productDiscount,
            finalPrice: productFinalPrice,
            description: body.description,
            specifications: typeof body.specifications === 'string' ? body.specifications.trim() : '',
            technical_specification,
            videos,
            images,
            main_image
        });

        const savedProduct = await product.save();

        return res.status(201).json({
            success: true,
            message: 'Product uploaded successfully!',
            data: savedProduct
        });

    } catch (err) {
        const errorMessages = err.name === 'ValidationError'
            ? Object.values(err.errors).map(e => e.message)
            : [err.message || 'Failed to upload product. Please check your inputs.'];

        return res.status(400).json({
            success: false,
            message: errorMessages[0],
            errors: errorMessages
        });
    }
};

// ─── GET: Fetch Product Data for Editing ────────────────────────────────────
exports.GetUpdateProduct = async (req, res, next) => {
    try {
        const productId = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Product ID format.'
            });
        }

        const product = await Product.findById(productId).lean();
        if (!product) {
            return res.status(404).json({
                success: false,
                message: 'Product not found.'
            });
        }

        return res.status(200).json({
            success: true,
            data: product
        });
    } catch (err) {
        next(err);
    }
};

// ─── PUT/POST: Save Updated Product ─────────────────────────────────────────
exports.PostUpdateProduct = async (req, res, next) => {
    const productId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(productId)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid Product ID format.'
        });
    }

    const body = req.body || {};
    let rawKeys = body.techKeys || body['techKeys[]'] || [];
    let rawVals = body.techValues || body['techValues[]'] || [];

    if (typeof rawKeys === 'string') {
        try { rawKeys = JSON.parse(rawKeys); } catch (_) { rawKeys = [rawKeys]; }
    }
    if (typeof rawVals === 'string') {
        try { rawVals = JSON.parse(rawVals); } catch (_) { rawVals = [rawVals]; }
    }

    const keysArr = Array.isArray(rawKeys) ? rawKeys : [rawKeys];
    const valsArr = Array.isArray(rawVals) ? rawVals : [rawVals];

    let main_image = body.existing_main_image || null;
    if (Array.isArray(main_image)) main_image = main_image[0];
    if (req.files?.main_image?.length > 0) {
        const file = req.files.main_image[0];
        main_image = file.location || file.key || file.filename || null;
    }

    let images = [];
    if (req.files?.images?.length > 0) {
        images = req.files.images.map(f => f.location || f.key || f.filename).filter(Boolean);
    }
    if (images.length === 0 && body.existing_images) {
        images = Array.isArray(body.existing_images) ? body.existing_images : [body.existing_images];
    }

    try {
        let technical_specification = [];
        if (body.technical_specification) {
            const parsedSpecs = typeof body.technical_specification === 'string'
                ? JSON.parse(body.technical_specification)
                : body.technical_specification;
            if (Array.isArray(parsedSpecs)) {
                technical_specification = parsedSpecs
                    .map(s => ({ key: String(s?.key || '').trim(), value: String(s?.value || '').trim() }))
                    .filter(s => s.key || s.value);
            }
        } else {
            technical_specification = keysArr
                .map((k, i) => ({ key: String(k || '').trim(), value: String(valsArr[i] || '').trim() }))
                .filter(s => s.key || s.value);
        }

        const product = await Product.findById(productId);
        if (!product) {
            return res.status(404).json({
                success: false,
                message: 'Product not found.'
            });
        }

        const nextCategory = typeof body.category === 'string' ? body.category.trim() : product.category;
        const isPriceOnRequest = PRICE_ON_REQUEST_CATEGORIES.has(nextCategory);

        const videos = parseProductVideos(body);

        product.productName = body.productName;
        product.category = nextCategory;
        product.description = body.description;
        product.specifications = typeof body.specifications === 'string' ? body.specifications.trim() : '';
        product.technical_specification = technical_specification;
        if (videos !== undefined) {
            product.videos = videos;
            product.markModified('videos');
        }
        if (main_image) product.main_image = main_image;
        if (images.length > 0) product.images = images;

        if (isPriceOnRequest) {
            product.price = undefined;
            product.discount = 0;
            product.finalPrice = undefined;
        } else {
            const parsedPrice = body.price !== undefined && body.price !== '' ? Number(body.price) : undefined;
            const parsedDiscount = body.discount !== undefined && body.discount !== '' ? Number(body.discount) : 0;
            product.price = parsedPrice;
            product.discount = parsedDiscount;
            product.finalPrice = (body.finalPrice !== undefined && body.finalPrice !== '')
                ? Number(body.finalPrice)
                : (parsedPrice !== undefined && Number.isFinite(parsedPrice)
                    ? Math.max(0, Number((parsedPrice - (parsedPrice * (parsedDiscount / 100))).toFixed(0)))
                    : undefined);
        }

        const updatedProduct = await product.save();

        return res.status(200).json({
            success: true,
            message: 'Product updated successfully!',
            data: updatedProduct
        });
    } catch (err) {
        const errorMessages = err.name === 'ValidationError'
            ? Object.values(err.errors).map(e => e.message)
            : [err.message || 'Failed to update product.'];

        return res.status(400).json({
            success: false,
            message: errorMessages[0],
            errors: errorMessages
        });
    }
};

exports.UpdateProduct = exports.PostUpdateProduct;

// ─── WorkProof: Admin Manage Work Proofs ────────────────────────────────────
exports.GetAddWorkProof = async (req, res, next) => {
    try {
        const proofs = await WorkProof.find().sort({ createdAt: -1 }).lean();
        return res.status(200).json({
            success: true,
            count: proofs.length,
            data: proofs
        });
    } catch (err) {
        next(err);
    }
};

exports.PostWorkProof = async (req, res, next) => {
    try {
        const { youtubeUrl, title, description } = req.body || {};
        if (!youtubeUrl || !title) {
            return res.status(400).json({
                success: false,
                message: 'YouTube URL and Title are required.'
            });
        }

        const trimmedUrl = String(youtubeUrl).trim();
        const trimmedTitle = String(title).trim();

        if (trimmedTitle.length > 200) {
            return res.status(400).json({
                success: false,
                message: 'Title is too long (max 200 characters).'
            });
        }

        const newProof = await WorkProof.create({
            youtubeUrl: trimmedUrl,
            title: trimmedTitle,
            description: (description ? String(description) : '').trim()
        });

        return res.status(201).json({
            success: true,
            message: 'Work proof added successfully!',
            data: newProof
        });
    } catch (err) {
        next(err);
    }
};

exports.DeleteWorkProof = async (req, res, next) => {
    try {
        const proofId = req.params.id;
        if (!mongoose.Types.ObjectId.isValid(proofId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Work Proof ID.'
            });
        }

        const deleted = await WorkProof.findByIdAndDelete(proofId);
        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Work proof not found.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Work proof deleted successfully.'
        });
    } catch (err) {
        next(err);
    }
};

// ─── Registered Users & Customers List ─────────────────────────────────────
exports.GetCostomer = async (req, res, next) => {
    try {
        const users = await user_data.find({})
            .select('-password')
            .sort({ createdAt: -1 })
            .lean();

        const enriched = users.map((u) => attachRoleInfo(u));

        return res.status(200).json({
            success: true,
            count: enriched.length,
            data: enriched
        });
    } catch (err) {
        next(err);
    }
};

// ─── Admin Only: Assign / Update Multiple Roles for a Registered User ──────
exports.UpdateUserRoles = async (req, res, next) => {
    try {
        const targetId = req.params.id;
        if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid User ID.'
            });
        }

        const rawRoles = req.body?.roles;
        if (!Array.isArray(rawRoles) || rawRoles.length === 0) {
            return res.status(400).json({
                success: false,
                message: `Please select at least one valid role: ${ALL_ROLES.join(', ')}`
            });
        }

        const invalid = rawRoles.filter((r) => !ALL_ROLES.includes(String(r || '').trim()));
        if (invalid.length > 0) {
            return res.status(400).json({
                success: false,
                message: `Invalid role(s): ${invalid.join(', ')}`
            });
        }

        const nextRoles = normalizeRoles(rawRoles, null);
        const nextPrimaryRole = getPrimaryRole(nextRoles);

        // Prevent logged-in DB Admin from removing their own Admin role
        if (req.userId && String(req.userId) === String(targetId) && !nextRoles.includes('Admin')) {
            return res.status(400).json({
                success: false,
                message: 'You cannot remove your own Admin role.'
            });
        }

        const updatedUser = await user_data.findByIdAndUpdate(
            targetId,
            { roles: nextRoles, role: nextPrimaryRole },
            { returnDocument: 'after', runValidators: true }
        ).select('-password').lean();

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found.'
            });
        }

        return res.status(200).json({
            success: true,
            message: `Roles updated to ${nextRoles.join(', ')}`,
            data: attachRoleInfo(updatedUser)
        });
    } catch (err) {
        next(err);
    }
};

// ============================================================
// ─── ADMIN QUOTE MANAGEMENT ─────────────────────────────────
// ============================================================

// ─── 1. GET: List All Quotes with Filters, Stats & Search ───
exports.GetAllQuotes = async (req, res, next) => {
    try {
        const status = req.query.status ? String(req.query.status).trim() : 'all';
        const search = req.query.search ? String(req.query.search).trim() : '';

        // Build dynamic query
        let query = {};
        const validStatuses = ['Pending', 'Approved'];
        if (status && status !== 'all' && validStatuses.includes(status)) {
            query.status = status;
        }

        if (search) {
            const searchRegex = new RegExp(escapeRegex(search), 'i');
            query.$or = [
                { quotationId: searchRegex },
                { productName: searchRegex },
                { name: searchRegex },
                { companyName: searchRegex },
                { email: searchRegex },
                { phone: searchRegex }
            ];
        }

        // Fetch populated quotes list & allQuotes stats in parallel
        const [quotes, allQuotes] = await Promise.all([
            Quote.find(query)
                .populate('user', 'userName email city phone role')
                .populate('product', 'productName category price discount finalPrice main_image specifications')
                .sort({ createdAt: -1 })
                .lean(),
            Quote.find().select('status totalPrice').lean()
        ]);

        const stats = {
            totalQuotes: allQuotes.length,
            pending: allQuotes.filter(q => q.status === 'Pending').length,
            contacted: allQuotes.filter(q => q.status === 'Contacted').length,
            approved: allQuotes.filter(q => q.status === 'Approved').length,
            rejected: allQuotes.filter(q => q.status === 'Rejected').length,
            completed: allQuotes.filter(q => q.status === 'Completed').length,
            totalValue: allQuotes.reduce((acc, q) => acc + (q.totalPrice || 0), 0),
            approvedValue: allQuotes.filter(q => q.status === 'Approved').reduce((acc, q) => acc + (q.totalPrice || 0), 0)
        };

        const normalizedQuotes = quotes.map((q) => ({
            ...q,
            name: q.name || q.companyName || ''
        }));

        return res.status(200).json({
            success: true,
            currentStatus: status,
            searchQuery: search,
            stats,
            count: normalizedQuotes.length,
            data: normalizedQuotes
        });
    } catch (err) {
        next(err);
    }
};

// ─── 2. GET: Single Quote Details ───────────────────────────
exports.GetQuoteDetails = async (req, res, next) => {
    try {
        const quoteId = req.params.id;
        if (!quoteId || !mongoose.Types.ObjectId.isValid(quoteId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Quote Reference ID.'
            });
        }

        const quote = await Quote.findById(quoteId)
            .populate('user', 'userName email city phone role createdAt')
            .populate('product', 'productName category price discount finalPrice main_image images specifications technical_specification description')
            .lean();

        if (!quote) {
            return res.status(404).json({
                success: false,
                message: 'The requested Quote was not found in our records.'
            });
        }

        return res.status(200).json({
            success: true,
            data: {
                ...quote,
                name: quote.name || quote.companyName || ''
            }
        });
    } catch (err) {
        next(err);
    }
};

// ─── 3. PATCH/POST: Update Quote Status ─────────────────────
exports.PostUpdateQuoteStatus = async (req, res, next) => {
    try {
        const quoteId = req.params.id;
        const { status, adminNotes } = req.body || {};

        if (!quoteId || !mongoose.Types.ObjectId.isValid(quoteId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Quote Reference ID.'
            });
        }

        const validStatuses = ['Pending', 'Approved'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid status provided. Allowed options: ${validStatuses.join(', ')}`
            });
        }

        const updateData = { status };
        if (typeof adminNotes !== 'undefined') {
            updateData.adminNotes = String(adminNotes).trim();
        }

        const updatedQuote = await Quote.findByIdAndUpdate(
            quoteId,
            updateData,
            { returnDocument: 'after', runValidators: true }
        );

        if (!updatedQuote) {
            return res.status(404).json({
                success: false,
                message: 'Quote not found in database.'
            });
        }

        return res.status(200).json({
            success: true,
            message: `Quote #${quoteId.slice(-6).toUpperCase()} status successfully updated to "${status}".`,
            data: updatedQuote
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err.message || 'Failed to update quote status.'
        });
    }
};

// ─── 4. DELETE/POST: Delete Quote Record ────────────────────
exports.DeleteQuote = async (req, res, next) => {
    try {
        const quoteId = req.params.id;

        if (!quoteId || !mongoose.Types.ObjectId.isValid(quoteId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Quote Reference ID.'
            });
        }

        const deleted = await Quote.findByIdAndDelete(quoteId);
        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Quote not found or already removed.'
            });
        }

        return res.status(200).json({
            success: true,
            message: `Quote #${quoteId.slice(-6).toUpperCase()} was permanently removed.`
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: err.message || 'Failed to delete quote.'
        });
    }
};

