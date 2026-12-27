import mongoose, { Schema, type InferSchemaType } from "mongoose";

const analysisSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    roleId: { type: String, required: true },
    roleTitle: { type: String, required: true },
    scores: {
      matchScore: { type: Number, required: true },
      evidenceScore: { type: Number, required: true },
      totalWeight: { type: Number, required: true },
      weightedCoverage: { type: Number, required: true },
      weightedEvidence: { type: Number, required: true },
    },
    band: { type: String, required: true },
    bandReason: { type: String, required: true },
    disclaimer: { type: String, required: true },
    items: { type: [Schema.Types.Mixed], default: [] },
    priorityOrder: { type: [String], default: [] },
    countsByClass: {
      strength: { type: Number, required: true, default: 0 },
      weak: { type: Number, required: true, default: 0 },
      missing: { type: Number, required: true, default: 0 },
    },
    coreProjectCount: { type: Number, required: true, default: 0 },
    inputsSnapshot: { type: Schema.Types.Mixed, required: true },
    datasetVersion: { type: String, required: true },
    modelVersion: { type: String, required: true },
    scoringVersion: { type: String, required: true },
  },
  { timestamps: true, collection: "analyses" },
);

analysisSchema.index({ userId: 1, roleId: 1, createdAt: -1 });

export type AnalysisDoc = InferSchemaType<typeof analysisSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const AnalysisModel = mongoose.model("Analysis", analysisSchema);
