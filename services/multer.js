const path = require("path");
require("dotenv").config({
    path: path.join(__dirname, "../.env")
});

const multer = require("multer");
const multerS3 = require("multer-s3");
const { S3Client } = require("@aws-sdk/client-s3");
const { randomUUID } = require("crypto");

// 1. Connect to AWS S3
const s3 = new S3Client({
    region: process.env.AWS_REGION || "ap-southeast-2",
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
});

// 2. Allowed image types & extensions (Mobile + Web friendly)
const allowedMimeTypes = [
    "image/jpeg",
    "image/png",
    "image/jpg",
    "image/webp",
    "image/gif",
    "image/heic",
    "image/heif"
];

const allowedExtensions = [".jpeg", ".jpg", ".png", ".webp", ".gif", ".heic", ".heif"];

// 3. File filter (Checks both MIME type and Extension for security)
const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isMimeValid = allowedMimeTypes.includes(file.mimetype);
    const isExtValid = allowedExtensions.includes(ext);

    if (isMimeValid && isExtValid) {
        cb(null, true);
    } else {
        cb(new Error("Unsupported file type. Only JPG, PNG, WEBP, GIF, and HEIC images are allowed."), false);
    }
};

// 4. Configure Multer with S3 storage
const storage = multerS3({
    s3: s3,
    bucket: process.env.AWS_BUCKET_NAME,
    contentType: multerS3.AUTO_CONTENT_TYPE,
    metadata: (req, file, cb) => {
        cb(null, {
            fieldName: file.fieldname
        });
    },
    key: (req, file, cb) => {
        const ext = path.extname(file.originalname || ".jpg").toLowerCase();
        const uniqueName = `${Date.now()}-${randomUUID()}${ext}`;
        cb(null, `products/${uniqueName}`);
    }
});

// 5. Multer configuration
const upload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 15 * 1024 * 1024, // 15MB per image (Mobile network ke liye best)
        files: 15 // Ek baar me maximum 15 files
    }
});

module.exports = upload;