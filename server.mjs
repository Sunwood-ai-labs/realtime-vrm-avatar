import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createRealtimeForm,
  DEFAULT_REALTIME_MODEL,
  formatRealtimeApiError,
} from "./realtime-session.mjs";

const app = express();
const server = createServer(app);
const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const sessionAttempts = new Map();

function allowSession(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const record = sessionAttempts.get(ip);
  if (!record || now - record.since > windowMs) {
    sessionAttempts.set(ip, { since: now, count: 1 });
    return true;
  }
  record.count += 1;
  return record.count <= 20;
}

app.get("/api/health", (_request, response) => {
  response.json({
    ok: true,
    model: process.env.OPENAI_REALTIME_MODEL || DEFAULT_REALTIME_MODEL,
    keyConfigured: Boolean(process.env.OPENAI_API_KEY),
  });
});

app.post(
  "/api/realtime/session",
  express.text({ type: ["application/sdp", "text/plain"], limit: "128kb" }),
  async (request, response) => {
    if (!allowSession(request.ip || "unknown")) {
      response.status(429).json({ error: "接続回数が上限に達しました。しばらく待ってください。" });
      return;
    }
    if (!process.env.OPENAI_API_KEY) {
      response.status(503).json({
        error: "サーバーに OPENAI_API_KEY が設定されていません。",
      });
      return;
    }
    if (typeof request.body !== "string" || !request.body.startsWith("v=")) {
      response.status(400).json({ error: "有効な WebRTC SDP が必要です。" });
      return;
    }

    const model = process.env.OPENAI_REALTIME_MODEL || DEFAULT_REALTIME_MODEL;
    const form = createRealtimeForm(request.body, model);

    try {
      const upstream = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: form,
      });
      const body = await upstream.text();
      if (!upstream.ok) {
        const detail = formatRealtimeApiError(body);
        console.error(`Realtime session error (${upstream.status}): ${detail}`);
        response.status(upstream.status).json({ error: detail });
        return;
      }
      response
        .status(201)
        .type("application/sdp")
        .set("Cache-Control", "no-store")
        .send(body);
    } catch (error) {
      console.error("Realtime session network error:", error);
      response.status(502).json({
        error: "OpenAI Realtime API に到達できませんでした。",
      });
    }
  },
);

if (process.env.NODE_ENV === "production") {
  app.use(express.static(join(root, "dist")));
  app.get("/{*splat}", (_request, response) => {
    response.sendFile(join(root, "dist", "index.html"));
  });
} else {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

server.listen(port, () => {
  console.log(`RE:VOICE listening on http://localhost:${port}`);
});
