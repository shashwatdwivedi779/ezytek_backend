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
    const companyName = "EZYTEK Pvt. Limited";

    await transporter.sendMail({
        from: `"${companyName}" <${process.env.EMAIL_USER}>`,
        to: email,
        subject: `${otp} is your ${companyName} verification code`,
        text: `Your ${companyName} verification OTP is ${otp}. This OTP expires in 5 minutes. Do not share it with anyone.`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
                <h2 style="color: #1a1a1a;">Email Verification</h2>
                <p style="color: #444;">Your verification OTP for <strong>${companyName}</strong> is:</p>
                <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #0056b3; margin: 20px 0;">
                    ${otp}
                </div>
                <p style="color: #666; font-size: 13px;">This OTP expires in <strong>5 minutes</strong>. If you did not request this, please ignore this email.</p>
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
    verifyOTP
};