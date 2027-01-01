import { z } from "zod";

// Add Stripe and ImgBB keys here when those features are built.
const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  // Browsers send the address without a trailing slash, so drop it to match exactly.
  CLIENT_URL: z
    .url({ protocol: /^https?$/, error: "must be a full address, such as http://localhost:3000" })
    .default("http://localhost:3000")
    .transform((url) => new URL(url).origin),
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
