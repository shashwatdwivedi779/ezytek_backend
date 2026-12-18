const mongoose = require('mongoose');

// Define the Technical Specification Sub-Schema
const techSpecSchema = new mongoose.Schema({
    key: {
        type: String,
        required: [true, 'Technical specification key is required'],
        trim: true,
        maxlength: [500, 'Technical key cannot exceed 500 characters']
    },
    value: {
        type: String,
        required: [true, 'Technical specification value is required'],
        trim: true,
        maxlength: [5000, 'Technical value cannot exceed 5000 characters']
    }
}, { _id: false }); // Prevents mongoose from creating an _id for each array item

// Define the Product Video Sub-Schema
const productVideoSchema = new mongoose.Schema({
    youtubeUrl: {
        type: String,
        required: [true, 'YouTube video link is required'],
        trim: true,
        maxlength: [500, 'YouTube video link cannot exceed 500 characters']
    },
    description: {
        type: String,
        trim: true,
        default: '',
        maxlength: [500, 'Video description cannot exceed 500 characters']
    }
}, { _id: false });

function isPriceRequired() {
    const update = typeof this?.getUpdate === 'function' ? this.getUpdate() : null;
    const category = update
        ? (update.$set?.category ?? update.category)
        : this?.category;
    return category !== 'Automatic Car Washer';
}

function isTechSpecRequired() {
    const update = typeof this?.getUpdate === 'function' ? this.getUpdate() : null;
    const category = update
        ? (update.$set?.category ?? update.category)
        : this?.category;
    return category !== 'Consumable Items';
}

// Define the Main Product Schema
const productSchema = new mongoose.Schema({
    productName: {
        type: String,
        required: [true, 'Product name is required'],
        trim: true,
        minlength: [3, 'Product name must be at least 3 characters long'],
        maxlength: [150, 'Product name cannot exceed 150 characters'],
        index: true // Helps with search performance
    },
    category: {
        type: String,
        required: [true, 'Product category is required'],
        enum: {
            values: [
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
            message: '{VALUE} is not a valid category'
        },
        index: true
    },
    price: {
        type: Number,
        required: [isPriceRequired, 'Product price is required'],
        min: 0
    },
    discount: {
        type: Number,
        default: 0,
        min: [0, 'Discount cannot be negative'],
        max: [100, 'Discount cannot exceed 100%']
    },
    finalPrice: {
        type: Number,
        required: [isPriceRequired, 'Final price is required'],
        min: [0, 'Final price cannot be negative']
    },
    description: {
        type: String,
        required: [true, 'Product description is required'],
        trim: true,
        minlength: [10, 'Description must be at least 10 characters long'],
        maxlength: [5000, 'Description cannot exceed 5000 characters']
    },
    specifications: {
        type: String,
        required: [true, 'Product Specifications is required'],
        trim: true,
        minlength: [10, 'Specifications must be at least 10 characters long'],
        maxlength: [5000, 'Specifications cannot exceed 5000 characters']
    },
    technical_specification: {
        type: [techSpecSchema],
        default: [],
        validate: [arrayLimit, 'You can add a maximum of 20 technical specifications'],
        required: [isTechSpecRequired, 'Product should be atleast 1 specification']
    },
    videos: {
        type: [productVideoSchema],
        default: [],
        validate: [videoLimit, 'You can add a maximum of 10 product videos']
    },
    main_image: {
        type: String,
        required: [true, 'Main Image Must Be Required']
},
    images: {
        type: [String],
        default: [],
        validate: [imageLimit, 'You must upload 1 to 10 product images']
    },
    isActive: {
        type: Boolean,
        default: true // Allows you to hide products without deleting them
    }
}, {
    timestamps: true // Automatically adds createdAt and updatedAt fields
});

// Custom Validator for Specifications Array
function arrayLimit(val) {
    return !val || val.length <= 20;
}

// Custom Validator for Videos Array
function videoLimit(val) {
    return !val || val.length <= 10;
}

// Custom Validator for Images Array
function imageLimit(val) {
    return val.length > 0 && val.length <= 10;
}

// Pre-save hook to ensure finalPrice calculation is correct on the server side
productSchema.pre('save', function() {
    if (this.category === 'Automatic Car Washer') {
        this.price = undefined;
        this.discount = 0;
        this.finalPrice = undefined;
        return;
    }
    if (this.price !== undefined && this.price !== null) {
        const discount = this.discount || 0;
        const calculatedFinal = this.price - (
            this.price * (discount / 100)
        );
        this.finalPrice = Math.max(
            0,
            Number(calculatedFinal.toFixed(0))
        );
    }
});

const Product = mongoose.model('Product', productSchema);

module.exports = Product;