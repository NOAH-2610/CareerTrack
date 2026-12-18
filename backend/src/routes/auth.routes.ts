import { Router } from "express";
import { register, login } from "../controllers/auth.controller";
import { authenticateToken } from "../middleware/auth.middleware";
import {
    loginRateLimiter,
    registerRateLimiter,
} from "../middleware/authRateLimit.middleware";

const router = Router();

router.post("/register", registerRateLimiter, register);
router.post("/login", loginRateLimiter, login);

router.get("/me", authenticateToken, (req, res) => {
    res.status(200).json({
        message: "Authentication successful.",
        userId: req.authenticatedUserId,
    });
});

export default router;