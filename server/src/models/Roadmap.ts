import mongoose, { Schema, type InferSchemaType } from "mongoose";

const roadmapSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    analysisId: { type: Schema.Types.ObjectId, ref: "Analysis", required: true },
    roleId: { type: String, required: true },
    weeklyHours: { type: Number, required: true, min: 1, max: 80 },
    milestones: { type: [Schema.Types.Mixed], default: [] },
    history: { type: [Schema.Types.Mixed], default: [] },
    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
      required: true,
    },
  },
  { timestamps: true, collection: "roadmaps" },
);

roadmapSchema.index({ userId: 1, status: 1 });

export type RoadmapDoc = InferSchemaType<typeof roadmapSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const RoadmapModel = mongoose.model("Roadmap", roadmapSchema);
