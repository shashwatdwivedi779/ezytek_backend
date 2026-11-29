const rateLimit = require('express-rate-limit');

const complaintLimiter = rateLimit({

    windowMs: 15 * 60 * 1000, // 15 minutes

    limit: 5,

    message: {
        success: false,
        message: "Too many complaint requests. Please try again later."
    },

    standardHeaders: 'draft-8',

    legacyHeaders: false

});

module.exports = complaintLimiter ;
