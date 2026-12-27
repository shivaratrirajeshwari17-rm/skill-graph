import mongoose, { Schema } from "mongoose";

const skillSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    aliases: { type: [String], default: [] },
    category: { type: String, required: true },
    description: { type: String, required: true },
    prerequisites: { type: [String], default: [] },
    implies: { type: [String], default: [] },
    related: {
      type: [{ skillId: String, transfer: Number, _id: false }],
      default: [],
    },
    ambiguous: { type: Boolean, default: false },
    datasetVersion: { type: String, required: true },
  },
  { timestamps: true, collection: "skills" },
);

const roleSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    interestTags: { type: [String], default: [] },
    skills: { type: [Schema.Types.Mixed], default: [] },
    anyOfGroups: { type: [Schema.Types.Mixed], default: [] },
    datasetVersion: { type: String, required: true },
  },
  { timestamps: true, collection: "roles" },
);

const resourceSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    provider: { type: String, required: true },
    url: { type: String, required: true },
    type: { type: String, required: true },
    skillIds: { type: [String], default: [] },
    fromLevel: { type: Number, required: true },
    toLevel: { type: Number, required: true },
    estimatedHours: { type: Number, required: true },
    cost: { type: String, enum: ["free", "paid"], required: true },
    lastVerified: { type: String, required: true },
    disabled: { type: Boolean, default: false },
    datasetVersion: { type: String, required: true },
  },
  { timestamps: true, collection: "resources" },
);

const projectSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    title: { type: String, required: true },
    brief: { type: String, required: true },
    skillsPracticed: { type: [Schema.Types.Mixed], default: [] },
    prerequisites: { type: [String], default: [] },
    estimatedHours: { type: Number, required: true },
    difficulty: { type: String, enum: ["beginner", "intermediate", "advanced"], required: true },
    deliverables: { type: [String], default: [] },
    acceptanceChecklist: { type: [String], default: [] },
    datasetVersion: { type: String, required: true },
  },
  { timestamps: true, collection: "projects" },
);

const feedbackSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    skillId: { type: String, required: true },
    type: { type: String, enum: ["explicit", "suggested", "inferred"], required: true },
    action: { type: String, enum: ["accepted", "rejected", "edited"], required: true },
    section: { type: String, default: null },
    rule: { type: String, default: null },
    // Intentionally omits raw resume evidence snippets so Admin never accesses resume content (ADR-003).
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "feedback" },
);

feedbackSchema.index({ createdAt: -1 });

export const SkillModel = mongoose.model("Skill", skillSchema);
export const RoleModel = mongoose.model("Role", roleSchema);
export const ResourceModel = mongoose.model("Resource", resourceSchema);
export const ProjectModel = mongoose.model("Project", projectSchema);
export const FeedbackModel = mongoose.model("Feedback", feedbackSchema);
