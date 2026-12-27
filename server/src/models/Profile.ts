import mongoose, { Schema, type InferSchemaType } from "mongoose";

const educationItemSchema = new Schema(
  {
    degree: { type: String, required: true, trim: true, maxlength: 120 },
    field: { type: String, required: true, trim: true, maxlength: 120 },
    institution: { type: String, trim: true, maxlength: 160, default: "" },
    year: { type: Number, min: 1950, max: 2100 },
  },
  { _id: false },
);

const experienceItemSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    domain: { type: String, trim: true, maxlength: 120, default: "" },
    summary: { type: String, trim: true, maxlength: 1000, default: "" },
    months: { type: Number, min: 0, max: 600, default: 0 },
  },
  { _id: false },
);

const preferencesSchema = new Schema(
  {
    cost: {
      type: String,
      enum: ["any", "free", "paid"],
      default: "free",
    },
    formats: {
      type: [String],
      default: ["documentation", "guide", "interactive", "course", "book"],
    },
  },
  { _id: false },
);

const profileSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    education: { type: [educationItemSchema], default: [] },
    experience: { type: [experienceItemSchema], default: [] },
    interests: { type: [String], default: [] },
    weeklyHours: { type: Number, min: 1, max: 80, default: 8 },
    targetRoleId: { type: String, default: null },
    preferences: { type: preferencesSchema, default: () => ({}) },
  },
  { timestamps: true, collection: "profiles" },
);

export type ProfileDoc = InferSchemaType<typeof profileSchema> & {
  _id: mongoose.Types.ObjectId;
};
export const ProfileModel = mongoose.model("Profile", profileSchema);
