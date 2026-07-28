import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
    model: process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1-mini",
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

    const model =
      process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1-mini";
    const session = {
      type: "realtime",
      model,
      output_modalities: ["audio"],
      instructions:
        "あなたは目の前のユーザーと会話する親しみやすいVRMアバターです。原則として自然で簡潔な日本語で話してください。相手の言葉を遮らず、機械的な箇条書きは避け、会話らしく応答してください。",
      audio: {
        input: {
          noise_reduction: { type: "near_field" },
          transcription: {
            model: "gpt-4o-mini-transcribe",
            language: "ja",
          },
          turn_detection: {
            type: "semantic_vad",
            eagerness: "auto",
            create_response: true,
            interrupt_response: true,
          },
        },
        output: {
          voice: "marin",
        },
      },
    };

    const form = new FormData();
    form.set("sdp", request.body);
    form.set(
      "session",
      new Blob([JSON.stringify(session)], { type: "application/json" }),
    );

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
        let detail = "OpenAI Realtime API への接続に失敗しました。";
        try {
          const parsed = JSON.parse(body);
          detail = parsed.error?.message || detail;
        } catch {
          // Keep the safe generic error when the upstream body is not JSON.
        }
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
