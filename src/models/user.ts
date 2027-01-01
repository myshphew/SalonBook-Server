import { model, Schema, type InferSchemaType, type Types } from "mongoose";

export const roles = ["customer", "admin"] as const;
export type Role = (typeof roles)[number];

// Better Auth creates and updates these records from the client project.
// The server reads them, and only ever changes isBlocked.
const schema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true },
    image: String,
    phone: String,
    role: { type: String, enum: roles, default: "customer" },
    isBlocked: { type: Boolean, default: false },
    createdAt: Date,
  },
  // Better Auth looks after its own indexes.
  { collection: "users", versionKey: false, autoIndex: false, autoCreate: false },
);

export type UserRecord = InferSchemaType<typeof schema> & { _id: Types.ObjectId };
export const User = model("User", schema);
