import { Router } from "express";
import { z } from "zod";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { createAuditLog } from "../services/auditService.js";
import {
  changePassword,
  forgotPassword,
  loginUser,
  refreshAuthToken,
  registerUser,
  resetPassword,
} from "../services/authService.js";

const router = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  full_name: z.string().min(2),
  phone: z.string().nullable().optional(),
  company_name: z.string().nullable().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  remember_me: z.boolean().optional(),
});

const refreshSchema = z.object({
  refresh_token: z.string().min(1),
});

const forgotSchema = z.object({
  email: z.string().email(),
});

const resetSchema = z.object({
  token: z.string().min(1),
  new_password: z.string().min(8),
});

const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8),
});

router.post(
  "/register",
  validateBody(registerSchema),
  asyncHandler(async (req, res) => {
    const result = await registerUser(req.body);
    res.status(201).json(result);
  })
);

router.post(
  "/login",
  validateBody(loginSchema),
  asyncHandler(async (req, res) => {
    const result = await loginUser(req.body);
    res.status(200).json(result);
  })
);

router.post(
  "/logout",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    if (req.user) {
      await createAuditLog({
        userId: req.user.id,
        companyId: req.user.company_id,
        action: "logout",
        resourceType: "auth",
        resourceId: String(req.user.id),
      });
    }
    res.status(200).json({ message: "Successfully logged out" });
  })
);

router.post(
  "/refresh",
  validateBody(refreshSchema),
  asyncHandler(async (req, res) => {
    const result = await refreshAuthToken(req.body.refresh_token);
    res.status(200).json(result);
  })
);

router.post(
  "/forgot-password",
  validateBody(forgotSchema),
  asyncHandler(async (req, res) => {
    await forgotPassword(req.body.email);
    res.status(200).json({ message: "If an account exists for that email, a reset link has been sent." });
  })
);

router.post(
  "/reset-password",
  validateBody(resetSchema),
  asyncHandler(async (req, res) => {
    await resetPassword(req.body.token, req.body.new_password);
    res.status(200).json({ message: "Password has been reset successfully" });
  })
);

router.post(
  "/change-password",
  authenticate,
  validateBody(changePasswordSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    await changePassword(req.user!, req.body.current_password, req.body.new_password);
    res.status(200).json({ message: "Password updated successfully" });
  })
);

export default router;
