const path = require("path");
require("dotenv").config({
    path: path.join(__dirname, "../.env")
});

const multer = require("multer");
const sharp = require("sharp");
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { randomUUID } = require("crypto");

const REGION = process.env.AWS_REGION || "ap-southeast-2";
const BUCKET = process.env.AWS_BUCKET_NAME;
const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15MB per image

// 1. Connect to AWS S3
const s3 = new S3Client({
    region: REGION,
    credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    }
});

// 2. Allowed image types & extensions (Mobile + Web friendly)
const allowedMimeTypes = new Set([
    "image/jpeg",
    "image/png",
    "image/jpg",
    "image/webp",
    "image/gif",
    "image/heic",
    "image/heif"
]);

const allowedExtensions = new Set([".jpeg", ".jpg", ".png", ".webp", ".gif", ".heic", ".heif"]);

// 3. File filter (Checks both MIME type and Extension for security)
const fileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isMimeValid = allowedMimeTypes.has(String(file.mimetype || "").toLowerCase());
    const isExtValid = allowedExtensions.has(ext);

    if (isMimeValid && isExtValid) {
        cb(null, true);
    } else {
        cb(new Error("Unsupported file type. Only JPG, PNG, WEBP, GIF, and HEIC images are allowed."), false);
    }
};

// Detects genuine WebP bytes (RIFF....WEBP) so already-WebP uploads (e.g. from AppReactNative) are not double-compressed
function isWebpBuffer(buf) {
    return (
        Buffer.isBuffer(buf) &&
        buf.length >= 12 &&
        buf.toString("ascii", 0, 4) === "RIFF" &&
        buf.toString("ascii", 8, 12) === "WEBP"
    );
}

function collectStream(stream) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;

        stream.on("data", (chunk) => {
            total += chunk.length;
            if (total > MAX_FILE_BYTES) {
                stream.destroy(new Error("File too large. Maximum allowed size is 15MB per image."));
                return;
            }
            chunks.push(chunk);
        });
        stream.on("error", reject);
        stream.on("end", () => resolve(Buffer.concat(chunks)));
    });
}

// 4. Custom Multer S3 Storage: auto-converts non-WebP images to WebP before uploading to S3
const webpS3Storage = {
    _handleFile(req, file, cb) {
        if (!BUCKET) {
            return cb(new Error("AWS_BUCKET_NAME is not configured."));
        }

        collectStream(file.stream)
            .then(async (rawBuffer) => {
                if (!rawBuffer.length) {
                    throw new Error("Uploaded image file is empty.");
                }

                const finalBuffer = isWebpBuffer(rawBuffer)
                    ? rawBuffer
                    : await sharp(rawBuffer, { failOn: "none" })
                        .rotate()
                        .webp({ quality: 82, effort: 5 })
                        .toBuffer();

                const key = `products/${Date.now()}-${randomUUID()}.webp`;

                await s3.send(
                    new PutObjectCommand({
                        Bucket: BUCKET,
                        Key: key,
                        Body: finalBuffer,
                        ContentType: "image/webp",
                        CacheControl: "public, max-age=31536000, immutable",
                        Metadata: {
                            fieldName: String(file.fieldname || "image")
                        }
                    })
                );

                const location = `https://${BUCKET}.s3.${REGION}.amazonaws.com/${key}`;

                cb(null, {
                    bucket: BUCKET,
                    key,
                    location,
                    contentType: "image/webp",
                    size: finalBuffer.length
                });
            })
            .catch((err) => cb(err));
    },

    _removeFile(req, file, cb) {
        if (!BUCKET || !file?.key) return cb(null);
        s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: file.key }))
            .then(() => cb(null))
            .catch((err) => cb(err));
    }
};

// 5. Multer configuration
const upload = multer({
    storage: webpS3Storage,
    fileFilter,
    limits: {
        fileSize: MAX_FILE_BYTES, // 15MB per image (Mobile network ke liye best)
        files: 15 // Ek baar me maximum 15 files
    }
});

module.exports = upload;
