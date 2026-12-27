import { z } from "zod";

export const sectionNameSchema = z.enum([
  "summary",
  "skills",
  "experience",
  "projects",
  "education",
  "certifications",
  "other",
]);

export const extractionTypeSchema = z.enum(["explicit", "suggested", "inferred"]);
export const gapClassSchema = z.enum(["strength", "weak", "missing"]);
export const readinessBandSchema = z.enum([
  "Foundation",
  "Developing",
  "Approaching",
  "Meets platform criteria",
]);

export const extractedSkillCandidateSchema = z.object({
  skillId: z.string(),
  name: z.string(),
  type: extractionTypeSchema,
  evidenceSnippet: z.string(),
  section: sectionNameSchema,
  charStart: z.number().int().min(0),
  charEnd: z.number().int().min(0),
  detectionConfidence: z.number().min(0).max(1),
  rule: z.string(),
  similarity: z.number().min(0).max(1).nullable(),
  suggestedEvidenceFactor: z.number().min(0).max(1),
});

export const parseExtractResponseSchema = z.object({
  pageCount: z.number().int().min(1),
  layoutMode: z.enum(["single_column", "two_column", "mixed"]),
  sectionsFound: z.array(sectionNameSchema),
  candidates: z.array(extractedSkillCandidateSchema),
  excludedNegatedOrAspirationalCount: z.number().int().min(0),
  datasetVersion: z.string(),
  modelVersion: z.string(),
});

export const confirmedSkillInputSchema = z.object({
  skillId: z.string(),
  level: z.number().int().min(0).max(4),
  evidenceFactor: z.number().min(0).max(1),
  provisional: z.boolean(),
  describedInProjectOrExperience: z.boolean(),
  completedPlatformProject: z.boolean(),
});

export const analyzeRequestSchema = z.object({
  roleId: z.string(),
  skills: z.array(confirmedSkillInputSchema),
  completedOrDescribedCoreProjectCount: z.number().int().min(0).nullable().optional(),
});

export const gapItemResultSchema = z.object({
  id: z.string(),
  isGroup: z.boolean(),
  label: z.string(),
  skillId: z.string(),
  groupOptions: z.array(z.string()),
  category: z.string(),
  weight: z.number().int().min(1).max(3),
  requiredLevel: z.number().int().min(1).max(4),
  userLevel: z.number().int().min(0).max(4),
  directCoverage: z.number().min(0).max(1),
  transferCoverage: z.number().min(0).max(1),
  coverage: z.number().min(0).max(1),
  coverageSource: z.enum(["direct", "transfer", "none"]),
  transferFromSkillId: z.string().nullable(),
  transferValue: z.number().min(0).max(0.5).nullable(),
  displayLabel: z.string(),
  evidenceFactor: z.number().min(0).max(1),
  gapClass: gapClassSchema,
  dependentsCount: z.number().int().min(0),
  priority: z.number().min(0),
  rationale: z.string(),
});

export const analysisScoresSchema = z.object({
  matchScore: z.number().min(0).max(100),
  evidenceScore: z.number().min(0).max(1),
  totalWeight: z.number().int().min(0),
  weightedCoverage: z.number().min(0),
  weightedEvidence: z.number().min(0),
});

export const analyzeResponseSchema = z.object({
  roleId: z.string(),
  roleTitle: z.string(),
  scores: analysisScoresSchema,
  band: readinessBandSchema,
  bandReason: z.string(),
  disclaimer: z.string(),
  items: z.array(gapItemResultSchema),
  priorityOrder: z.array(z.string()),
  countsByClass: z.object({
    strength: z.number().int().min(0),
    weak: z.number().int().min(0),
    missing: z.number().int().min(0),
  }),
  coreProjectCount: z.number().int().min(0),
  datasetVersion: z.string(),
  modelVersion: z.string(),
  scoringVersion: z.string(),
});

export type ParseExtractResponse = z.infer<typeof parseExtractResponseSchema>;
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;
export type AnalyzeResponse = z.infer<typeof analyzeResponseSchema>;
