const crypto = require('crypto');
const mongoose = require('mongoose');
const Product = require('../model/upload_data');
const Quote = require('../model/quote');
const user_data = require('../model/user_data');
const WorkProof = require('../model/work_proof');
const Complaint = require('../model/complaint');
const { attachRoleInfo } = require('../services/auth');
const upload = require('../services/multer');

const COMPLAINT_STATUSES = ['Pending', 'In Progress', 'Resolved', 'Rejected'];

function generateTrackingId(prefix) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `${prefix}-${y}${m}${d}-${rand}`;
}

async function generateUniqueComplaintId() {
    for (let i = 0; i < 6; i += 1) {
        const candidate = generateTrackingId('CMP');
        const exists = await Complaint.exists({ complaintId: candidate });
        if (!exists) return candidate;
    }
    return `CMP-${Date.now().toString(36).toUpperCase()}`;
}

async function generateUniqueQuotationId() {
    for (let i = 0; i < 6; i += 1) {
        const candidate = generateTrackingId('QT');
        const exists = await Quote.exists({ quotationId: candidate });
        if (!exists) return candidate;
    }
    return `QT-${Date.now().toString(36).toUpperCase()}`;
}

function normalizeComplaintStatus(status) {
    if (status === 'Under Review') return 'In Progress';
    return COMPLAINT_STATUSES.includes(status) ? status : 'Pending';
}

function maskName(name) {
    const clean = String(name || '').trim();
    if (!clean) return 'Customer';
    if (clean.length <= 2) return clean[0] + '*';
    return clean[0] + '*'.repeat(Math.min(clean.length - 2, 5)) + clean[clean.length - 1];
}

function maskPhone(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 4) return '******';
    return '*'.repeat(Math.max(4, digits.length - 4)) + digits.slice(-4);
}

function resolveComplaintMediaPath(item) {
    const raw = typeof item === 'string' ? item : (item?.key || item?.url || '');
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    // Match S3 key or full S3 URL pointing to complaint/images/<file> or complaint/videos/<file>
    const match = trimmed.match(/(?:^|\/)complaint\/(images|videos)\/([a-zA-Z0-9._-]+)(?:\?.*)?$/);
    if (match) {
        return `/media/complaint/${match[1]}/${match[2]}`;
    }
    return trimmed;
}

function normalizeComplaintDoc(doc) {
    if (!doc) return doc;
    const rawImages = Array.isArray(doc.attachments?.images) ? doc.attachments.images : [];
    const rawVideos = Array.isArray(doc.attachments?.videos) ? doc.attachments.videos : [];
    return {
        ...doc,
        complaintId: doc.complaintId || String(doc._id).slice(-8).toUpperCase(),
        status: normalizeComplaintStatus(doc.status),
        customerName: doc.customerName || doc.userId?.userName || '',
        customerEmail: doc.customerEmail || doc.userId?.email || '',
        customerPhone: doc.customerPhone || '',
        customerAddress: doc.customerAddress || doc.userId?.city || '',
        attachments: {
            images: rawImages.map(resolveComplaintMediaPath).filter(Boolean),
            videos: rawVideos.map(resolveComplaintMediaPath).filter(Boolean)
        }
    };
}

async function returnData(category) {
    return await Product.find({
        category: category
    }).lean();
}

const categories = [
    'Automatic Car Washer',
    'High Pressure Washer',
    'Plunger Pump',
    'Dry Cleaner & Vacuum Cleaner',
    'Underbody & Top Wash Cleaner',
    'Heavy Vehicle Washing Plant',
    'Steam Cleaner',
    'ABC Setup',
    'Accessories',
    'Sweeper & Scrubber',
    'Consumable Items',
    'Other'
];

exports.GetHome = async (req, res) => {
    try {
        const data = await Promise.all(
            categories.map(category => returnData(category))
        );

        return res.status(200).json({
            success: true,
            title: 'Ezytek Clean Pvt. Ltd. | Industrial Cleaning Equipment & Washing Plants',
            description: 'Ezytek Clean is a leading manufacturer of automatic car wash plants, high pressure washers, industrial washing systems, floor scrubbers and industrial cleaning equipment in India.',
            categories: categories,
            data: data
        });

    } catch (err) {
        return res.status(500).json({
            success: false,
            message: 'Failed to fetch home products'
        });
    }
};

exports.GetDetails = async (req, res) => {
    try {
        const product_id = req.params.id;

        if (!mongoose.Types.ObjectId.isValid(product_id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid product ID format.'
            });
        }

        const de_product = await Product.findById(product_id).lean();
        if (!de_product) {
            return res.status(404).json({
                success: false,
                message: 'Product not found.'
            });
        }

        const related_products = await returnData(de_product.category);

        return res.status(200).json({
            success: true,
            data: {
                product: de_product,
                relatedProducts: related_products
            }
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: 'Internal Server Error'
        });
    }
};

exports.GetUser = async (req, res, next) => {
    try {
        if (!req.isLoggedIn || !req.user) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Unauthorized: Please login first'
            });
        }

        const user = attachRoleInfo(req.user);
        let stats = null;

        if (user?.permissions?.isStaff) {
            const [totalProducts, totalCustomers, totalOrders, totalComplaints, pendingComplaints] = await Promise.all([
                Product.countDocuments(),
                user_data.countDocuments(),
                Quote.countDocuments(),
                Complaint.countDocuments(),
                Complaint.countDocuments({ status: 'Pending' })
            ]);
            stats = { totalProducts, totalCustomers, totalOrders, totalComplaints, pendingComplaints };
        }

        return res.status(200).json({
            success: true,
            data: {
                user,
                stats
            }
        });
    } catch (err) {
        next(err);
    }
};

exports.GetAllProducts = async (req, res) => {
    try {
        // String() NoSQL Injection से बचाता है
        const categoryFilter = req.query.category ? String(req.query.category).trim() : null;
        const query = (categoryFilter && categoryFilter !== 'All') ? { category: categoryFilter } : {};
        
        const products = await Product.find(query).sort({ createdAt: -1 }).lean();

        return res.status(200).json({
            success: true,
            title: 'Industrial Equipment & Machinery Catalog | Ezytek Clean',
            selectedCategory: categoryFilter || 'All',
            count: products.length,
            data: products
        });
    } catch (err) {
        return res.status(500).json({
            success: false,
            message: 'Failed to load products. Please try again.'
        });
    }
};

exports.GetQuote = async (req, res, next) => {
    try {
        const product_id = req.params.id;
        if (product_id) {
            if (!mongoose.Types.ObjectId.isValid(product_id)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid product ID'
                });
            }
            const product = await Product.findById(product_id).lean();
            if (!product) {
                return res.status(404).json({
                    success: false,
                    message: 'Product not found'
                });
            }
            return res.status(200).json({
                success: true,
                data: product
            });
        }

        // If accessed without an ID, return user's submitted quotes
        return exports.GetQuotes(req, res, next);
    } catch (err) {
        next(err);
    }
};

exports.PostQuote = async (req, res, next) => {
    try {
        const {
            productId,
            quantity,
            name,
            companyName,
            email,
            phone,
            message
        } = req.body || {};

        // 1. Validate Product ID
        if (!productId || !mongoose.isValidObjectId(productId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Product ID'
            });
        }

        // 2. Validate Quantity
        const qty = Number(quantity);
        if (!Number.isSafeInteger(qty) || qty < 1 || qty > 100000) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Quantity (must be between 1 and 100000)'
            });
        }

        // 3. Validate Email
        const customerEmail = String(email || req.user?.email || '').trim().toLowerCase();
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (customerEmail.length > 254 || !emailRegex.test(customerEmail)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Email Address'
            });
        }

        // 4. Validate Phone
        const customerPhone = String(phone || '').trim();
        if (!/^\+?[0-9\s()-]{7,20}$/.test(customerPhone)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Phone Number'
            });
        }

        // 5. Validate required name & optional message
        const customerName = String(name ?? companyName ?? req.user?.userName ?? '').trim();
        const customerMessage = String(message || '').trim();

        if (!customerName) {
            return res.status(400).json({
                success: false,
                message: 'Name is required'
            });
        }

        if (customerName.length > 100) {
            return res.status(400).json({
                success: false,
                message: 'Name is too long'
            });
        }

        if (customerMessage.length > 1000) {
            return res.status(400).json({
                success: false,
                message: 'Message is too long'
            });
        }

        // 6. Fetch product (and optional logged-in user)
        const isAuthenticatedUser = Boolean(req.isLoggedIn && req.userId && mongoose.isValidObjectId(req.userId));
        const [userData, product] = await Promise.all([
            isAuthenticatedUser ? user_data.findById(req.userId) : Promise.resolve(null),
            Product.findById(productId)
        ]);

        if (!product) {
            return res.status(404).json({
                success: false,
                message: 'Product Not Found'
            });
        }

        // 7. Get actual price from database (Price-on-request categories use custom quote pricing)
        const isPriceOnRequest =
            product.category === 'Automatic Car Washer' ||
            product.category === 'Heavy Vehicle Washing Plant' ||
            product.finalPrice === undefined ||
            product.finalPrice === null;
        let unitPrice = null;
        let totalPrice = null;

        if (!isPriceOnRequest) {
            unitPrice = Number(product.finalPrice);

            if (!Number.isFinite(unitPrice) || unitPrice < 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid Product Price'
                });
            }

            // 8. Calculate total price on server
            totalPrice = Math.round(unitPrice * qty * 100) / 100;

            if (!Number.isSafeInteger(Math.round(totalPrice * 100))) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid Total Amount'
                });
            }
        }

        // 9. Generate unique Quotation ID and save quote (works for both guests and registered users)
        const quotationId = await generateUniqueQuotationId();
        const newQuote = await Quote.create({
            quotationId,
            user: userData ? userData._id : null,
            isGuest: !userData,
            product: product._id,
            productName: product.productName,
            unitPrice,
            quantity: qty,
            totalPrice,
            name: customerName,
            email: customerEmail,
            phone: customerPhone,
            message: customerMessage
        });

        if (userData) {
            await user_data.findByIdAndUpdate(userData._id, {
                $push: { brought: product._id }
            });
        }

        // 10. Success response
        return res.status(201).json({
            success: true,
            message: 'Quote Request Submitted Successfully',
            quotationId,
            data: newQuote
        });

    } catch (error) {
        next(error);
    }
};

exports.GetCard = async (req, res, next) => {
    try {
        if (!req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Unauthorized: Please login first'
            });
        }

        const userData = await user_data.findById(req.userId)
            .select('-password')
            .populate('card')
            .lean();

        if (!userData) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        // Filter valid products (in case any were removed from database)
        const cards = Array.isArray(userData.card)
            ? userData.card.filter(item => item && typeof item === 'object')
            : [];

        // Count user's quote requests for the tab counter
        const quoteCount = await Quote.countDocuments({
            $or: [
                { user: req.userId },
                { email: userData.email }
            ]
        });

        return res.status(200).json({
            success: true,
            pageTitle: 'My Saved Machinery & Cart | Ezytek Clean',
            cartCount: cards.length,
            quoteCount,
            data: cards
        });

    } catch (error) {
        next(error);
    }
};

exports.PostCard = async (req, res, next) => {
    try {
        if (!req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Unauthorized: Please login first'
            });
        }

        const productId = req.params.id;

        if (!productId || !mongoose.isValidObjectId(productId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Product ID'
            });
        }

        // Verify product exists before adding to cart
        const productExists = await Product.exists({ _id: productId });
        if (!productExists) {
            return res.status(404).json({
                success: false,
                message: 'Product not found'
            });
        }

        // $addToSet अपने आप चेक करता है कि पहले से मौजूद न हो (No duplicates)
        const updatedUser = await user_data.findByIdAndUpdate(
            req.userId,
            { $addToSet: { card: productId } },
            { new: true }
        ).select('card');

        if (!updatedUser) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Product added to cart',
            cartCount: updatedUser.card.length,
            data: updatedUser.card
        });

    } catch (error) {
        next(error);
    }
};

exports.DeleteCart = async (req, res, next) => {
    try {
        if (!req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Unauthorized: Please login first'
            });
        }

        const productId = req.params.id;

        if (!productId || !mongoose.isValidObjectId(productId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Product ID'
            });
        }

        const user = await user_data.findById(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        const isPresent = Array.isArray(user.card) && user.card.some(
            id => id.toString() === productId.toString()
        );

        if (!isPresent) {
            return res.status(404).json({
                success: false,
                message: 'Product not found in cart'
            });
        }

        const updatedUser = await user_data.findByIdAndUpdate(
            req.userId,
            { $pull: { card: productId } },
            { new: true }
        ).select('card');

        return res.status(200).json({
            success: true,
            message: 'Product removed from cart',
            cartCount: updatedUser.card.length,
            data: updatedUser.card
        });

    } catch (error) {
        next(error);
    }
};

exports.GetQuotes = async (req, res, next) => {
    try {
        if (!req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Unauthorized: Please login first'
            });
        }

        const user = await user_data.findById(req.userId).select('-password').lean();
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        // Fetch quotes requested by this user (by user ID or email)
        const quotes = await Quote.find({
            $or: [
                { user: req.userId },
                { email: user.email }
            ]
        })
            .populate('product')
            .sort({ createdAt: -1 })
            .lean();

        const normalizedQuotes = quotes.map((q) => ({
            ...q,
            name: q.name || q.companyName || ''
        }));

        const cartCount = Array.isArray(user.card) ? user.card.length : 0;
        const quoteCount = normalizedQuotes.length;

        return res.status(200).json({
            success: true,
            pageTitle: 'My Quotation Requests & Orders | Ezytek Clean',
            cartCount,
            quoteCount,
            data: normalizedQuotes
        });

    } catch (error) {
        next(error);
    }
};

exports.GetOrders = exports.GetQuotes;

exports.GetWorkProofs = async (req, res, next) => {
    try {
        const [workProofs, productsWithVideos] = await Promise.all([
            WorkProof.find({ isActive: true })
                .sort({ createdAt: -1 })
                .lean(),
            Product.find({
                isActive: { $ne: false },
                'videos.0': { $exists: true }
            })
                .select('productName category videos updatedAt createdAt')
                .sort({ updatedAt: -1 })
                .lean()
        ]);

        const seenUrls = new Set(
            workProofs
                .map((item) => String(item.youtubeUrl || '').trim())
                .filter(Boolean)
        );

        const productVideos = [];
        for (const prod of productsWithVideos) {
            if (!Array.isArray(prod.videos)) continue;
            prod.videos.forEach((vid, idx) => {
                const url = String(vid?.youtubeUrl || '').trim();
                if (!url || seenUrls.has(url)) return;
                seenUrls.add(url);
                productVideos.push({
                    _id: `product-${prod._id}-${idx}`,
                    youtubeUrl: url,
                    title: prod.productName,
                    description: String(vid?.description || '').trim(),
                    productId: prod._id,
                    category: prod.category,
                    source: 'product',
                    isActive: true,
                    createdAt: prod.updatedAt || prod.createdAt
                });
            });
        }

        const combined = [...workProofs, ...productVideos];

        return res.status(200).json({
            success: true,
            count: combined.length,
            data: combined
        });
    } catch (err) {
        next(err);
    }
};

exports.GetSetup = (req, res) => {
    return res.status(200).json({
        success: true,
        data: {
            pageTitle: 'Turnkey Car-Washing Setup — Coming Soon | Ezytek Clean',
            whatsappNumber: '9311313886'
        }
    });
};


exports.PostComplaint = async (req, res) => {
    const uploadedImages = Array.isArray(req.files?.images) ? req.files.images : [];
    const uploadedVideos = Array.isArray(req.files?.videos) ? req.files.videos : [];
    const uploadedKeys = [
        ...uploadedImages.map((f) => f.key),
        ...uploadedVideos.map((f) => f.key)
    ].filter(Boolean);

    const cleanupUploads = async () => {
        if (uploadedKeys.length > 0 && typeof upload.deleteS3Keys === 'function') {
            await upload.deleteS3Keys(uploadedKeys);
        }
    };

    try {
        const body = req.body || {};
        const isAuthenticatedUser = Boolean(req.isLoggedIn && req.userId && mongoose.isValidObjectId(req.userId));
        const loggedInUser = isAuthenticatedUser ? req.user : null;

        const customerPhone = String(body.customerPhone || body.phone || body.mobile || '').trim();
        const customerName = String(body.customerName || body.name || loggedInUser?.userName || '').trim();
        const customerEmail = String(body.customerEmail || body.email || loggedInUser?.email || '').trim().toLowerCase();
        const customerAddress = String(body.customerAddress || body.address || loggedInUser?.city || '').trim();

        // Mobile number is mandatory for ALL users (registered & unregistered)
        if (!/^\+?[0-9\s()-]{7,20}$/.test(customerPhone)) {
            await cleanupUploads();
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid mobile number.'
            });
        }

        // Unregistered (guest) users must also provide Name, Email, and Address
        if (!isAuthenticatedUser) {
            if (!customerName || customerName.length < 2) {
                await cleanupUploads();
                return res.status(400).json({
                    success: false,
                    message: 'Name is required for unregistered complaints.'
                });
            }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail) || customerEmail.length > 254) {
                await cleanupUploads();
                return res.status(400).json({
                    success: false,
                    message: 'Please enter a valid email address.'
                });
            }
            if (!customerAddress || customerAddress.length < 3) {
                await cleanupUploads();
                return res.status(400).json({
                    success: false,
                    message: 'Address is required for unregistered complaints.'
                });
            }
        }

        if (uploadedImages.length > 5) {
            await cleanupUploads();
            return res.status(400).json({
                success: false,
                message: 'Maximum 5 images are allowed per complaint.'
            });
        }
        if (uploadedVideos.length > 2) {
            await cleanupUploads();
            return res.status(400).json({
                success: false,
                message: 'Maximum 2 videos are allowed per complaint.'
            });
        }

        const complaintType = String(body.complaintType || 'Product / Parts Issue').trim();
        const productNumber = String(body.productNumber || body.quotationId || '').trim();
        const complaintId = await generateUniqueComplaintId();

        const complaint = await Complaint.create({
            complaintId,
            userId: isAuthenticatedUser ? req.userId : null,
            isGuest: !isAuthenticatedUser,
            customerName,
            customerEmail,
            customerPhone,
            customerAddress,
            complaintType,
            productCategory: body.productCategory ? String(body.productCategory).trim() : undefined,
            productName: body.productName ? String(body.productName).trim() : undefined,
            quotationId: productNumber || undefined,
            description: String(body.description || '').trim(),
            attachments: {
                images: uploadedImages.map((f) => ({
                    url: f.location,
                    key: f.key,
                    size: f.size || 0
                })),
                videos: uploadedVideos.map((f) => ({
                    url: f.location,
                    key: f.key,
                    contentType: f.contentType || 'video/mp4',
                    size: f.size || 0
                }))
            }
        });

        return res.status(201).json({
            success: true,
            message: 'Complaint Registered Successfully',
            complaintId,
            complaint: normalizeComplaintDoc(complaint.toObject())
        });

    } catch (error) {
        await cleanupUploads();

        return res.status(
            error.name === 'ValidationError' ? 400 : 500
        ).json({
            success: false,
            message: error.name === 'ValidationError'
                ? error.message
                : 'Internal Server Error'
        });
    }
};

exports.GetMyComplaints = async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
        const skip = (page - 1) * limit;

        const filter = req.user?.email
            ? { $or: [{ userId: req.userId }, { customerEmail: String(req.user.email).toLowerCase() }] }
            : { userId: req.userId };

        const [complaints, totalComplaints] = await Promise.all([
            Complaint.find(filter)
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Complaint.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            pagination: {
                currentPage: page,
                limit,
                totalComplaints,
                totalPages: Math.ceil(totalComplaints / limit),
                hasNextPage: page * limit < totalComplaints,
                hasPrevPage: page > 1
            },
            complaints: complaints.map(normalizeComplaintDoc)
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Internal Server Error'
        });
    }
};

exports.GetComplaint = async (req, res) => {
    try {
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
        const skip = (page - 1) * limit;

        const query = {};
        const statusParam = req.query.status ? String(req.query.status).trim() : '';
        if (statusParam && statusParam !== 'All' && COMPLAINT_STATUSES.includes(statusParam)) {
            query.status = statusParam === 'In Progress' ? { $in: ['In Progress', 'Under Review'] } : statusParam;
        }
        const search = req.query.search ? String(req.query.search).trim() : '';
        if (search) {
            const safeRegex = new RegExp(search.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&'), 'i');
            query.$or = [
                { complaintId: safeRegex },
                { customerName: safeRegex },
                { customerEmail: safeRegex },
                { customerPhone: safeRegex },
                { productName: safeRegex },
                { quotationId: safeRegex },
                { description: safeRegex }
            ];
        }

        const [complaints, totalComplaints] = await Promise.all([
            Complaint.find(query)
                .populate('userId', 'userName email city')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Complaint.countDocuments(query)
        ]);

        const totalPages = Math.ceil(totalComplaints / limit);

        return res.status(200).json({
            success: true,
            pagination: {
                currentPage: page,
                limit,
                totalComplaints,
                totalPages,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1
            },
            complaints: complaints.map(normalizeComplaintDoc)
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

exports.UserComplaint = async (req, res) => {
    try {
        const param = String(req.params.id || '').trim();
        let complaint = null;

        if (mongoose.Types.ObjectId.isValid(param)) {
            complaint = await Complaint.findById(param)
                .populate('userId', 'userName email city')
                .lean();
        }
        if (!complaint) {
            complaint = await Complaint.findOne({ complaintId: param.toUpperCase() })
                .populate('userId', 'userName email city')
                .lean();
        }

        if (!complaint) {
            return res.status(404).json({
                success: false,
                message: 'Complaint Not Found'
            });
        }

        return res.status(200).json({
            success: true,
            complaint: normalizeComplaintDoc(complaint)
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

exports.UpdateComplaintStatus = async (req, res) => {
    try {
        const { status, resolutionNote } = req.body || {};

        if (!COMPLAINT_STATUSES.includes(status)) {
            return res.status(400).json({
                success: false,
                message: `Invalid Complaint Status. Allowed: ${COMPLAINT_STATUSES.join(', ')}`
            });
        }

        const updatePayload = {
            status,
            updatedBy: req.user?.email || req.user?.userName || 'Staff'
        };
        if (typeof resolutionNote !== 'undefined') {
            updatePayload.resolutionNote = String(resolutionNote || '').trim().slice(0, 1000);
        }

        const filter = mongoose.Types.ObjectId.isValid(req.params.id)
            ? { _id: req.params.id }
            : { complaintId: String(req.params.id || '').trim().toUpperCase() };

        const complaint = await Complaint.findOneAndUpdate(
            filter,
            updatePayload,
            {
                returnDocument: 'after',
                runValidators: true
            }
        ).populate('userId', 'userName email city').lean();

        if (!complaint) {
            return res.status(404).json({
                success: false,
                message: 'Complaint Not Found'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'Complaint Status Updated Successfully',
            complaint: normalizeComplaintDoc(complaint)
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

// Public Rate-Limited Tracking by Unique Complaint ID (CMP-...)
exports.TrackComplaint = async (req, res) => {
    try {
        const rawId = String(req.params.id || '').trim().toUpperCase();
        if (!rawId || rawId.length < 4 || rawId.length > 40) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid Complaint ID (e.g. CMP-20261228-A1B2C3).'
            });
        }

        let complaint = await Complaint.findOne({ complaintId: rawId })
            .populate('userId', 'userName')
            .lean();

        if (!complaint && mongoose.Types.ObjectId.isValid(rawId.toLowerCase())) {
            complaint = await Complaint.findById(rawId.toLowerCase())
                .populate('userId', 'userName')
                .lean();
        }

        if (!complaint) {
            return res.status(404).json({
                success: false,
                message: 'No complaint found with that Complaint ID.'
            });
        }

        const normalized = normalizeComplaintDoc(complaint);
        return res.status(200).json({
            success: true,
            data: {
                complaintId: normalized.complaintId,
                status: normalized.status,
                complaintType: normalized.complaintType,
                productCategory: normalized.productCategory || '',
                productName: normalized.productName || '',
                productNumber: normalized.quotationId || '',
                description: normalized.description,
                resolutionNote: normalized.resolutionNote || '',
                attachments: normalized.attachments,
                customerName: maskName(normalized.customerName),
                customerPhone: maskPhone(normalized.customerPhone),
                createdAt: normalized.createdAt,
                updatedAt: normalized.updatedAt
            }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Could not look up complaint status.'
        });
    }
};

// Public Rate-Limited Tracking by Unique Quotation ID (QT-...)
exports.TrackQuotation = async (req, res) => {
    try {
        const rawId = String(req.params.id || '').trim().toUpperCase();
        if (!rawId || rawId.length < 4 || rawId.length > 40) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid Quotation ID (e.g. QT-20261228-A1B2C3).'
            });
        }

        let quote = await Quote.findOne({ quotationId: rawId }).lean();
        if (!quote && mongoose.Types.ObjectId.isValid(rawId.toLowerCase())) {
            quote = await Quote.findById(rawId.toLowerCase()).lean();
        }

        if (!quote) {
            return res.status(404).json({
                success: false,
                message: 'No quotation found with that Quotation ID.'
            });
        }

        return res.status(200).json({
            success: true,
            data: {
                quotationId: quote.quotationId || String(quote._id).slice(-8).toUpperCase(),
                status: quote.status || 'Pending',
                productName: quote.productName,
                quantity: quote.quantity,
                unitPrice: quote.unitPrice ?? null,
                totalPrice: quote.totalPrice ?? null,
                adminNotes: quote.adminNotes || '',
                name: maskName(quote.name || quote.companyName),
                phone: maskPhone(quote.phone),
                createdAt: quote.createdAt,
                updatedAt: quote.updatedAt
            }
        });
    } catch (error) {
        return res.status(500).json({
            success: false,
            message: 'Could not look up quotation status.'
        });
    }
};

// Secure S3 Media Proxy for Complaint Images & Videos (works even when S3 `complaint/` prefix is private)
exports.GetComplaintMedia = async (req, res) => {
    try {
        const { folder, filename } = req.params;
        const s3Response = await upload.getComplaintMediaObject(folder, filename, req.headers.range);

        const contentType = s3Response.ContentType || (folder === 'images' ? 'image/webp' : 'video/mp4');
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'private, max-age=86400');

        if (s3Response.ContentLength != null) {
            res.setHeader('Content-Length', String(s3Response.ContentLength));
        }
        if (s3Response.ContentRange) {
            res.setHeader('Content-Range', s3Response.ContentRange);
            res.status(206);
        } else {
            res.status(200);
        }

        if (s3Response.Body && typeof s3Response.Body.pipe === 'function') {
            s3Response.Body.on('error', () => {
                if (!res.headersSent) res.status(500).end();
            });
            s3Response.Body.pipe(res);
            return;
        }

        const bytes = await s3Response.Body.transformToByteArray();
        res.end(Buffer.from(bytes));
    } catch (error) {
        const status = error?.status || (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NoSuchKey' ? 404 : 500);
        return res.status(status).json({
            success: false,
            message: status === 404 ? 'Attachment not found.' : 'Could not load attachment.'
        });
    }
};

