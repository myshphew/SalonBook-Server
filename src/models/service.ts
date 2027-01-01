import { model, Schema, type InferSchemaType, type Types } from "mongoose";

export const categories = [
  "Haircut & Styling",
  "Hair Coloring",
  "Hair Treatment",
  "Facial & Skincare",
  "Makeup",
  "Manicure & Pedicure",
  "Spa & Massage",
] as const;
export type Category = (typeof categories)[number];

export const serviceStatuses = ["active", "inactive"] as const;

const schema = new Schema(
  {
    serviceName: { type: String, required: true },
    category: { type: String, enum: categories, required: true },
    description: { type: String, required: true },
    /** US dollars. */
    price: { type: Number, required: true, min: 0.5 },
    /** Minutes. */
    duration: { type: Number, required: true, min: 1 },
    image: { type: String, required: true },
    status: { type: String, enum: serviceStatuses, default: "active" },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

schema.index({ status: 1, category: 1 });
schema.index({ price: 1 });

export type ServiceRecord = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const Service = model("Service", schema, "services");
