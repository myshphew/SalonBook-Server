// Gives an existing account the admin role: npm run make-admin -- someone@example.com
// This is the only way to create an admin. No page or API route can do it.
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import { User } from "../models/user.js";

const email = process.argv[2]?.trim().toLowerCase();

if (!email) {
  console.error("Add the email: npm run make-admin -- someone@example.com");
  process.exit(1);
}

try {
  await connectDatabase();
  const user = await User.findOneAndUpdate(
    { email, isBlocked: { $ne: true } },
    { role: "admin" },
    { returnDocument: "after" },
  );

  if (user) {
    console.log(`${user.email} is now an admin in the "${mongoose.connection.name}" database.`);
  } else {
    console.error(`No unblocked account uses ${email} in the "${mongoose.connection.name}" database.`);
    console.error("Sign up with that email first, then run this again.");
    process.exitCode = 1;
  }
} finally {
  await disconnectDatabase();
}
