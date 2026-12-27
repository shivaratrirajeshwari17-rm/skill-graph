import mongoose, { Schema, type InferSchemaType } from "mongoose";

const evidenceItemSchema = new Schema(
  {
    kind: {
      type: String,
      enum: [
        "self_declared",
        "resume_skills_or_cert",
        "resume_experience_or_project",
        "completed_platform_project",
      ],
      required: true,
    },
    factor: { type: Number, required: true, min: 0, max: 1 },
    section: { type: String, default: null },
    snippet: { type: String, default: null, maxlength: 300 },
    resumeId: { type: Schema.Types.ObjectId, ref: "Resume", default: null },
    projectId: { type: String, default: null },
    repositoryUrl: { type: String, default: null },
  },
  { _id: false },
);

const userSkillSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    skillId: { type: String, required: true, trim: true },
    level: { type: Number, required: true, min: 0, max: 4, default: 1 },
    provisional: { type: Boolean, default: true, required: true },
    source: {
      type: String,
      enum: ["manual", "explicit", "suggested", "inferred"],
      required: true,
      default: "manual",
    },
    evidence: { type: [evidenceItemSchema], default: [] },
    confirmed: { type: Boolean, default: true, required: true },
  },
  { timestamps: true, collection: "userSkills" },
);

userSkillSchema.index({ userId: 1, skillId: 1 }, { unique: true });

export type UserSkillDoc = InferSchemaType<typeof userSkillSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const UserSkillModel = mongoose.model("UserSkill", userSkillSchema);
