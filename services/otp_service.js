const nodemailer = require("nodemailer");
const crypto = require("crypto");

const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

async function sendOTP(email, otp) {
    const companyName = "Ezytek Clean Pvt. Ltd.";

    await transporter.sendMail({
        from: `"${companyName}" <${process.env.EMAIL_USER}>`,
        to: email,
        subject: `${otp} is your ${companyName} verification code`,
        text: `Your ${companyName} verification OTP is ${otp}. This OTP expires in 5 minutes. Do not share it with anyone.`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
                <h2 style="color: #102a43;">Email Verification</h2>
                <p style="color: #444;">Your verification OTP for <strong>${companyName}</strong> is:</p>
                <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #1565c0; margin: 20px 0;">
                    ${otp}
                </div>
                <p style="color: #666; font-size: 13px;">This OTP expires in <strong>5 minutes</strong>. If you did not request this, please ignore this email.</p>
            </div>
        `
    });
}

async function sendDeleteAccountOTP(email, otp) {
    const companyName = "Ezytek Clean Pvt. Ltd.";

    await transporter.sendMail({
        from: `"${companyName}" <${process.env.EMAIL_USER}>`,
        to: email,
        subject: `${otp} is your ${companyName} Account Deletion OTP`,
        text: `You requested to permanently delete your ${companyName} account. Your verification OTP is ${otp}. This code expires in 5 minutes. If you did not request this, please ignore this email and change your password.`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 20px; border: 1px solid #f5c2c7; border-radius: 8px;">
                <h2 style="color: #b91c1c;">Confirm Account Deletion</h2>
                <p style="color: #444;">You requested to <strong>permanently delete</strong> your <strong>${companyName}</strong> account and associated data. Use this verification code to confirm:</p>
                <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #b91c1c; margin: 20px 0;">
                    ${otp}
                </div>
                <p style="color: #666; font-size: 13px;">This OTP expires in <strong>5 minutes</strong>. If you did not request account deletion, ignore this email immediately.</p>
            </div>
        `
    });
}

async function sendPasswordResetEmail(email, resetUrl, otp) {
    const companyName = "Ezytek Clean Pvt. Ltd.";

    await transporter.sendMail({
        from: `"${companyName}" <${process.env.EMAIL_USER}>`,
        to: email,
        subject: `Reset your ${companyName} password`,
        text: `We received a request to reset your ${companyName} password.\n\nReset Link (valid for 15 minutes): ${resetUrl}\n\nOr enter this 6-digit reset code in the app/website: ${otp}\n\nIf you did not request a password reset, you can safely ignore this email.`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 500px; margin: auto; padding: 24px; border: 1px solid #e0e0e0; border-radius: 10px;">
                <h2 style="color: #102a43; margin-top: 0;">Reset Your Password</h2>
                <p style="color: #444;">We received a request to reset the password for your <strong>${companyName}</strong> account.</p>
                <p style="margin: 20px 0;">
                    <a href="${resetUrl}" style="display: inline-block; padding: 12px 22px; background-color: #1565c0; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold;">
                        Reset Password
                    </a>
                </p>
                <p style="color: #444; font-size: 13px;">Using the mobile app? You can also enter this 6-digit verification code directly in the app:</p>
                <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #1565c0; margin: 14px 0;">
                    ${otp}
                </div>
                <p style="color: #666; font-size: 12px; word-break: break-all;">If the button does not work, copy and paste this link into your browser:<br />${resetUrl}</p>
                <p style="color: #666; font-size: 12px;">This link and code expire in <strong>15 minutes</strong>. If you did not request this, please ignore this email.</p>
            </div>
        `
    });
}

function generateOTP() {
    return crypto
        .randomInt(0, 1000000)
        .toString()
        .padStart(6, "0");
}

function hashOTP(otp) {
    const secret = process.env.OTP_SECRET;
    if (!secret) {
        throw new Error("OTP_SECRET is missing in environment variables.");
    }

    return crypto
        .createHmac("sha256", secret)
        .update(String(otp).trim())
        .digest("hex");
}

function verifyOTP(enteredOTP, storedHash) {
    try {
        if (!enteredOTP || !storedHash) return false;

        const enteredHash = hashOTP(enteredOTP);
        const a = Buffer.from(enteredHash, "hex");
        const b = Buffer.from(String(storedHash), "hex");

        return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch (err) {
        return false;
    }
}

module.exports = {
    generateOTP,
    hashOTP,
    sendOTP,
    sendDeleteAccountOTP,
    sendPasswordResetEmail,
    verifyOTP
};