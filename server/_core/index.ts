import "dotenv/config";
import express from "express";
import helmet from "helmet";
import { createServer } from "http";
import net from "net";
import { WebSocketServer } from "ws";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { applyWSSHandler } from "@trpc/server/adapters/ws";
import { registerOAuthRoutes } from "../auth/oauth";
import { registerMediaRoutes } from "./mediaRoutes";
import { isAllowedOrigin } from "./origins";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { createWSContext } from "./wsContext";

const WS_MAX_CONNECTION_MS = 55 * 60 * 1000;
const WS_MAX_CONNECTIONS_PER_IP = 10;

function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.listen(port, () => {
      server.close(() => resolve(true));
    });
    server.on("error", () => resolve(false));
  });
}

async function findAvailablePort(startPort: number = 3000): Promise<number> {
  for (let port = startPort; port < startPort + 20; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found starting from ${startPort}`);
}

async function startServer() {
  const app = express();
  const server = createServer(app);

  app.set("trust proxy", 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

  // Locked-down CORS: credentials only for explicitly allowed origins.
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.header("Access-Control-Allow-Origin", origin);
      res.header("Vary", "Origin");
      res.header("Access-Control-Allow-Credentials", "true");
    }
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.header(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept, Authorization",
    );

    // Handle preflight requests
    if (req.method === "OPTIONS") {
      res.sendStatus(200);
      return;
    }
    next();
  });

  app.use(express.json({ limit: "16mb" }));
  app.use(express.urlencoded({ limit: "16mb", extended: true }));

  registerMediaRoutes(app);
  registerOAuthRoutes(app);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    }),
  );

  const preferredPort = parseInt(process.env.PORT || "3000");
  // Production binds exactly PORT (the orchestrator routes to it); only local
  // development falls back to a nearby free port.
  const port = process.env.NODE_ENV === "production" ? preferredPort : await findAvailablePort(preferredPort);

  if (port !== preferredPort) {
    console.log(`Port ${preferredPort} is busy, using port ${port} instead`);
  }

  const wss = new WebSocketServer({ server });
  const connectionsPerIp = new Map<string, number>();
  wss.on("connection", (socket, req) => {
    const ip = req.socket.remoteAddress ?? "unknown";
    const current = (connectionsPerIp.get(ip) ?? 0) + 1;
    connectionsPerIp.set(ip, current);
    if (current > WS_MAX_CONNECTIONS_PER_IP) {
      socket.close(4429, "Too many connections");
      return;
    }
    const release = () => {
      const left = (connectionsPerIp.get(ip) ?? 1) - 1;
      if (left <= 0) connectionsPerIp.delete(ip);
      else connectionsPerIp.set(ip, left);
    };
    socket.on("close", release);
    socket.on("error", release);
    const expiry = setTimeout(() => {
      try {
        socket.close(4401, "Reconnect to refresh the session");
      } catch {
        // Already gone.
      }
    }, WS_MAX_CONNECTION_MS);
    (expiry as unknown as { unref?: () => void }).unref?.();
    socket.on("close", () => clearTimeout(expiry));
  });
  applyWSSHandler({
    wss,
    router: appRouter,
    createContext: createWSContext,
    keepAlive: { enabled: true, pingMs: 30_000, pongWaitMs: 10_000 },
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`[api] server listening on port ${port}`);
  });
}

startServer().catch(console.error);
