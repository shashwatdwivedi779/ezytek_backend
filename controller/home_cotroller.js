const mongoose = require('mongoose');
const Product = require('../model/upload_data');
const Quote = require('../model/quote');
const user_data = require('../model/user_data');
const WorkProof = require('../model/work_proof');
const Complaint = require('../model/complaint') ;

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
        console.error('Error Fetching Products:', err);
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
        console.error('Error in GetDetails:', err);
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

        const user = req.user;
        let stats = null;

        if (user.role === 'Admin') {
            const [totalProducts, totalCustomers, totalOrders] = await Promise.all([
                Product.countDocuments(),
                user_data.countDocuments({ role: 'Customer' }),
                Quote.countDocuments()
            ]);
            stats = { totalProducts, totalCustomers, totalOrders };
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
        console.error('Error in GetAllProducts:', err);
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
        console.error('Error in GetQuote:', err);
        next(err);
    }
};

exports.PostQuote = async (req, res, next) => {
    try {
        if (!req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Unauthorized: Please login first'
            });
        }

        const {
            productId,
            quantity,
            name,
            companyName,
            email,
            phone,
            message
        } = req.body;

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
        const customerEmail = String(email || '').trim().toLowerCase();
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
        const customerName = String(name ?? companyName ?? '').trim();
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

        // 6. Fetch user & actual product from database in parallel
        const [userData, product] = await Promise.all([
            user_data.findById(req.userId),
            Product.findById(productId)
        ]);

        if (!userData) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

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

        // 9. Save quote
        const newQuote = await Quote.create({
            user: req.userId,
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

        // Product ID ko save kiya user ke DB me
        await user_data.findByIdAndUpdate(req.userId, {
            $push: { brought: product._id }
        });

        // 10. Success response
        return res.status(201).json({
            success: true,
            message: 'Quote Request Submitted Successfully',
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
        console.error('Error in GetCard:', error);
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
        console.error('Error in PostCard:', error);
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
        console.error('Error in DeleteCart:', error);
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
        console.error('Error in GetQuotes:', error);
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
    try {

        const complaint = await Complaint.create({
            userId: req.userId,

            complaintType: req.body.complaintType,
            productCategory: req.body.productCategory,
            productName: req.body.productName,
            quotationId: req.body.quotationId,
            description: req.body.description

            // Status automatically Pending rahega
        });

        return res.status(201).json({
            success: true,
            message: "Complaint Registered Successfully",
            complaint
        });

    } catch (error) {

        console.error("PostComplaint Error:", error);

        return res.status(
            error.name === 'ValidationError' ? 400 : 500
        ).json({
            success: false,
            message: error.name === 'ValidationError'
                ? error.message
                : "Internal Server Error"
        });
    }
};

exports.GetMyComplaints = async (req, res) => {
    try {

        const page = Math.max(
            1,
            parseInt(req.query.page) || 1
        );

        const limit = Math.min(
            50,
            Math.max(1, parseInt(req.query.limit) || 10)
        );

        const skip = (page - 1) * limit;

        const [complaints, totalComplaints] = await Promise.all([

            Complaint.find({
                userId: req.userId
            })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),

            Complaint.countDocuments({
                userId: req.userId
            })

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

            complaints
        });

    } catch (error) {

        console.error("GetMyComplaints Error:", error);

        return res.status(500).json({
            success: false,
            message: "Internal Server Error"
        });
    }
};  

exports.GetComplaint = async (req, res) => {

    try {

        // 1. Get pagination values from query parameters
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(
            50,
            Math.max(1, Number.parseInt(req.query.limit, 10) || 10)
        );

        // 2. Calculate how many documents to skip
        const skip = (page - 1) * limit;

        // 3. Fetch complaints and total count
        const [complaints, totalComplaints] = await Promise.all([

            Complaint.find()
                .populate('userId', 'userName email city')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),

            Complaint.countDocuments()

        ]);

        // 4. Calculate total pages
        const totalPages = Math.ceil(totalComplaints / limit);

        // 5. Send response
        res.status(200).json({

            success: true,

            pagination: {
                currentPage: page,
                limit,
                totalComplaints,
                totalPages,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1
            },

            complaints

        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message
        });

    }

}

exports.UserComplaint = async (req, res) => {

    try {

        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({
        success: false,
        message: "Invalid Complaint ID"
    });
}

        const complaint = await Complaint.findById(req.params.id)
            .populate('userId', 'userName email city')
            .lean();

        if (!complaint) {
            return res.status(404).json({
                success: false,
                message: "Complaint Not Found"
            });
        }

        res.status(200).json({
            success: true,
            complaint
        });

    } catch (error) {

        res.status(500).json({
            success: false,
            message: error.message
        });

    }

} ;

exports.UpdateComplaintStatus = async (req, res) => {
    try {
        const { status } = req.body;

        const allowedStatus = [
            "Pending",
            "Under Review",
            "In Progress",
            "Resolved",
            "Rejected"
        ];

        if (!allowedStatus.includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid Complaint Status"
            });
        }

        const complaint = await Complaint.findByIdAndUpdate(
    req.params.id,
    { status },
    {
        returnDocument: 'after',
        runValidators: true
    }
);

        if (!complaint) {
            return res.status(404).json({
                success: false,
                message: "Complaint Not Found"
            });
        }

        res.status(200).json({
            success: true,
            message: "Complaint Status Updated Successfully",
            complaint
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
};

