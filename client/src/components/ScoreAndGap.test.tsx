import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EvidenceDrawer } from "./EvidenceDrawer";
import { GapTable } from "./GapTable";
import { ScoreCard } from "./ScoreCard";
import type { AnalysisRecord } from "../types/api";

const sampleAnalysis: AnalysisRecord = {
  _id: "a1",
  roleId: "backend-engineer",
  roleTitle: "Backend Engineer",
  scores: {
    matchScore: 66.67,
    evidenceScore: 0.633,
    totalWeight: 9,
    weightedCoverage: 6,
    weightedEvidence: 3.8,
  },
  band: "Approaching",
  bandReason: "Match score (66.67) is >= 65.",
  disclaimer: "This is the platform's estimate and not a hiring guarantee.",
  items: [
    {
      id: "docker",
      isGroup: false,
      label: "Docker",
      skillId: "docker",
      groupOptions: [],
      category: "devops-cloud",
      weight: 2,
      requiredLevel: 2,
      userLevel: 0,
      directCoverage: 0,
      transferCoverage: 0,
      coverage: 0,
      coverageSource: "none",
      transferFromSkillId: null,
      transferValue: null,
      displayLabel: "missing",
      evidenceFactor: 0,
      gapClass: "missing",
      dependentsCount: 0,
      priority: 2.0,
      rationale: "Container packaging",
    },
    {
      id: "mysql",
      isGroup: false,
      label: "MySQL",
      skillId: "mysql",
      groupOptions: [],
      category: "database",
      weight: 2,
      requiredLevel: 2,
      userLevel: 0,
      directCoverage: 0,
      transferCoverage: 0.45,
      coverage: 0.45,
      coverageSource: "transfer",
      transferFromSkillId: "postgresql",
      transferValue: 0.45,
      displayLabel: "related experience (PostgreSQL)",
      evidenceFactor: 0.36,
      gapClass: "weak",
      dependentsCount: 0,
      priority: 1.1,
      rationale: "Relational database",
    },
  ],
  priorityOrder: ["docker", "mysql"],
  countsByClass: { strength: 0, weak: 1, missing: 1 },
  coreProjectCount: 0,
  datasetVersion: "0.2.0",
  modelVersion: "spacy:en_core_web_sm+sbert:all-MiniLM-L6-v2",
  scoringVersion: "1.0.0",
  createdAt: "2026-12-27T12:00:00Z",
};

describe("Core Phase 7 components", () => {
  it("ScoreCard toggles 'How was this calculated?' breakdown and shows versions", async () => {
    const user = userEvent.setup();
    render(<ScoreCard analysis={sampleAnalysis} />);

    expect(screen.getByText("66.67")).toBeInTheDocument();
    expect(screen.getByText(/Band: Approaching/i)).toBeInTheDocument();
    expect(screen.getByText(/not a hiring guarantee/i)).toBeInTheDocument();
    expect(screen.queryByText(/dataset: 0.2.0/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /How was this calculated/i }));
    expect(screen.getByText(/dataset: 0.2.0/i)).toBeInTheDocument();
    expect(screen.getByText(/scoring: 1.0.0/i)).toBeInTheDocument();
    expect(screen.getByText(/3.8000 \/ 6.0000 = 0.633/i)).toBeInTheDocument();
  });

  it("GapTable displays transfer credit as 'Related experience' and supports filtering", async () => {
    const user = userEvent.setup();
    render(<GapTable items={sampleAnalysis.items} />);

    expect(screen.getByText("Related experience")).toBeInTheDocument();
    expect(screen.getByText(/related experience \(PostgreSQL\)/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "missing" }));
    expect(screen.getByText("Docker")).toBeInTheDocument();
    expect(screen.queryByText("MySQL")).not.toBeInTheDocument();
  });

  it("EvidenceDrawer shows snippet, rule, similarity, and closes on button click", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <EvidenceDrawer
        candidate={{
          skillId: "transformers-embeddings",
          name: "Transformers & Embeddings",
          type: "suggested",
          evidenceSnippet: "Built dense vector retrieval pipeline.",
          section: "projects",
          charStart: 10,
          charEnd: 48,
          detectionConfidence: 0.6,
          rule: "semantic_similarity",
          similarity: 0.6012,
          suggestedEvidenceFactor: 0.8,
          decision: "pending",
        }}
        onClose={onClose}
      />,
    );

    expect(screen.getByText(/Built dense vector retrieval pipeline/i)).toBeInTheDocument();
    expect(screen.getByText("0.6012")).toBeInTheDocument();
    expect(screen.getByText(/not proof of proficiency/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Close evidence drawer/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
