"""Pydantic request/response contracts for FastAPI internal endpoints."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SectionName = Literal[
    "summary",
    "skills",
    "experience",
    "projects",
    "education",
    "certifications",
    "other",
]
ExtractionType = Literal["explicit", "suggested", "inferred"]
GapClass = Literal["strength", "weak", "missing"]
ReadinessBand = Literal[
    "Foundation",
    "Developing",
    "Approaching",
    "Meets platform criteria",
]


class ExtractedSkillCandidate(BaseModel):
    skillId: str
    name: str
    type: ExtractionType
    evidenceSnippet: str
    section: SectionName
    charStart: int = Field(ge=0)
    charEnd: int = Field(ge=0)
    detectionConfidence: float = Field(ge=0.0, le=1.0)
    rule: str
    similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    suggestedEvidenceFactor: float = Field(ge=0.0, le=1.0)


class ParseExtractResponse(BaseModel):
    pageCount: int = Field(ge=1)
    layoutMode: Literal["single_column", "two_column", "mixed"]
    sectionsFound: list[SectionName]
    candidates: list[ExtractedSkillCandidate]
    excludedNegatedOrAspirationalCount: int = Field(ge=0)
    datasetVersion: str
    modelVersion: str


class ConfirmedSkillInput(BaseModel):
    skillId: str
    level: int = Field(ge=0, le=4)
    evidenceFactor: float = Field(ge=0.0, le=1.0)
    provisional: bool = False
    describedInProjectOrExperience: bool = False
    completedPlatformProject: bool = False


class AnalyzeRequest(BaseModel):
    roleId: str
    skills: list[ConfirmedSkillInput] = Field(default_factory=list)
    completedOrDescribedCoreProjectCount: int | None = Field(default=None, ge=0)


class GapItemResult(BaseModel):
    id: str
    isGroup: bool = False
    label: str
    skillId: str
    groupOptions: list[str] = Field(default_factory=list)
    category: str
    weight: int = Field(ge=1, le=3)
    requiredLevel: int = Field(ge=1, le=4)
    userLevel: int = Field(ge=0, le=4)
    directCoverage: float = Field(ge=0.0, le=1.0)
    transferCoverage: float = Field(ge=0.0, le=1.0)
    coverage: float = Field(ge=0.0, le=1.0)
    coverageSource: Literal["direct", "transfer", "none"]
    transferFromSkillId: str | None = None
    transferValue: float | None = Field(default=None, ge=0.0, le=0.5)
    displayLabel: str
    evidenceFactor: float = Field(ge=0.0, le=1.0)
    gapClass: GapClass
    dependentsCount: int = Field(ge=0)
    priority: float = Field(ge=0.0)
    rationale: str


class AnalysisScores(BaseModel):
    matchScore: float = Field(ge=0.0, le=100.0)
    evidenceScore: float = Field(ge=0.0, le=1.0)
    totalWeight: int = Field(ge=0)
    weightedCoverage: float = Field(ge=0.0)
    weightedEvidence: float = Field(ge=0.0)


class AnalyzeResponse(BaseModel):
    roleId: str
    roleTitle: str
    scores: AnalysisScores
    band: ReadinessBand
    bandReason: str
    disclaimer: str
    items: list[GapItemResult]
    priorityOrder: list[str]
    countsByClass: dict[GapClass, int]
    coreProjectCount: int = Field(ge=0)
    datasetVersion: str
    modelVersion: str
    scoringVersion: str


# ==================== Phase 8: Recommend & Roadmap Contracts ====================


class ProfileEducationInput(BaseModel):
    degree: str
    field: str


class ProfileExperienceInput(BaseModel):
    title: str
    domain: str = ""
    summary: str = ""


class CareerRecommendationsRequest(BaseModel):
    skills: list[ConfirmedSkillInput] = Field(default_factory=list)
    education: list[ProfileEducationInput] = Field(default_factory=list)
    experience: list[ProfileExperienceInput] = Field(default_factory=list)
    interests: list[str] = Field(default_factory=list)


class CareerRecommendationItem(BaseModel):
    roleId: str
    roleTitle: str
    fitScore: float = Field(ge=0.0, le=1.0)
    matchScore: float = Field(ge=0.0, le=100.0)
    semanticSimilarity: float = Field(ge=0.0, le=1.0)
    interestOverlap: float = Field(ge=0.0, le=1.0)
    components: dict[str, float]
    band: ReadinessBand
    topStrengths: list[str]
    topGaps: list[str]


class CareerRecommendationsResponse(BaseModel):
    sufficientData: bool
    message: str | None = None
    disclaimer: str
    recommendations: list[CareerRecommendationItem]
    datasetVersion: str
    modelVersion: str
    scoringVersion: str


class SkillGapResourceQuery(BaseModel):
    skillId: str
    currentLevel: int = Field(ge=0, le=4)
    targetLevel: int = Field(ge=1, le=4)


class ResourceRecommendationsRequest(BaseModel):
    skills: list[SkillGapResourceQuery]
    costPreference: Literal["any", "free", "paid"] = "free"
    formatPreferences: list[str] = Field(default_factory=list)
    disabledResourceIds: list[str] = Field(default_factory=list)


class ResourceRecommendationItem(BaseModel):
    id: str
    title: str
    provider: str
    url: str
    type: str
    cost: str
    fromLevel: int
    toLevel: int
    estimatedHours: float
    lastVerified: str
    score: float
    components: dict[str, float]
    whyChosen: str


class SkillResourceGroup(BaseModel):
    skillId: str
    skillName: str
    resources: list[ResourceRecommendationItem]
    message: str | None = None


class ResourceRecommendationsResponse(BaseModel):
    groups: list[SkillResourceGroup]
    datasetVersion: str
    modelVersion: str
    scoringVersion: str


class ProjectGapInput(BaseModel):
    skillId: str
    priority: float = Field(ge=0.0)


class ProjectRecommendationsRequest(BaseModel):
    gaps: list[ProjectGapInput]
    confirmedSkills: list[ConfirmedSkillInput] = Field(default_factory=list)


class ProjectRecommendationItem(BaseModel):
    id: str
    title: str
    brief: str
    difficulty: str
    estimatedHours: float
    prerequisites: list[str]
    gapsAddressed: list[str]
    gapLabelsAddressed: list[str]
    priorityCovered: float
    priorityPerHour: float
    deliverables: list[str]
    acceptanceChecklist: list[str]


class ProjectRecommendationsResponse(BaseModel):
    projects: list[ProjectRecommendationItem]
    blockedByPrerequisitesCount: int = Field(ge=0)
    disclaimer: str
    datasetVersion: str
    scoringVersion: str


class RoadmapRequest(BaseModel):
    roleId: str
    skills: list[ConfirmedSkillInput] = Field(default_factory=list)
    weeklyHours: float = Field(ge=1.0, le=80.0, default=8.0)
    costPreference: Literal["any", "free", "paid"] = "free"
    formatPreferences: list[str] = Field(default_factory=list)
    completedSkillIds: list[str] = Field(default_factory=list)
    disabledResourceIds: list[str] = Field(default_factory=list)


class RoadmapItem(BaseModel):
    itemId: str
    skillId: str
    skillName: str
    currentLevel: int
    targetLevel: int
    priority: float
    isPrerequisiteOnly: bool
    prerequisitesMetByPlan: list[str]
    estimatedHours: float
    partIndex: int
    totalParts: int
    practiceTask: str
    checklist: list[str]
    resources: list[ResourceRecommendationItem]
    completed: bool = False


class RoadmapMilestone(BaseModel):
    week: int
    totalEstimatedHours: float
    items: list[RoadmapItem]


class RoadmapResponse(BaseModel):
    roleId: str
    roleTitle: str
    weeklyHours: float
    totalEstimatedHours: float
    totalWeeks: int
    preservedCompletedCount: int
    milestones: list[RoadmapMilestone]
    disclaimer: str
    datasetVersion: str
    modelVersion: str
    scoringVersion: str
