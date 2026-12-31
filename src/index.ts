import { app } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { env } from "./config/env.js";

try {
  await connectDatabase();
  console.log("Connected to MongoDB");
} catch (error) {
  console.error("Couldn't connect to MongoDB. Check MONGODB_URI and your network access list.");
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

const server = app.listen(env.PORT, (error) => {
  if (error) {
    console.error(`Couldn't start on port ${env.PORT}: ${error.message}`);
    process.exit(1);
  }
  console.log(`SalonBook API running on http://localhost:${env.PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  });
}
