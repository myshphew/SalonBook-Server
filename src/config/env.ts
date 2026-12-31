import { z } from "zod";

// Add Stripe and ImgBB keys here when those features are built.
const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_URL: z.url().default("http://localhost:3000"),
  MONGODB_URI: z
    .string({ error: "is missing" })
    .regex(/^mongodb(\+srv)?:\/\//, "must start with mongodb:// or mongodb+srv://"),
});

const result = schema.safeParse(process.env);

if (!result.success) {
  console.error("The server can't start. Check your .env file:");
  for (const issue of result.error.issues) {
    console.error(`  ${issue.path.join(".")} ${issue.message}`);
  }
  process.exit(1);
}

export const env = result.data;
