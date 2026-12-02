// Fotos (perfil e salas) e envio de e-mails
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config, REGRAS } from "./config.js";
import { falhar } from "./http.js";

// RNF10: apenas JPG/PNG, até 10 MB. A imagem chega como data URL (já comprimida no navegador).
export function salvarImagem(dataUrl, subpasta) {
  const m = /^data:image\/(jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) falhar(400, "Envie uma imagem JPG ou PNG.");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > REGRAS.tamanhoMaxFotoMB * 1024 * 1024) falhar(413, `A imagem deve ter no máximo ${REGRAS.tamanhoMaxFotoMB} MB.`);
  const jpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (!jpg && !png) falhar(400, "O arquivo enviado não é uma imagem JPG ou PNG válida.");
  const pasta = path.join(config.pastaUploads, subpasta);
  fs.mkdirSync(pasta, { recursive: true });
  const nome = `${crypto.randomUUID()}.${png ? "png" : "jpg"}`;
  fs.writeFileSync(path.join(pasta, nome), buf);
  return `${subpasta}/${nome}`;
}

export function apagarArquivo(rel) {
  if (!rel || rel === "expirada") return;
  try {
    fs.unlinkSync(path.join(config.pastaUploads, rel));
  } catch {}
}

export function enviarArquivo(res, rel) {
  const abs = path.resolve(config.pastaUploads, String(rel || ""));
  if (!rel || rel === "expirada" || !abs.startsWith(config.pastaUploads + path.sep) || !fs.existsSync(abs)) {
    res.writeHead(rel === "expirada" ? 410 : 404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end(rel === "expirada" ? "Foto removida após o prazo de retenção (6 meses)." : "Foto não encontrada.");
  }
  res.writeHead(200, {
    "Content-Type": abs.endsWith(".png") ? "image/png" : "image/jpeg",
    "Cache-Control": "private, max-age=86400",
    "X-Content-Type-Options": "nosniff",
  });
  fs.createReadStream(abs).pipe(res);
}

// E-mail: usa SMTP (nodemailer) se configurado; senão, mostra no terminal e grava em logs/emails.log
export const emailEmModoDev = () => !config.smtp.host;
let transporte = null;
export async function enviarEmail(para, assunto, texto) {
  if (emailEmModoDev()) {
    const msg = `\n===== E-MAIL (modo de desenvolvimento) =====\nPara: ${para}\nAssunto: ${assunto}\n\n${texto}\n============================================\n`;
    console.log(msg);
    fs.mkdirSync(config.pastaLogs, { recursive: true });
    fs.appendFileSync(path.join(config.pastaLogs, "emails.log"), `[${new Date().toISOString()}]${msg}`);
    return;
  }
  if (!transporte) {
    const nm = await import("nodemailer").catch(() => falhar(500, "Pacote nodemailer não instalado. Rode npm install."));
    transporte = (nm.default || nm).createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  }
  await transporte.sendMail({ from: config.smtp.from, to: para, subject: assunto, text: texto });
}
