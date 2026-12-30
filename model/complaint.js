const mongoose = require('mongoose');

const PRODUCT_CATEGORIES = [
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

const COMPLAINT_STATUSES = [
    'Pending',
    'In Progress',
    'Resolved',
    'Rejected'
];

const complaintImageSchema = new mongoose.Schema({
    url: { type: String, required: true, trim: true },
    key: { type: String, trim: true, default: '' },
    size: { type: Number, default: 0 }
}, { _id: false });

const complaintVideoSchema = new mongoose.Schema({
    url: { type: String, required: true, trim: true },
    key: { type: String, trim: true, default: '' },
    contentType: { type: String, trim: true, default: 'video/mp4' },
    size: { type: Number, default: 0 }
}, { _id: false });

function isProductComplaintType(type) {
    return type === 'Product / Parts Issue' || type === 'Product Complaint';
}

const complaintSchema = new mongoose.Schema({
    complaintId: {
        type: String,
        unique: true,
        sparse: true,
        trim: true,
        uppercase: true,
        index: true
    },

    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'user_data',
        default: null,
        index: true
    },

    isGuest: {
        type: Boolean,
        default: false
    },

    customerName: {
        type: String,
        trim: true,
        maxlength: [100, 'Name cannot exceed 100 characters'],
        default: ''
    },

    customerEmail: {
        type: String,
        trim: true,
        lowercase: true,
        maxlength: [254, 'Email cannot exceed 254 characters'],
        default: ''
    },

    customerPhone: {
        type: String,
        trim: true,
        maxlength: [20, 'Mobile number cannot exceed 20 characters'],
        required: [true, 'Mobile number is required']
    },

    customerAddress: {
        type: String,
        trim: true,
        maxlength: [300, 'Address cannot exceed 300 characters'],
        default: ''
    },

    complaintType: {
        type: String,
        enum: [
            'Product / Parts Issue',
            'Product Complaint',
            'Technical Complaint',
            'Other'
        ],
        default: 'Product / Parts Issue',
        required: [true, 'Complaint Type Required']
    },

    productCategory: {
        type: String,
        enum: PRODUCT_CATEGORIES,
        required: function () {
            return isProductComplaintType(this.complaintType);
        }
    },

    productName: {
        type: String,
        trim: true,
        maxlength: [150, 'Product name cannot exceed 150 characters'],
        required: function () {
            return isProductComplaintType(this.complaintType);
        }
    },

    // Stores Product Number / Serial Reference (kept as `quotationId` for legacy field compatibility)
    quotationId: {
        type: String,
        trim: true,
        maxlength: [100, 'Product number cannot exceed 100 characters'],
        required: function () {
            return isProductComplaintType(this.complaintType);
        }
    },

    description: {
        type: String,
        trim: true,
        maxlength: [3000, 'Description cannot exceed 3000 characters'],
        required: [true, 'Please Describe Your Complaint']
    },

    attachments: {
        images: {
            type: [complaintImageSchema],
            default: [],
            validate: {
                validator: (arr) => !Array.isArray(arr) || arr.length <= 5,
                message: 'Maximum 5 images are allowed per complaint.'
            }
        },
        videos: {
            type: [complaintVideoSchema],
            default: [],
            validate: {
                validator: (arr) => !Array.isArray(arr) || arr.length <= 2,
                message: 'Maximum 2 videos are allowed per complaint.'
            }
        }
    },

    status: {
        type: String,
        enum: COMPLAINT_STATUSES,
        default: 'Pending'
    },

    resolutionNote: {
        type: String,
        trim: true,
        maxlength: [1000, 'Resolution note cannot exceed 1000 characters'],
        default: ''
    },

    updatedBy: {
        type: String,
        trim: true,
        default: ''
    }
}, {
    timestamps: true
});

complaintSchema.statics.ALLOWED_STATUSES = COMPLAINT_STATUSES;

const Complaint = mongoose.model('Complaint', complaintSchema);

module.exports = Complaint;
