import express from "express";
import cors from "cors";
import { createCorsOptions } from "./config/cors";
import { requireGatewayAuth } from "./middleware/gatewayAuth.middleware";
import { securityHeaders } from "./middleware/securityHeaders.middleware";
import { requestErrorHandler } from "./middleware/requestError.middleware";
import healthRoutes from "./routes/health.routes";
import authRoutes from "./routes/auth.routes";
import companyRoutes from "./routes/company.routes";
import applicationRoutes from "./routes/application.routes";
import noteRoutes from "./routes/note.routes";
import interviewRoutes from "./routes/interview.routes";
import { getApiHealth } from "./controllers/health.controller";

export function createApp() {
    const app = express();

    app.disable("x-powered-by");
    app.use(securityHeaders);
    app.use(cors(createCorsOptions()));
    app.use(express.json({ limit: "64kb" }));

    // Public health check (database-independent) only.
    app.get(["/health", "/health/"], getApiHealth);

    // All application API routes (including DB health checks) require authenticated
    // gateway requests with a validated visitor identity. No trust-proxy setting is used.
    app.use(requireGatewayAuth);

    app.use("/", healthRoutes);
    app.use("/health", healthRoutes);

    app.use("/auth", authRoutes);
    app.use("/companies", companyRoutes);
    app.use("/applications", applicationRoutes);
    app.use("/", noteRoutes);
    app.use("/", interviewRoutes);

    app.use(requestErrorHandler);

    return app;
}
