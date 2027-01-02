import dotenv from "dotenv";
import prisma from "./lib/prisma";
import { createApp } from "./app";

dotenv.config();

const app = createApp();

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT as number, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

// Close database connections gracefully when the server stops
async function shutdown() {
    console.log("Shutting down CareerTrack API...");

    server.close(async () => {
        await prisma.$disconnect();
        process.exit(0);
    });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
