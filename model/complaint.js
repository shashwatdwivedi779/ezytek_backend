
const mongoose = require('mongoose');

const complaintSchema = new mongoose.Schema({

    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'user_data',
        required: [true, "Please Login Your Account"]
    },

    complaintType: {
        type: String,
        enum: [
            "Technical Complaint",
            "Product Complaint",
            "Other"
        ],
        required: [true, "Complaint Type Required"]
    },

    productCategory: {
        type: String,
        enum: [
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
        ],
        required: function () {
            return this.complaintType === "Product Complaint";
        }
    },

    productName: {
        type: String,
        trim: true,
        required: function () {
            return this.complaintType === "Product Complaint";
        }
    },

    quotationId: {
        type: String,
        trim: true,
        required: function () {
            return this.complaintType === "Product Complaint";
        }
    },

    description: {
        type: String,
        trim: true,
        required: [true, "Please Describe Your Complaint"]
    } ,
    status: {
    type: String,
    enum: [
        "Pending",
        "Under Review",
        "In Progress",
        "Resolved",
        "Rejected"
    ],
    default: "Pending"
}

}, {
    timestamps: true
});

const Complaint = mongoose.model('Complaint', complaintSchema);

module.exports = Complaint;
