
const mongoose = require('mongoose');

const quoteSchema = new mongoose.Schema({

    // Public unique Quotation tracking ID (e.g. QT-20261228-7B3E91)
    quotationId: {
        type: String,
        unique: true,
        sparse: true,
        trim: true,
        uppercase: true,
        index: true
    },

    // Customer who requested the quote (optional for guest enquiries)
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'user_data',
        default: null,
        index: true
    },

    isGuest: {
        type: Boolean,
        default: false
    },

    // Product information
    product: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: true
    },

    productName: {
        type: String,
        required: true,
        trim: true
    },

    // Price information (Optional for custom quotation products like Automatic Car Washer)
    unitPrice: {
        type: Number,
        min: 0,
        default: null
    },

    quantity: {
        type: Number,
        required: true,
        min: 1
    },

    totalPrice: {
        type: Number,
        min: 0,
        default: null
    },

    // Customer information
    name: {
        type: String,
        required: [true, 'Name is required'],
        trim: true,
        maxlength: 100
    },

    // Legacy field kept optional for existing database records
    companyName: {
        type: String,
        trim: true,
        maxlength: 100,
        default: ''
    },

    email: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
        maxlength: 254
    },

    phone: {
        type: String,
        required: true,
        trim: true,
        maxlength: 20
    },

    message: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: ''
    },

    // Admin management
    status: {
        type: String,
        enum: ['Pending', 'Approved'],
        default: 'Pending'
    },

    adminNotes: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: ''
    }

}, {
    timestamps: true
});

module.exports = mongoose.model('Quote', quoteSchema);
