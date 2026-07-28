import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const server = createServer(app);
const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);

app.get("/api/health", (_request, response) => {
  response.json({
    ok: true,
    model: process.env.OPENAI_REALTIME_MODEL || "gpt-realtime-2.1-mini",
    keyConfigured: Boolean(process.env.OPENAI_API_KEY),
  });
});

if (process.env.NODE_ENV === "production") {
  app.use(express.static(join(root, "dist")));
  app.get("*", (_request, response) => {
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
