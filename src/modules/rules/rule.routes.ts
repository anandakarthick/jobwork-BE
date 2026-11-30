import { Router } from 'express';
import { asyncHandler } from '../../middleware/async-handler';
import { requireAuth, requirePermission } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  companyParamSchema,
  lessonParamsSchema,
  saveRuleSchema,
  updateLessonSchema,
  versionParamsSchema,
} from './rule.schema';
import * as rules from './rule.service';

/** The brand's common rule and what the chats taught (mounted under /companies). */
export const ruleRouter = Router();

ruleRouter.use(requireAuth);

ruleRouter.get(
  '/:id/common-rule',
  requirePermission('companies.view'),
  validate(companyParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await rules.getCommonRule(Number(req.params.id)));
  }),
);

ruleRouter.put(
  '/:id/common-rule',
  requirePermission('companies.edit'),
  validate(companyParamSchema, 'params'),
  validate(saveRuleSchema),
  asyncHandler(async (req, res) => {
    res.json(await rules.saveCommonRule(Number(req.params.id), req.body));
  }),
);

ruleRouter.get(
  '/:id/common-rule/versions/:versionId',
  requirePermission('companies.view'),
  validate(versionParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await rules.getRuleVersion(Number(req.params.id), Number(req.params.versionId)));
  }),
);

ruleRouter.post(
  '/:id/common-rule/versions/:versionId/restore',
  requirePermission('companies.edit'),
  validate(versionParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await rules.restoreRuleVersion(Number(req.params.id), Number(req.params.versionId)));
  }),
);

ruleRouter.patch(
  '/:id/lessons/:lessonId',
  requirePermission('companies.edit'),
  validate(lessonParamsSchema, 'params'),
  validate(updateLessonSchema),
  asyncHandler(async (req, res) => {
    res.json(await rules.updateLesson(Number(req.params.id), Number(req.params.lessonId), req.body));
  }),
);

ruleRouter.post(
  '/:id/lessons/:lessonId/merge',
  requirePermission('companies.edit'),
  validate(lessonParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await rules.mergeLesson(Number(req.params.id), Number(req.params.lessonId)));
  }),
);

ruleRouter.delete(
  '/:id/lessons/:lessonId',
  requirePermission('companies.edit'),
  validate(lessonParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    res.json(await rules.deleteLesson(Number(req.params.id), Number(req.params.lessonId)));
  }),
);
