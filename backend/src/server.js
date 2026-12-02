// Servidor do iSala: API em /api e o front-end (arquivos estáticos) no mesmo endereço
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { pool } from "./db.js";
import { Roteador, json } from "./http.js";
import { rotasAuth } from "./rotas/auth.js";
import { rotasEstado } from "./rotas/estado.js";
import { rotasSolicitacoes } from "./rotas/solicitacoes.js";
import { rotasGestao } from "./rotas/gestao.js";
import { verificarPrazosSeNecessario } from "./prazos.js";

const api = new Roteador();
rotasAuth(api);
rotasEstado(api);
rotasSolicitacoes(api);
rotasGestao(api);
api.get("/api/saude", async () => {
  await pool.query("SELECT 1");
  return { ok: true, hora: new Date().toISOString() };
});

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

function arquivoEstatico(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { erro: "Método não permitido." });
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const abs = path.resolve(config.pastaFrontend, "." + rel);
  if (!abs.startsWith(config.pastaFrontend + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Página não encontrada.");
  }
  res.writeHead(200, { "Content-Type": TIPOS[path.extname(abs)] || "application/octet-stream", "Cache-Control": "no-cache" });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(abs).pipe(res);
}

const servidor = http.createServer(async (req, res) => {
  // Cabeçalhos de segurança básicos
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) {
      if (!(await api.tratar(req, res, url))) json(res, 404, { erro: "Rota não encontrada." });
    } else arquivoEstatico(req, res, url);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) json(res, 500, { erro: "Erro interno no servidor." });
  }
});

export async function iniciar(porta = config.porta) {
  try {
    await pool.query("SELECT 1 FROM conta_usuario LIMIT 1");
  } catch (e) {
    console.error(`\n[iSala] Não foi possível usar o banco (${e.message}).\nConfira DATABASE_URL no arquivo .env e rode "npm run db:criar".\n`);
    process.exit(1);
  }
  await new Promise((ok) => servidor.listen(porta, ok));
  console.log(`[iSala] Servidor em ${config.appUrl} (porta ${porta})`);
  setInterval(() => verificarPrazosSeNecessario(true), 60000).unref();
  verificarPrazosSeNecessario(true);
  return servidor;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) iniciar();
