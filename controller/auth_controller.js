const bcrypt = require('bcrypt');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Users = require('../model/user_data');
const otp_data = require('../model/otp_user');
const Quote = require('../model/quote');
const Complaint = require('../model/complaint');
const {
    generateOTP,
    hashOTP,
    sendOTP,
    sendDeleteAccountOTP,
    sendPasswordResetEmail,
    verifyOTP
} = require('../services/otp_service');

const SIGNUP_PURPOSE_QUERY = { $in: ['signup', null] };

function hashResetToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken).trim()).digest('hex');
}

function timingSafeHexEqual(aHex, bHex) {
    try {
        const a = Buffer.from(String(aHex || ''), 'hex');
        const b = Buffer.from(String(bHex || ''), 'hex');
        return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch {
        return false;
    }
}



// Set jwt token and cookie
const issueTokenAndCookie = (res, userId, tokenVersion = 0) => {

    if (!process.env.JWT_SECRET_KEY) {
        throw new Error('JWT_SECRET_KEY is missing in environment variables.');
    }

    const token = jwt.sign(
        {
            userId,
            tokenVersion
        },
        process.env.JWT_SECRET_KEY,
        {
            expiresIn: '7d'
        }
    );

    res.cookie('token', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
    });

    return token;
};


// Helper: Password हटाकर सुरक्षित User ऑब्जेक्ट बनाने के लिए
const sanitizeUser = (user) => ({
    id: user._id,
    userName: user.userName,
    email: user.email,
    city: user.city || '',
    role: user.role || 'Customer'
});

exports.sendOtp = async (req, res, next) => {
    try {
        const rawEmail = req.body?.email;
        if (!rawEmail) {
            return res.status(400).json({
                success: false,
                message: 'Email address is required.'
            });
        }

        const email = String(rawEmail).trim().toLowerCase();
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (email.length > 254 || !emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid email address.'
            });
        }

        // Check if an account with this email already exists
        const existingUser = await Users.findOne({ email }).lean();
        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: 'An account with this email already exists. Please Sign In.'
            });
        }

        const otp = generateOTP();
        const hashOtp = hashOTP(otp);
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes validity

        // Remove previous signup OTPs for this email
        await otp_data.deleteMany({ email, purpose: SIGNUP_PURPOSE_QUERY });

        // Save new OTP record
        await otp_data.create({
            email,
            purpose: 'signup',
            hashOtp,
            expiresAt
        });

        // Send OTP via Email
        await sendOTP(email, otp);

        return res.status(200).json({
            success: true,
            message: `Verification code sent to ${email}`
        });

    } catch (error) {
        console.error('Error in sendOtp:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to send verification OTP. Please try again.'
        });
    }
};

exports.verifyOtp = async (req, res, next) => {
    try {
        const { email, otp } = req.body || {};
        if (!email || !otp) {
            return res.status(400).json({
                success: false,
                message: 'Email and OTP are required.'
            });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const userOtp = await otp_data.findOne({ email: normalizedEmail, purpose: SIGNUP_PURPOSE_QUERY });

        if (!userOtp) {
            return res.status(400).json({
                success: false,
                message: 'No active verification request found. Please request a new OTP.'
            });
        }

        // Expiry check
        if (userOtp.expiresAt <= new Date()) {
            await otp_data.findByIdAndDelete(userOtp._id);
            return res.status(400).json({
                success: false,
                message: 'OTP has expired. Please request a new code.'
            });
        }

        // Attempts check
        if (userOtp.attempts >= 5) {
            return res.status(429).json({
                success: false,
                message: 'Too many failed attempts. Please request a new OTP.'
            });
        }

        // OTP format validation
        const trimmedOtp = String(otp).trim();
        if (!/^\d{6}$/.test(trimmedOtp)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid 6-digit OTP.'
            });
        }

        // Compare OTP
        if (!verifyOTP(trimmedOtp, userOtp.hashOtp)) {
            userOtp.attempts += 1;
            await userOtp.save();
            return res.status(400).json({
                success: false,
                message: 'Incorrect OTP. Please check and try again.'
            });
        }

        return res.status(200).json({
            success: true,
            message: 'OTP verified successfully.'
        });

    } catch (error) {
        console.error('Error in verifyOtp:', error);
        return res.status(500).json({
            success: false,
            message: 'Something went wrong during verification.'
        });
    }
};

exports.PostSignup = async (req, res, next) => {
    try {
        const { userName, email, city, password, otp } = req.body || {};

        if (!userName || !email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Please fill in all required fields (Name, Email, Password).'
            });
        }

        if (!otp) {
            return res.status(400).json({
                success: false,
                message: 'Email verification OTP is required to complete registration.'
            });
        }

        const trimmedName = String(userName).trim();
        const normalizedEmail = String(email).trim().toLowerCase();
        const trimmedPassword = String(password).trim();
        const trimmedCity = city ? String(city).trim() : '';
        const trimmedOtp = String(otp).trim();

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (normalizedEmail.length > 254 || !emailRegex.test(normalizedEmail)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid email address.'
            });
        }

        if (trimmedName.length < 2 || trimmedName.length > 80) {
            return res.status(400).json({
                success: false,
                message: 'Name must be between 2 and 80 characters.'
            });
        }

        if (trimmedPassword.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Password must be at least 6 characters long.'
            });
        }

        if (!/^\d{6}$/.test(trimmedOtp)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid 6-digit OTP.'
            });
        }

        // Check if user already exists
        const existingUser = await Users.findOne({ email: normalizedEmail }).lean();
        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: 'An account with this email already exists. Please Sign In.'
            });
        }

        // Verify OTP from database
        const userOtp = await otp_data.findOne({ email: normalizedEmail, purpose: SIGNUP_PURPOSE_QUERY });
        if (!userOtp) {
            return res.status(400).json({
                success: false,
                message: 'Verification code expired or not found. Please request a new OTP.'
            });
        }

        if (userOtp.expiresAt <= new Date()) {
            await otp_data.findByIdAndDelete(userOtp._id);
            return res.status(400).json({
                success: false,
                message: 'OTP has expired. Please request a new code.'
            });
        }

        if (userOtp.attempts >= 5) {
            return res.status(429).json({
                success: false,
                message: 'Too many failed attempts. Please request a new OTP.'
            });
        }

        if (!verifyOTP(trimmedOtp, userOtp.hashOtp)) {
            userOtp.attempts += 1;
            await userOtp.save();
            return res.status(400).json({
                success: false,
                message: 'Incorrect OTP code. Please enter the valid code sent to your email.'
            });
        }

        // OTP is valid! Hash password and create user
        const hashedPassword = await bcrypt.hash(trimmedPassword, 10);
        const newUser = await Users.create({
            userName: trimmedName,
            email: normalizedEmail,
            city: trimmedCity,
            password: hashedPassword
        });

        // Delete signup OTP after successful creation
        await otp_data.deleteMany({ email: normalizedEmail, purpose: SIGNUP_PURPOSE_QUERY });

        // Issue JWT (Cookie for Web + Token in JSON for Mobile App)
        const token = issueTokenAndCookie(res, newUser._id);

        return res.status(201).json({
            success: true,
            message: 'Account created successfully!',
            token,
            user: sanitizeUser(newUser)
        });

    } catch (error) {
        console.error('Error in PostSignup:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to create account. Please try again.'
        });
    }
};

exports.PostLogin = async (req, res, next) => {
    try {
        const { email, password } = req.body || {};

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: 'Please enter both email and password.'
            });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const trimmedPassword = String(password);

        const user = await Users.findOne({ email: normalizedEmail });
        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password.'
            });
        }

        // Account disabled/blocked check
        if (user.isActive === false) {
            return res.status(403).json({
                success: false,
                code: 'ACCOUNT_DISABLED',
                message: 'Your account has been disabled. Please contact support.'
            });
        }

        const isMatch = await bcrypt.compare(trimmedPassword, user.password);
        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: 'Invalid email or password.'
            });
        }

        // Issue JWT (Cookie for Web + Token in JSON for Mobile App)
        const token = issueTokenAndCookie(
    res,
    user._id,
    user.tokenVersion ?? 0
);

        return res.status(200).json({
            success: true,
            message: 'Login successful!',
            token,
            user: sanitizeUser(user)
        });

    } catch (error) {
        console.error('Error in PostLogin:', error);
        return res.status(500).json({
            success: false,
            message: 'An error occurred during sign in. Please try again.'
        });
    }
};


exports.Logout = async (req, res) => {
    try {

        // Revoke all sessions belonging to this user
        if (req.isLoggedIn && req.userId) {

            await Users.findByIdAndUpdate(
                req.userId,
                {
                    $inc: {
                        tokenVersion: 1
                    }
                }
            );
        }

        // Clear browser cookie
        res.clearCookie('token', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax'
        });

        return res.status(200).json({
            success: true,
            message: 'Logged out successfully.'
        });

    } catch (error) {

        console.error('Error in Logout:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to logout. Please try again.'
        });
    }
};


// ==================== CHANGE PASSWORD ====================


exports.PostChangePassword = async (req, res, next) => {
    try {

        if (!req.isLoggedIn || !req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Session expired. Please sign in again.'
            });
        }

        const {
            currentPassword,
            newPassword,
            confirmPassword
        } = req.body || {};

        if (!currentPassword || !newPassword || !confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'All password fields are required.'
            });
        }

        const trimmedCurrent = String(currentPassword).trim();
        const trimmedNew = String(newPassword).trim();
        const trimmedConfirm = String(confirmPassword).trim();

        // 2. Minimum password length
        if (trimmedNew.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'New password must be at least 6 characters long.'
            });
        }

        // 3. Confirm password
        if (trimmedNew !== trimmedConfirm) {
            return res.status(400).json({
                success: false,
                message: 'New password and confirmation password do not match.'
            });
        }

        // 4. Prevent same password
        if (trimmedCurrent === trimmedNew) {
            return res.status(400).json({
                success: false,
                message: 'New password must be different from your current password.'
            });
        }

        // 5. Fetch user
        const dbUser = await Users.findById(req.userId);

        if (!dbUser) {
            return res.status(404).json({
                success: false,
                message: 'User account not found. Please log in again.'
            });
        }

        // 6. Verify current password
        const isMatch = await bcrypt.compare(
            trimmedCurrent,
            dbUser.password
        );

        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: 'Incorrect current password. Please re-enter your current password.'
            });
        }

        // 7. Hash new password
        const hashedPassword = await bcrypt.hash(trimmedNew, 10);

        // 8. Update password and revoke old sessions
        dbUser.password = hashedPassword;
        dbUser.tokenVersion = (dbUser.tokenVersion ?? 0) + 1;

        await dbUser.save();

        // 9. Issue a fresh token for current session
        const token = issueTokenAndCookie(
            res,
            dbUser._id,
            dbUser.tokenVersion
        );

        return res.status(200).json({
            success: true,
            message: 'Your password has been changed successfully!',
            token
        });

    } catch (err) {

        console.error('Error in PostChangePassword:', err);

        return res.status(500).json({
            success: false,
            message: 'An error occurred while updating your password. Please try again.'
        });
    }
};

// ==================== FORGOT & RESET PASSWORD ====================

exports.PostForgotPassword = async (req, res) => {
    try {
        const rawEmail = req.body?.email;
        if (!rawEmail) {
            return res.status(400).json({
                success: false,
                message: 'Email address is required.'
            });
        }

        const email = String(rawEmail).trim().toLowerCase();
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (email.length > 254 || !emailRegex.test(email)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter a valid email address.'
            });
        }

        // Generic response prevents account enumeration
        const genericResponse = {
            success: true,
            message: 'If an account exists for this email, a password reset link and verification code have been sent.'
        };

        const user = await Users.findOne({ email });
        if (!user || user.isActive === false || user.role === 'Admin') {
            return res.status(200).json(genericResponse);
        }

        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashResetToken(rawToken);
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes

        const otp = generateOTP();
        const hashOtp = hashOTP(otp);

        user.resetPasswordTokenHash = tokenHash;
        user.resetPasswordExpiresAt = expiresAt;
        await user.save();

        await otp_data.deleteMany({ email, purpose: 'reset_password' });
        await otp_data.create({
            email,
            purpose: 'reset_password',
            hashOtp,
            expiresAt
        });

        const siteBase = String(process.env.SITE_URL || process.env.FRONTEND_URL || 'https://ezytekglobal.com').replace(/\/+$/, '');
        const resetUrl = `${siteBase}/reset-password?token=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(email)}`;

        await sendPasswordResetEmail(email, resetUrl, otp);

        return res.status(200).json(genericResponse);
    } catch (error) {
        console.error('Error in PostForgotPassword:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to send password reset email. Please try again.'
        });
    }
};

exports.PostResetPassword = async (req, res) => {
    try {
        const { email, token, otp, newPassword, confirmPassword } = req.body || {};

        if (!email || !newPassword || !confirmPassword) {
            return res.status(400).json({
                success: false,
                message: 'Email, new password, and confirmation password are required.'
            });
        }

        if (!token && !otp) {
            return res.status(400).json({
                success: false,
                message: 'A valid reset link token or 6-digit verification code is required.'
            });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const trimmedNew = String(newPassword).trim();
        const trimmedConfirm = String(confirmPassword).trim();

        if (trimmedNew.length < 6 || trimmedNew.length > 72) {
            return res.status(400).json({
                success: false,
                message: 'Password must be between 6 and 72 characters long.'
            });
        }

        if (trimmedNew !== trimmedConfirm) {
            return res.status(400).json({
                success: false,
                message: 'New password and confirmation password do not match.'
            });
        }

        const user = await Users.findOne({ email: normalizedEmail });
        if (!user || user.isActive === false || user.role === 'Admin') {
            return res.status(400).json({
                success: false,
                message: 'Invalid or expired password reset request.'
            });
        }

        let verified = false;

        if (token) {
            const incomingHash = hashResetToken(token);
            const notExpired = user.resetPasswordExpiresAt && user.resetPasswordExpiresAt > new Date();
            if (notExpired && user.resetPasswordTokenHash && timingSafeHexEqual(incomingHash, user.resetPasswordTokenHash)) {
                verified = true;
            }
        } else if (otp) {
            const trimmedOtp = String(otp).trim();
            if (!/^\d{6}$/.test(trimmedOtp)) {
                return res.status(400).json({
                    success: false,
                    message: 'Please enter a valid 6-digit verification code.'
                });
            }
            const otpRecord = await otp_data.findOne({ email: normalizedEmail, purpose: 'reset_password' });
            if (!otpRecord || otpRecord.expiresAt <= new Date()) {
                if (otpRecord) await otp_data.findByIdAndDelete(otpRecord._id);
                return res.status(400).json({
                    success: false,
                    message: 'Reset code has expired. Please request a new password reset.'
                });
            }
            if (otpRecord.attempts >= 5) {
                return res.status(429).json({
                    success: false,
                    message: 'Too many failed attempts. Please request a new password reset.'
                });
            }
            if (!verifyOTP(trimmedOtp, otpRecord.hashOtp)) {
                otpRecord.attempts += 1;
                await otpRecord.save();
                return res.status(400).json({
                    success: false,
                    message: 'Incorrect verification code. Please check and try again.'
                });
            }
            verified = true;
        }

        if (!verified) {
            return res.status(400).json({
                success: false,
                message: 'Reset link is invalid or has expired. Please request a new password reset.'
            });
        }

        user.password = await bcrypt.hash(trimmedNew, 10);
        user.tokenVersion = (user.tokenVersion ?? 0) + 1;
        user.resetPasswordTokenHash = null;
        user.resetPasswordExpiresAt = null;
        await user.save();

        await otp_data.deleteMany({ email: normalizedEmail, purpose: 'reset_password' });

        return res.status(200).json({
            success: true,
            message: 'Password reset successfully! Please sign in with your new password.'
        });
    } catch (error) {
        console.error('Error in PostResetPassword:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to reset password. Please try again.'
        });
    }
};

// ==================== ACCOUNT DELETION (EMAIL OTP) ====================

exports.SendDeleteAccountOtp = async (req, res) => {
    try {
        if (!req.isLoggedIn || !req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Session expired. Please sign in again.'
            });
        }

        const user = await Users.findById(req.userId).lean();
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Account not found.'
            });
        }

        if (user.role === 'Admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be deleted from self-service.'
            });
        }

        const email = String(user.email).trim().toLowerCase();
        const otp = generateOTP();
        const hashOtp = hashOTP(otp);
        const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

        await otp_data.deleteMany({ email, purpose: 'delete_account' });
        await otp_data.create({
            email,
            purpose: 'delete_account',
            hashOtp,
            expiresAt
        });

        await sendDeleteAccountOTP(email, otp);

        return res.status(200).json({
            success: true,
            message: `Account deletion OTP sent to ${email}`
        });
    } catch (error) {
        console.error('Error in SendDeleteAccountOtp:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to send account deletion OTP. Please try again.'
        });
    }
};

exports.ConfirmDeleteAccount = async (req, res) => {
    try {
        if (!req.isLoggedIn || !req.userId) {
            return res.status(401).json({
                success: false,
                code: 'UNAUTHORIZED',
                message: 'Session expired. Please sign in again.'
            });
        }

        const trimmedOtp = String(req.body?.otp || '').trim();
        if (!/^\d{6}$/.test(trimmedOtp)) {
            return res.status(400).json({
                success: false,
                message: 'Please enter the 6-digit verification OTP sent to your email.'
            });
        }

        const user = await Users.findById(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Account not found.'
            });
        }

        if (user.role === 'Admin') {
            return res.status(403).json({
                success: false,
                message: 'Administrator accounts cannot be deleted from self-service.'
            });
        }

        const email = String(user.email).trim().toLowerCase();
        const otpRecord = await otp_data.findOne({ email, purpose: 'delete_account' });
        if (!otpRecord) {
            return res.status(400).json({
                success: false,
                message: 'No active deletion verification found. Please request a new OTP.'
            });
        }

        if (otpRecord.expiresAt <= new Date()) {
            await otp_data.findByIdAndDelete(otpRecord._id);
            return res.status(400).json({
                success: false,
                message: 'OTP has expired. Please request a new verification code.'
            });
        }

        if (otpRecord.attempts >= 5) {
            return res.status(429).json({
                success: false,
                message: 'Too many failed attempts. Please request a new OTP.'
            });
        }

        if (!verifyOTP(trimmedOtp, otpRecord.hashOtp)) {
            otpRecord.attempts += 1;
            await otpRecord.save();
            return res.status(400).json({
                success: false,
                message: 'Incorrect OTP. Please check your email and try again.'
            });
        }

        // Permanently delete user account and associated personal data
        await Promise.all([
            Quote.deleteMany({ user: user._id }),
            Complaint.deleteMany({ userId: user._id }),
            otp_data.deleteMany({ email }),
            Users.findByIdAndDelete(user._id)
        ]);

        res.clearCookie('token', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax'
        });

        return res.status(200).json({
            success: true,
            message: 'Your account and associated data have been permanently deleted.'
        });
    } catch (error) {
        console.error('Error in ConfirmDeleteAccount:', error);
        return res.status(500).json({
            success: false,
            message: 'Unable to delete account right now. Please try again.'
        });
    }
};
