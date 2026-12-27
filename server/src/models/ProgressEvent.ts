import mongoose, { Schema, type InferSchemaType } from "mongoose";

const progressEventSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: {
      type: String,
      enum: [
        "skill_added",
        "skill_level_updated",
        "skill_deleted",
        "resume_confirmed",
        "analysis_created",
        "roadmap_created",
        "roadmap_item_updated",
        "project_repo_attached",
      ],
      required: true,
    },
    skillId: { type: String, default: null },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "progressEvents" },
);

progressEventSchema.index({ userId: 1, createdAt: -1 });

export type ProgressEventDoc = InferSchemaType<typeof progressEventSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const ProgressEventModel = mongoose.model("ProgressEvent", progressEventSchema);
