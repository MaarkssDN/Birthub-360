import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { routeParam } from '../../../shared/http/routeParams.js';
import { validateRequest } from '../../../shared/middlewares/validateRequest.js';
import {
  type DecisionQuestionInput,
  evaluateLeadOrDealDecisions,
  GeminiApiNotConfiguredError,
  getDeepResearchStatus,
  runCopilotInteraction,
  startDeepAccountResearch,
  synthesizeSalesSpeech,
} from '../services/geminiApiSuite.service.js';

export const geminiFeaturesRoutes = Router();

const piiValueSchema = z.object({
  token: z.string().trim().min(1).max(60),
  value: z.string().trim().max(300).nullable().optional(),
});

const copilotInteractSchema = z.object({
  message: z.string().trim().min(1).max(8000),
  previousInteractionId: z.string().trim().min(1).max(200).optional(),
  systemInstruction: z.string().trim().max(4000).optional(),
  maxOutputTokens: z.number().int().min(64).max(8192).optional(),
  piiValues: z.array(piiValueSchema).max(20).optional(),
});

const decisionQuestionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('noul'),
    instructions: z.string().trim().min(3).max(1000),
  }),
  z.object({
    type: z.literal('choice'),
    instructions: z.string().trim().min(3).max(1000),
    criteria: z.record(z.string().trim().min(1), z.string().trim().min(1)),
  }),
  z.object({
    type: z.literal('score'),
    instructions: z.string().trim().min(3).max(1000),
    criteria: z.array(z.string().trim().min(1)).min(2).max(10),
  }),
]);

const DEFAULT_LEAD_QUALIFICATION_QUESTIONS: Record<string, DecisionQuestionInput> = {
  has_clear_need: {
    type: 'noul',
    instructions: 'Does the lead express a clear business pain or buying need?',
  },
  decision_maker_engaged: {
    type: 'noul',
    instructions: 'Is a budget holder or decision maker involved in the conversation?',
  },
  deal_readiness: {
    type: 'score',
    instructions: 'Rate overall deal readiness from cold to ready-to-close.',
    criteria: ['cold', 'exploring', 'evaluating', 'ready_to_close'],
  },
};

const decisionsEvaluateSchema = z.object({
  context: z.string().trim().min(10).max(16000),
  questions: z.record(z.string().trim().min(1), decisionQuestionSchema).optional(),
  piiValues: z.array(piiValueSchema).max(20).optional(),
});

const ttsSynthesizeSchema = z.object({
  segments: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(4000),
        speaker: z.string().trim().min(1).max(80).optional(),
        style: z.string().trim().min(1).max(300).optional(),
      }),
    )
    .min(1)
    .max(30),
  speakers: z
    .array(
      z.object({
        speaker: z.string().trim().min(1).max(80),
        voice: z.string().trim().min(1).max(80),
        language: z.string().trim().min(2).max(20).optional(),
      }),
    )
    .max(10)
    .optional(),
  defaultVoice: z.string().trim().min(1).max(80).optional(),
  language: z.string().trim().min(2).max(20).optional(),
});

const deepResearchStartSchema = z.object({
  topic: z.string().trim().min(5).max(4000),
  exhaustive: z.boolean().optional(),
  piiValues: z.array(piiValueSchema).max(20).optional(),
});

function handleGeminiRouteError(err: unknown, res: Response, next: NextFunction): void {
  if (err instanceof GeminiApiNotConfiguredError) {
    res.status(err.statusCode).json({ success: false, error: err.message });
    return;
  }
  next(err);
}

// 1. Stateful Sales Copilot & Roleplay Coach (Interactions API + gemini-4-hydrogen)
geminiFeaturesRoutes.post(
  '/copilot/interact',
  validateRequest(copilotInteractSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await runCopilotInteraction(req.body);
      res.json({ success: true, data });
    } catch (err) {
      handleGeminiRouteError(err, res, next);
    }
  },
);

// 2. Calibrated Lead / Deal Qualification & Rubric Scoring (Decisions API + gemini-decision-1)
geminiFeaturesRoutes.post(
  '/decisions/evaluate',
  validateRequest(decisionsEvaluateSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const questions =
        req.body.questions && Object.keys(req.body.questions).length > 0
          ? req.body.questions
          : DEFAULT_LEAD_QUALIFICATION_QUESTIONS;
      const data = await evaluateLeadOrDealDecisions({
        context: req.body.context,
        questions,
        piiValues: req.body.piiValues,
      });
      res.json({ success: true, data });
    } catch (err) {
      handleGeminiRouteError(err, res, next);
    }
  },
);

// 3. Multi-Speaker Sales Voice & Roleplay Audio (Gemini 3.8 TTS)
geminiFeaturesRoutes.post(
  '/tts/synthesize',
  validateRequest(ttsSynthesizeSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await synthesizeSalesSpeech(req.body);
      res.json({ success: true, data });
    } catch (err) {
      handleGeminiRouteError(err, res, next);
    }
  },
);

// 4a. Start Background Deep Account & Prospect Research (Deep Research Agent)
geminiFeaturesRoutes.post(
  '/research/start',
  validateRequest(deepResearchStartSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await startDeepAccountResearch(req.body);
      res.status(202).json({ success: true, data });
    } catch (err) {
      handleGeminiRouteError(err, res, next);
    }
  },
);

// 4b. Poll Deep Research Status & Report
geminiFeaturesRoutes.get(
  '/research/:interactionId',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const interactionId = routeParam(req.params.interactionId, 'interactionId').trim();
      if (!interactionId || interactionId.length > 200) {
        res.status(400).json({ success: false, error: 'interactionId inválido.' });
        return;
      }
      const data = await getDeepResearchStatus(interactionId);
      res.json({ success: true, data });
    } catch (err) {
      handleGeminiRouteError(err, res, next);
    }
  },
);
