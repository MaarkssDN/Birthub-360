import { z } from 'zod';

export const shortText = z.string().trim().min(1).max(300);
export const brandSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(500),
});

export const assistantRequestSchema = z.object({
  kind: z.literal('assistant'),
  brand: brandSchema,
  // Chave estável da marca (distinta de brand.name/description, que são só texto de exibição) —
  // usada para persistir o histórico da conversa (AssistantMessage) escopado por marca. Opcional
  // para não quebrar contrato de quem já chama /studio com kind:"assistant" sem esse campo —
  // só /studio/stream exige em runtime, porque só ele persiste histórico.
  brandKey: z.literal('geral').optional(),
  inputs: z.object({
    question: z.string().trim().min(2).max(2_000),
    mode: z.enum(['internal', 'general']),
    localContext: z.string().trim().max(8_000).optional(),
    // Últimos turnos da mesma conversa (ver AssistantMessage) — sem isso o modelo respondia
    // cada pergunta como se fosse a primeira, sem memória do que já foi dito antes.
    history: z
      .array(
        z.object({
          sender: z.enum(['user', 'assistant']),
          text: z.string().trim().min(1).max(4_000),
        }),
      )
      .max(20)
      .optional(),
  }),
});

export const studioGenerationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('email'),
    brand: brandSchema,
    inputs: z.object({
      companyName: shortText,
      contactName: shortText,
      sector: shortText,
      role: shortText,
      technologies: z.array(shortText).max(20),
      companySize: shortText,
      tone: z.enum(['consultative', 'direct', 'roi_focused', 'hyper_personalized']),
    }),
  }),
  z.object({
    kind: z.literal('call_script'),
    brand: brandSchema,
    inputs: z.object({
      companyName: shortText,
      contactName: shortText,
      sector: shortText,
      role: shortText,
      technologies: z.array(shortText).max(20),
      companySize: shortText,
      tone: z.enum(['consultative', 'direct', 'roi_focused', 'hyper_personalized']),
    }),
  }),
  z.object({
    kind: z.literal('message'),
    brand: brandSchema,
    inputs: z.object({
      companyName: shortText,
      contactName: shortText,
      sector: shortText,
      role: shortText,
      technologies: z.array(shortText).max(20),
      companySize: shortText,
      tone: z.enum(['consultative', 'direct', 'roi_focused', 'hyper_personalized']),
    }),
  }),
  z.object({
    kind: z.literal('ocr_extract'),
    brand: brandSchema,
    inputs: z.object({
      rawText: z.string().trim().min(1).max(4_000),
    }),
  }),
  z.object({
    kind: z.literal('b2b_matrix'),
    brand: brandSchema,
    inputs: z.object({
      icp: shortText,
      solution: shortText,
    }),
  }),
  z.object({
    kind: z.literal('training'),
    brand: brandSchema,
    inputs: z.object({
      topic: z.string().trim().min(3).max(500),
    }),
  }),
  z.object({
    kind: z.literal('methodology'),
    brand: brandSchema,
    inputs: z.object({
      framework: z.enum(['spin', 'snap', 'aida', 'meddpicc', 'challenger']),
      targetPersona: shortText,
      companySegment: shortText,
      icpSize: shortText,
      techStack: z.string().trim().max(1_000),
      solutionName: shortText,
      mainPainPoint: z.string().trim().min(5).max(1_000),
      mainBenefit: z.string().trim().min(5).max(1_000),
    }),
  }),
  z.object({
    kind: z.literal('script'),
    brand: brandSchema,
    inputs: z.object({
      language: shortText,
      purpose: shortText,
      framework: shortText,
      complexity: shortText,
      customContext: z.string().trim().max(2_000),
    }),
  }),
  z.object({
    kind: z.literal('automation'),
    brand: brandSchema,
    inputs: z.object({
      triggerId: shortText,
      trigger: shortText,
      actionId: shortText,
      action: shortText,
      toolId: shortText,
      tool: shortText,
      aiLayerId: shortText,
      aiLayer: shortText,
      goal: z.string().trim().min(5).max(1_000),
    }),
  }),
  assistantRequestSchema,
  z.object({
    kind: z.literal('roleplay'),
    brand: brandSchema,
    inputs: z.object({
      persona: z.enum(['skeptical_cfo', 'strict_buyer', 'tech_director']),
      message: z.string().trim().min(2).max(2_000),
      transcript: z
        .array(
          z.object({
            sender: z.enum(['sdr', 'buyer']),
            text: z.string().trim().min(1).max(2_000),
          }),
        )
        .max(20),
      playbookContext: z.string().trim().max(4_000).optional(),
    }),
  }),
  z.object({
    kind: z.literal('roleplay_evaluation'),
    brand: brandSchema,
    inputs: z.object({
      persona: z.enum(['skeptical_cfo', 'strict_buyer', 'tech_director']),
      difficulty: z.enum(['facil', 'medio', 'dificil']),
      transcript: z
        .array(
          z.object({
            sender: z.enum(['sdr', 'buyer']),
            text: z.string().trim().min(1).max(2_000),
          }),
        )
        .min(1)
        .max(60),
    }),
  }),
  z.object({
    kind: z.literal('superagent'),
    brand: brandSchema,
    inputs: z.object({
      name: shortText,
      provider: shortText,
      model: shortText,
      role: shortText,
      temperature: z.number().min(0).max(2),
      memory: shortText,
      tools: z.array(shortText).max(20),
    }),
  }),
]);

export type StudioGenerationRequest = z.infer<typeof studioGenerationSchema>;

export const emailResultSchema = z.object({
  subject: z.string().trim().min(3).max(140),
  body: z.string().trim().min(40).max(4_000),
  icpAnalysis: z.string().trim().min(10).max(600),
});

export const callScriptResultSchema = z.object({
  opening: z.string().trim().min(10).max(500),
  discoveryQuestions: z.array(z.string().trim().min(10).max(300)).min(3).max(5),
  objectionTips: z
    .array(
      z.object({
        objection: z.string().trim().min(5).max(300),
        response: z.string().trim().min(10).max(500),
      }),
    )
    .min(2)
    .max(4),
  closing: z.string().trim().min(10).max(400),
  icpAnalysis: z.string().trim().min(10).max(600),
});

export const messageResultSchema = z.object({
  body: z.string().trim().min(20).max(700),
  followUpSuggestion: z.string().trim().min(10).max(300),
  icpAnalysis: z.string().trim().min(10).max(600),
});

export const ocrExtractResultSchema = z.object({
  tradeName: z.string().trim().min(1).max(200).nullable(),
  segment: z.string().trim().max(150).nullable(),
  location: z.string().trim().max(150).nullable(),
  phone: z.string().trim().max(40).nullable(),
  email: z.string().trim().max(150).nullable(),
  website: z.string().trim().max(200).nullable(),
  contactName: z.string().trim().max(150).nullable(),
  contactRole: z.string().trim().max(150).nullable(),
  confidence: z.enum(['alta', 'media', 'baixa']),
});

export const b2bResultSchema = z.object({
  pains: z.array(z.string().trim().min(10).max(700)).min(3).max(5),
  questions: z.array(z.string().trim().min(10).max(700)).min(3).max(5),
  objections: z
    .array(
      z.object({
        objection: z.string().trim().min(5).max(500),
        rebuttal: z.string().trim().min(10).max(1_000),
      }),
    )
    .min(3)
    .max(5),
});

export const trainingResultSchema = z.object({
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(20).max(700),
  steps: z
    .array(
      z.object({
        step: z.number().int().positive(),
        title: z.string().trim().min(3).max(180),
        detail: z.string().trim().min(20).max(1_200),
        tip: z.string().trim().min(10).max(600),
      }),
    )
    .min(3)
    .max(5),
});

// Saída da IA da metodologia (SPIN/SNAP/AIDA/MEDDPICC/Challenger) com
// artefato de cópia (fullwidth/zero-width): type em variante ('ｓｐｉｎ')
// reprovava no discriminatedUnion e a estratégia inteira era perdida no
// invokeStructured; item só-invisível contava para o min() das listas e
// pergunta nas duas grafias duplicava. Texto livre preserva a grafia e
// perde só o invisível; type desconhecido segue falhando explícito.
const METHODOLOGY_INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;

function cleanMethodologyFreeText(value: string): string {
  return value.replace(METHODOLOGY_INVISIBLE_COPY_CHARS, '').trim();
}

function methodologyText(min: number, max: number) {
  return z.string().transform(cleanMethodologyFreeText).pipe(z.string().min(min).max(max));
}

function methodologyList(itemMin: number, itemMax: number, min: number, max: number) {
  return z
    .array(z.string())
    .transform((values) => {
      const seen = new Set<string>();
      return values.map(cleanMethodologyFreeText).filter((value) => {
        if (!value) return false;
        const key = value.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    })
    .pipe(z.array(z.string().min(itemMin).max(itemMax)).min(min).max(max));
}

export const methodologyMetaSchema = z.object({
  persona: methodologyText(1, 300),
  icpSize: methodologyText(1, 300),
  fitAssessment: methodologyText(10, 300),
});

const methodologyUnionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('spin'),
    meta: methodologyMetaSchema,
    situation: methodologyList(10, 700, 3, 5),
    problem: methodologyList(10, 700, 3, 5),
    implication: methodologyList(10, 700, 3, 5),
    needPayoff: methodologyList(10, 700, 3, 5),
  }),
  z.object({
    type: z.literal('snap'),
    meta: methodologyMetaSchema,
    simple: z.object({
      description: methodologyText(20, 1_000),
      checklist: methodologyList(5, 300, 2, 5),
    }),
    invaluable: z.object({
      description: methodologyText(20, 1_000),
      differentiator: methodologyText(10, 500),
    }),
    align: z.object({
      description: methodologyText(20, 1_000),
      strategicFit: methodologyText(10, 500),
    }),
    priorities: z.object({
      description: methodologyText(20, 1_000),
      urgencyTrigger: methodologyText(10, 500),
    }),
  }),
  z.object({
    type: z.literal('aida'),
    meta: methodologyMetaSchema,
    attention: z.object({
      hook: methodologyText(1, 300),
      opening: methodologyText(20, 1_000),
    }),
    interest: z.object({ body: methodologyText(20, 1_500) }),
    desire: z.object({ proof: methodologyText(20, 1_500) }),
    action: z.object({ cta: methodologyText(10, 500) }),
  }),
  z.object({
    type: z.literal('meddpicc'),
    meta: methodologyMetaSchema,
    metrics: methodologyText(10, 700),
    economicBuyer: methodologyText(10, 700),
    decisionCriteria: methodologyText(10, 700),
    decisionProcess: methodologyText(10, 700),
    paperProcess: methodologyText(10, 700),
    identifiedPain: methodologyText(10, 700),
    champion: methodologyText(10, 700),
    competitors: methodologyText(10, 700),
  }),
  z.object({
    type: z.literal('challenger'),
    meta: methodologyMetaSchema,
    teach: z.object({ title: methodologyText(1, 300), script: methodologyText(20, 1_500) }),
    tailor: z.object({ title: methodologyText(1, 300), script: methodologyText(20, 1_500) }),
    takeControl: z.object({
      title: methodologyText(1, 300),
      script: methodologyText(20, 1_500),
    }),
  }),
]);

export const methodologyResultSchema = z.preprocess((value) => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (typeof record.type === 'string') {
      return {
        ...record,
        type: record.type
          .normalize('NFKC')
          .replace(METHODOLOGY_INVISIBLE_COPY_CHARS, '')
          .trim()
          .toLowerCase(),
      };
    }
  }
  return value;
}, methodologyUnionSchema);

export const superagentAiResultSchema = z.object({
  summary: z.string().trim().min(20).max(700),
  systemPrompt: z.string().trim().min(200).max(8_000),
});

// Saída da IA do roleplay com artefato de cópia (fullwidth/zero-width): nota
// textual em variante ('８５', '70,0') reprovava no z.number() cru e a
// avaliação inteira era perdida no invokeStructured; texto só-invisível
// contava para o min() (trim não remove zero-width) e passava como
// réplica/resumo válido em branco; força nas duas grafias duplicava.
// Texto livre preserva a grafia e perde só o invisível; nota só-invisível/
// fração/fora de 0–100 falha explícito — nunca nota fabricada
// (roleplay/AGENTS.md: falha de IA explícita e testada).
const INVISIBLE_COPY_CHARS = /[\u200B-\u200D\uFEFF\u00AD]/g;

function cleanRoleplayFreeText(value: string): string {
  return value.replace(INVISIBLE_COPY_CHARS, '').trim();
}

function roleplayFreeText(min: number, max: number) {
  return z.string().transform(cleanRoleplayFreeText).pipe(z.string().min(min).max(max));
}

const roleplayScore = z
  .union([z.number(), z.string()])
  .transform((value) =>
    typeof value === 'number'
      ? value
      : Number(
          value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim().replace(',', '.') ||
            Number.NaN,
        ),
  )
  .pipe(z.number().int().min(0).max(100));

const roleplayFreeTextList = z
  .array(z.string())
  .transform((values) => {
    const seen = new Set<string>();
    return values.map(cleanRoleplayFreeText).filter((value) => {
      if (!value) return false;
      const key = value.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  })
  .pipe(z.array(z.string().min(3).max(300)).min(1).max(6));

export const roleplayResultSchema = z.object({
  reply: roleplayFreeText(10, 1_200),
  feedback: roleplayFreeText(10, 800),
  clarity: roleplayScore,
  objectionHandling: roleplayScore,
});

// Parecer técnico da sessão completa (não de um turno isolado) — ver generateRoleplayEvaluation.
export const roleplayEvaluationResultSchema = z.object({
  overallScore: roleplayScore,
  clarityScore: roleplayScore,
  objectionHandlingScore: roleplayScore,
  closingScore: roleplayScore,
  strengths: roleplayFreeTextList,
  improvements: roleplayFreeTextList,
  summary: roleplayFreeText(30, 1_200),
});
