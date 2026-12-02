// Configuração lida do arquivo .env (ou das variáveis de ambiente do sistema)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Leitor simples de .env (sem dependências): CHAVE=valor, ignora comentários
function carregarEnv(arquivo) {
  if (!fs.existsSync(arquivo)) return;
  for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || linha.trim().startsWith("#")) continue;
    let v = m[2];
    if (/^".*"$|^'.*'$/.test(v)) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
carregarEnv(path.join(RAIZ, ".env"));

const env = process.env;
export const config = {
  porta: Number(env.PORT || 3000),
  appUrl: (env.APP_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ""),
  databaseUrl: env.DATABASE_URL || "postgres://postgres:postgres@localhost:5432/isala",
  fuso: env.APP_TZ || "America/Sao_Paulo",
  smtp: {
    host: env.SMTP_HOST || "",
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER || "",
    pass: env.SMTP_PASS || "",
    from: env.SMTP_FROM || "iSala <nao-responda@ic.ufal.br>",
  },
  secretaria: {
    nome: env.SECRETARIA_NOME || "Secretaria Central",
    email: (env.SECRETARIA_EMAIL || "secretaria@ic.ufal.br").toLowerCase(),
    senha: env.SECRETARIA_SENHA || "",
  },
  pastaFrontend: path.resolve(RAIZ, env.FRONTEND_DIR || "../frontend"),
  pastaUploads: path.resolve(RAIZ, env.UPLOADS_DIR || "uploads"),
  pastaLogs: path.resolve(RAIZ, "logs"),
};

// Regras do documento de requisitos
export const REGRAS = {
  prazoFotoMin: 5, //            RF10: foto de abertura em até 5 min após a retirada
  intervaloLembreteMin: 5, //    RF10: lembrete a cada 5 min
  maxLembretes: 6, //            RF10: alerta à secretaria após 6 lembretes
  toleranciaHoras: 2, //         RF07: alerta se retirada/devolução não for registrada em até 2h
  validadeLinkHoras: 1, //       RF17: link de confirmação expira em 1h
  sessaoHoras: 24, //            RNF04: sessão expira em 24h
  mesesStrike: 6, //             RF12: strike expira em 6 meses corridos
  mesesRestricao: 6, //          RF12: 3 strikes ativos = restrição de 6 meses
  restricoesParaBan: 3, //       RF12: 3 restrições = banimento permanente
  mesesRetencaoFotos: 6, //      RNF06: fotos das salas mantidas por 6 meses após a devolução
  validadeQrMin: 10, //          validade do QR Code de transferência
  tamanhoMaxFotoMB: 10, //       RNF10
  abre: "07:00",
  fecha: "22:00",
};
