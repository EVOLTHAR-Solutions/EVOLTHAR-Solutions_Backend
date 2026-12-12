import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import contactHandler from "../api/contact.js";
import healthHandler from "../api/health.js";

function loadEnvFile(path) {
  if (!existsSync(path)) return;

  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;

    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[match[1]] ??= value;
  }
}

loadEnvFile(".env");

const port = Number(process.env.PORT) || 3000;

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`).pathname;

  if (pathname === "/api/health") {
    healthHandler(req, res);
    return;
  }

  if (pathname !== "/api/contact") {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "Ruta no encontrada." }));
    return;
  }

  try {
    await contactHandler(req, res);
  } catch (error) {
    console.error("[dev] Error no controlado:", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: false, error: "Error interno." }));
    }
  }
});

server.listen(port, () => {
  console.log(`API local: http://localhost:${port}/api/contact`);
});
