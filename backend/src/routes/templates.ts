import { Router } from "express";
import { z } from "zod";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { asyncHandler } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import {
  createTemplate,
  deleteTemplate,
  getTemplate,
  listTemplates,
  updateTemplate,
} from "../services/templateService.js";

const router = Router();

const createTemplateSchema = z.object({
  title: z.string().min(1).max(255),
  description: z.string().nullable().optional(),
  natural_language: z.string().min(1).max(5000),
  generated_sql: z.string().nullable().optional(),
  database_id: z.number().int().nullable().optional(),
});

const updateTemplateSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  description: z.string().nullable().optional(),
  natural_language: z.string().min(1).max(5000).optional(),
  generated_sql: z.string().nullable().optional(),
});

router.get(
  "",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const page = Number.parseInt(String(req.query.page || "1"), 10) || 1;
    const perPage = Number.parseInt(String(req.query.per_page || "50"), 10) || 50;
    const search = req.query.search ? String(req.query.search) : undefined;
    res.json(await listTemplates(req.user!.id, { page, perPage, search }));
  })
);

router.post(
  "",
  authenticate,
  validateBody(createTemplateSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const created = await createTemplate(req.body, req.user!.id, req.user!.company_id);
    res.status(201).json(created);
  })
);

router.get(
  "/:template_id",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const templateId = Number.parseInt(req.params.template_id, 10);
    res.json(await getTemplate(templateId, req.user!.id));
  })
);

router.put(
  "/:template_id",
  authenticate,
  validateBody(updateTemplateSchema),
  asyncHandler(async (req: AuthRequest, res) => {
    const templateId = Number.parseInt(req.params.template_id, 10);
    res.json(await updateTemplate(templateId, req.body, req.user!.id));
  })
);

router.delete(
  "/:template_id",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const templateId = Number.parseInt(req.params.template_id, 10);
    await deleteTemplate(templateId, req.user!.id);
    res.json({ message: "Template deleted" });
  })
);

router.post(
  "/:template_id/instantiate",
  authenticate,
  asyncHandler(async (req: AuthRequest, res) => {
    const templateId = Number.parseInt(req.params.template_id, 10);
    res.json(await getTemplate(templateId, req.user!.id));
  })
);

export default router;
