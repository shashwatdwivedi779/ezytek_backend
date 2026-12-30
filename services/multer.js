const path = require("path");
require("dotenv").config({
    path: path.join(__dirname, "../.env")
});

const multer = require("multer");
const sharp = require("sharp");
const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require("@aws-sdk/client-s3");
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

// 5. Product Image Multer configuration
const upload = multer({
    storage: webpS3Storage,
    fileFilter,
    limits: {
        fileSize: MAX_FILE_BYTES, // 15MB per image
        files: 15
    }
});

// 6. Secure Complaint Media Upload (Max 5 Images + Max 2 Videos, 15MB Each -> S3 `complaint/` folder)
const allowedVideoMimeMap = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".3gp": "video/3gpp"
};

const allowedVideoMimes = new Set([
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "video/3gpp",
    "video/x-m4v"
]);

function isValidVideoMagic(buffer, ext) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
    // WebM / Matroska EBML header: 1A 45 DF A3
    if (ext === ".webm") {
        return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
    }
    // MP4 / MOV / M4V / 3GP ISO Base Media File Format: "ftyp" at byte offset 4 (or "moov"/"wide"/"mdat" for some MOV)
    const box = buffer.toString("ascii", 4, 8);
    return box === "ftyp" || box === "moov" || box === "wide" || box === "free";
}

const complaintFileFilter = (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const mime = String(file.mimetype || "").toLowerCase();

    if (file.fieldname === "images") {
        if (allowedMimeTypes.has(mime) && allowedExtensions.has(ext)) {
            return cb(null, true);
        }
        return cb(new Error("Invalid image format. Only JPG, PNG, WEBP, GIF, and HEIC images are allowed."), false);
    }

    if (file.fieldname === "videos") {
        if (allowedVideoMimes.has(mime) && Object.prototype.hasOwnProperty.call(allowedVideoMimeMap, ext)) {
            return cb(null, true);
        }
        return cb(new Error("Invalid video format. Only MP4, MOV, WEBM, and 3GP videos are allowed."), false);
    }

    return cb(new Error("Unexpected upload field."), false);
};

const complaintS3Storage = {
    _handleFile(req, file, cb) {
        if (!BUCKET) {
            return cb(new Error("AWS_BUCKET_NAME is not configured."));
        }

        collectStream(file.stream)
            .then(async (rawBuffer) => {
                if (!rawBuffer.length) {
                    throw new Error("Uploaded file is empty.");
                }
                if (rawBuffer.length > MAX_FILE_BYTES) {
                    throw new Error("Each attachment must be 15 MB or smaller.");
                }

                if (file.fieldname === "images") {
                    const finalBuffer = isWebpBuffer(rawBuffer)
                        ? rawBuffer
                        : await sharp(rawBuffer, { failOn: "error" })
                            .rotate()
                            .webp({ quality: 82, effort: 4 })
                            .toBuffer();

                    const key = `complaint/images/${Date.now()}-${randomUUID()}.webp`;
                    await s3.send(
                        new PutObjectCommand({
                            Bucket: BUCKET,
                            Key: key,
                            Body: finalBuffer,
                            ContentType: "image/webp",
                            ContentDisposition: "inline",
                            CacheControl: "public, max-age=31536000, immutable"
                        })
                    );

                    const location = `https://${BUCKET}.s3.${REGION}.amazonaws.com/${key}`;
                    return cb(null, {
                        bucket: BUCKET,
                        key,
                        location,
                        contentType: "image/webp",
                        size: finalBuffer.length
                    });
                }

                if (file.fieldname === "videos") {
                    const ext = path.extname(file.originalname || "").toLowerCase();
                    const safeExt = Object.prototype.hasOwnProperty.call(allowedVideoMimeMap, ext) ? ext : ".mp4";
                    if (!isValidVideoMagic(rawBuffer, safeExt)) {
                        throw new Error("Uploaded video failed security signature verification.");
                    }

                    const safeContentType = allowedVideoMimeMap[safeExt];
                    const key = `complaint/videos/${Date.now()}-${randomUUID()}${safeExt}`;
                    await s3.send(
                        new PutObjectCommand({
                            Bucket: BUCKET,
                            Key: key,
                            Body: rawBuffer,
                            ContentType: safeContentType,
                            ContentDisposition: "inline",
                            CacheControl: "public, max-age=31536000, immutable"
                        })
                    );

                    const location = `https://${BUCKET}.s3.${REGION}.amazonaws.com/${key}`;
                    return cb(null, {
                        bucket: BUCKET,
                        key,
                        location,
                        contentType: safeContentType,
                        size: rawBuffer.length
                    });
                }

                throw new Error("Unsupported upload field.");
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

const complaintUpload = multer({
    storage: complaintS3Storage,
    fileFilter: complaintFileFilter,
    limits: {
        fileSize: MAX_FILE_BYTES, // 15MB per image or video
        files: 7 // max 5 images + 2 videos
    }
});

async function deleteS3Keys(keys = []) {
    if (!BUCKET || !Array.isArray(keys) || keys.length === 0) return;
    await Promise.allSettled(
        keys
            .filter(Boolean)
            .map((Key) => s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key })))
    );
}

async function getComplaintMediaObject(folder, filename, rangeHeader) {
    if (!BUCKET) {
        const err = new Error("AWS_BUCKET_NAME is not configured.");
        err.status = 500;
        throw err;
    }
    if (folder !== "images" && folder !== "videos") {
        const err = new Error("Invalid media folder.");
        err.status = 400;
        throw err;
    }
    if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes("..")) {
        const err = new Error("Invalid media filename.");
        err.status = 400;
        throw err;
    }

    const params = {
        Bucket: BUCKET,
        Key: `complaint/${folder}/${filename}`
    };
    if (rangeHeader && typeof rangeHeader === "string" && /^bytes=\d*-\d*$/.test(rangeHeader.trim())) {
        params.Range = rangeHeader.trim();
    }
    return s3.send(new GetObjectCommand(params));
}

upload.complaintUpload = complaintUpload;
upload.deleteS3Keys = deleteS3Keys;
upload.getComplaintMediaObject = getComplaintMediaObject;

module.exports = upload;
