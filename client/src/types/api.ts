export type UserRole = "user" | "admin";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SkillCatalogItem {
  id: string;
  name: string;
  aliases: string[];
  category: string;
  description: string;
  prerequisites: string[];
  implies: string[];
  related: Array<{ skillId: string; transfer: number }>;
  ambiguous: boolean;
}

export interface RoleSkillReq {
  skillId: string;
  requiredLevel: number;
  weight: 1 | 2 | 3;
  rationale: string;
}

export interface AnyOfGroupReq {
  id: string;
  label: string;
  requiredLevel: number;
  weight: 1 | 2 | 3;
  rationale: string;
  options: Array<{ skillId: string; rationale: string }>;
}

export interface RoleCatalogItem {
  id: string;
  title: string;
  description: string;
  interestTags: string[];
  skills: RoleSkillReq[];
  anyOfGroups: AnyOfGroupReq[];
}

export interface ProfileData {
  userId: string;
  education: Array<{ degree: string; field: string; institution: string; year?: number }>;
  experience: Array<{ title: string; domain: string; summary: string; months: number }>;
  interests: string[];
  weeklyHours: number;
  targetRoleId: string | null;
  preferences: {
    cost: "any" | "free" | "paid";
    formats: string[];
  };
}

export interface ResumeCandidate {
  skillId: string;
  name: string;
  type: "explicit" | "suggested" | "inferred";
  evidenceSnippet: string;
  section: string;
  charStart: number;
  charEnd: number;
  detectionConfidence: number;
  rule: string;
  similarity: number | null;
  suggestedEvidenceFactor: number;
  decision: "pending" | "accepted" | "rejected";
}

export interface ResumeRecord {
  _id: string;
  status: "parsed" | "confirmed" | "failed";
  pageCount: number;
  layoutMode: string;
  sectionsFound: string[];
  candidates: ResumeCandidate[];
  excludedNegatedOrAspirationalCount: number;
  datasetVersion: string | null;
  modelVersion: string | null;
  createdAt: string;
}

export interface UserSkillRecord {
  _id: string;
  skillId: string;
  level: number;
  provisional: boolean;
  source: "manual" | "explicit" | "suggested" | "inferred";
  confirmed: boolean;
  evidence: Array<{
    kind: string;
    factor: number;
    section: string | null;
    snippet: string | null;
  }>;
}

export interface GapItemResult {
  id: string;
  isGroup: boolean;
  label: string;
  skillId: string;
  groupOptions: string[];
  category: string;
  weight: 1 | 2 | 3;
  requiredLevel: number;
  userLevel: number;
  directCoverage: number;
  transferCoverage: number;
  coverage: number;
  coverageSource: "direct" | "transfer" | "none";
  transferFromSkillId: string | null;
  transferValue: number | null;
  displayLabel: string;
  evidenceFactor: number;
  gapClass: "strength" | "weak" | "missing";
  dependentsCount: number;
  priority: number;
  rationale: string;
}

export interface AnalysisRecord {
  _id: string;
  roleId: string;
  roleTitle: string;
  scores: {
    matchScore: number;
    evidenceScore: number;
    totalWeight: number;
    weightedCoverage: number;
    weightedEvidence: number;
  };
  band: "Foundation" | "Developing" | "Approaching" | "Meets platform criteria";
  bandReason: string;
  disclaimer: string;
  items: GapItemResult[];
  priorityOrder: string[];
  countsByClass: {
    strength: number;
    weak: number;
    missing: number;
  };
  coreProjectCount: number;
  datasetVersion: string;
  modelVersion: string;
  scoringVersion: string;
  createdAt: string;
}

export const PROFICIENCY_LEVELS = [
  { level: 0, label: "None", description: "No hands-on experience yet." },
  { level: 1, label: "Beginner", description: "Basic familiarity; can follow tutorials." },
  { level: 2, label: "Working", description: "Uses independently on routine tasks." },
  { level: 3, label: "Proficient", description: "Solves complex problems and debugs confidently." },
  { level: 4, label: "Advanced", description: "Designs architecture and mentors others." },
] as const;
