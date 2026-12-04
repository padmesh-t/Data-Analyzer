import { Router } from "express";
import { z } from "zod";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { createAuditLog } from "../services/auditService.js";
import {
  createConversation,
  deleteConversation,
  getConversation,
  getMessages,
  listConversations,
  sendMessage,
  updateConversation,
} from "../services/conversationService.js";

const router = Router();

const createConvSchema = z.object({
  title: z.string().nullable().optional(),
  database_id: z.number().int().nullable().optional(),
});

const updateConvSchema = z.object({
  title: z.string().min(1).max(255).nullable().optional(),
  database_id: z.number().int().nullable().optional(),
});

const sendMsgSchema = z.object({
  content: z.string().min(1).max(10000),
});

router.get(
  "",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "20"), 10) || 20;
    res.json(await listConversations(req.user!.id, { page, perPage }));
  })
);

router.post(
  "",
  authenticate,
  validateBody(createConvSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const created = await createConversation(req.body, req.user!.id, req.user!.company_id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "create",
      resourceType: "conversation",
      resourceId: String(created.id),
    });
    res.status(201).json(created);
  })
);

router.get(
  "/:conversation_id",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const convId = Number.parseInt(req.params.conversation_id, 10);
    res.json(await getConversation(convId, req.user!.id));
  })
);

router.delete(
  "/:conversation_id",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const convId = Number.parseInt(req.params.conversation_id, 10);
    await deleteConversation(convId, req.user!.id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "delete",
      resourceType: "conversation",
      resourceId: String(convId),
    });
    res.json({ message: "Conversation deleted" });
  })
);

const updateHandler = asyncHandler(async (req: AuthRequest, res) => {
  const convId = Number.parseInt(req.params.conversation_id, 10);
  const updated = await updateConversation(convId, req.body, req.user!.id);
  await createAuditLog({
    userId: req.user!.id,
    companyId: req.user!.company_id,
    action: "update",
    resourceType: "conversation",
    resourceId: String(convId),
  });
  res.json(updated);
});

router.patch("/:conversation_id", authenticate, validateBody(updateConvSchema), updateHandler);
router.put("/:conversation_id", authenticate, validateBody(updateConvSchema), updateHandler);

router.get(
  "/:conversation_id/messages",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const convId = Number.parseInt(req.params.conversation_id, 10);
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "50"), 10) || 50;
    res.json(await getMessages(convId, req.user!.id, { page, perPage }));
  })
);

router.post(
  "/:conversation_id/messages",
  authenticate,
  validateBody(sendMsgSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const convId = Number.parseInt(req.params.conversation_id, 10);
    const msg = await sendMessage(convId, req.body.content, req.user!.id, req.user!.company_id);
    await createAuditLog({
      userId: req.user!.id,
      companyId: req.user!.company_id,
      action: "send_message",
      resourceType: "conversation",
      resourceId: String(convId),
    });
    res.json(msg);
  })
);

export default router;
