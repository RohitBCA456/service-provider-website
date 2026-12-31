import rateLimit from "express-rate-limit";

const limiter = (limit) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many requests, please try again later." },
  });

export const authLimiter = limiter(20);
export const contactLimiter = limiter(5);
