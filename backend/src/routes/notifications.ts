import { Router } from "express";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler, HttpError } from "../middleware/errorHandler.js";
import {
  deleteNotification,
  listNotifications,
  markAllRead,
  markNotificationRead,
} from "../services/notificationService.js";

const router = Router();

router.get(
  "",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const limit = Number.parseInt(String(req.query.limit || "50"), 10) || 50;
    const unreadOnly = String(req.query.unread_only || "false").toLowerCase() === "true";
    res.json(await listNotifications(req.user!.id, { page, limit, unreadOnly }));
  })
);

// /read-all MUST be registered before /:notification_id/read
router.put(
  "/read-all",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const count = await markAllRead(req.user!.id);
    res.json({ message: `Marked ${count} notifications as read` });
  })
);

router.put(
  "/:notification_id/read",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const notifId = Number.parseInt(req.params.notification_id, 10);
    const ok = await markNotificationRead(notifId, req.user!.id);
    if (!ok) throw new HttpError(404, "Notification not found");
    res.json({ message: "Notification marked as read" });
  })
);

router.delete(
  "/:notification_id",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const notifId = Number.parseInt(req.params.notification_id, 10);
    const ok = await deleteNotification(notifId, req.user!.id);
    if (!ok) throw new HttpError(404, "Notification not found");
    res.json({ message: "Notification deleted" });
  })
);

export default router;
