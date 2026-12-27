import mongoose, { Schema, type InferSchemaType } from "mongoose";

const candidateSchema = new Schema(
  {
    skillId: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, enum: ["explicit", "suggested", "inferred"], required: true },
    evidenceSnippet: { type: String, required: true, maxlength: 300 },
    section: { type: String, required: true },
    charStart: { type: Number, required: true, min: 0 },
    charEnd: { type: Number, required: true, min: 0 },
    detectionConfidence: { type: Number, required: true, min: 0, max: 1 },
    rule: { type: String, required: true },
    similarity: { type: Number, default: null, min: 0, max: 1 },
    suggestedEvidenceFactor: { type: Number, required: true, min: 0, max: 1 },
    decision: {
      type: String,
      enum: ["pending", "accepted", "rejected"],
      default: "pending",
    },
  },
  { _id: false },
);

const resumeSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: {
      type: String,
      enum: ["parsed", "confirmed", "failed"],
      required: true,
    },
    pageCount: { type: Number, default: 0, min: 0 },
    layoutMode: { type: String, default: "single_column" },
    sectionsFound: { type: [String], default: [] },
    candidates: { type: [candidateSchema], default: [] },
    excludedNegatedOrAspirationalCount: { type: Number, default: 0, min: 0 },
    consentAcceptedAt: { type: Date, required: true },
    datasetVersion: { type: String, default: null },
    modelVersion: { type: String, default: null },
    error: { type: String, default: null },
  },
  { timestamps: true, collection: "resumes" },
);

resumeSchema.index({ userId: 1, createdAt: -1 });

export type ResumeDoc = InferSchemaType<typeof resumeSchema> & { _id: mongoose.Types.ObjectId };
export const ResumeModel = mongoose.model("Resume", resumeSchema);
