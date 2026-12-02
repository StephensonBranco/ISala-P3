// Senhas (scrypt com sal), sessões de 24h e controle de acesso por perfil
import crypto from "node:crypto";
import { promisify } from "node:util";
import { pool, linha } from "./db.js";
import { config, REGRAS } from "./config.js";
import { falhar } from "./http.js";

const scrypt = promisify(crypto.scrypt);
const N = 16384, r = 8, p = 1, TAM = 64;

// RNF04: senha guardada como hash seguro (scrypt, equivalente ao bcrypt/Argon2), nunca em texto puro
export async function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  const h = await scrypt(senha, sal, TAM, { N, r, p });
  return `scrypt$${N}$${r}$${p}$${sal.toString("base64")}$${h.toString("base64")}`;
}
export async function conferirSenha(senha, guardado) {
  const [alg, n, rr, pp, sal, h] = String(guardado).split("$");
  if (alg !== "scrypt") return false;
  const esperado = Buffer.from(h, "base64");
  const calc = await scrypt(senha, Buffer.from(sal, "base64"), esperado.length, { N: +n, r: +rr, p: +pp });
  return crypto.timingSafeEqual(calc, esperado);
}
export function validarSenha(s) {
  if (typeof s !== "string" || s.length < 8) falhar(400, "A senha deve ter pelo menos 8 caracteres.");
  if (s.length > 128) falhar(400, "A senha deve ter no máximo 128 caracteres.");
  return s;
}

export const sha256 = (t) => crypto.createHash("sha256").update(t).digest("hex");
export const tokenAleatorio = () => crypto.randomBytes(32).toString("base64url");

const COOKIE = "isala_sessao";
const seguro = config.appUrl.startsWith("https://");
const cookie = (valor, maxAge) =>
  `${COOKIE}=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${seguro ? "; Secure" : ""}`;

export async function abrirSessao(ctx, idUsuario) {
  const t = tokenAleatorio();
  await pool.query(
    `INSERT INTO sessao (hash_token, id_usuario, expira_em) VALUES ($1, $2, now() + make_interval(hours => $3))`,
    [sha256(t), idUsuario, REGRAS.sessaoHoras],
  );
  ctx.headers["Set-Cookie"] = cookie(t, REGRAS.sessaoHoras * 3600);
}
export async function fecharSessao(ctx) {
  const t = ctx.cookies[COOKIE];
  if (t) await pool.query("DELETE FROM sessao WHERE hash_token = $1", [sha256(t)]);
  ctx.headers["Set-Cookie"] = cookie("", 0);
}

// Usuário logado (ou null), com os ids de estudante/secretaria
export async function usuarioDaSessao(ctx) {
  const t = ctx.cookies[COOKIE];
  if (!t) return null;
  return (
    (await linha(
      pool,
      `SELECT u.id_usuario AS id, u.email, u.perfil, u.email_confirmado,
              e.id_estudante, s.id_secretaria, coalesce(e.nome_completo, s.nome_completo) AS nome
         FROM sessao x
         JOIN conta_usuario u ON u.id_usuario = x.id_usuario AND u.ativo
         LEFT JOIN estudante e ON e.id_usuario = u.id_usuario
         LEFT JOIN secretaria s ON s.id_usuario = u.id_usuario
        WHERE x.hash_token = $1 AND x.expira_em > now()`,
      [sha256(t)],
    )) || null
  );
}

// Filtros de acesso usados nas rotas
export async function logado(ctx) {
  ctx.u = await usuarioDaSessao(ctx);
  if (!ctx.u) falhar(401, "Sua sessão expirou. Entre novamente.", "SESSAO");
}
export async function aluno(ctx) {
  await logado(ctx);
  if (ctx.u.perfil !== "student") falhar(403, "Ação disponível apenas para alunos.");
}
export async function secretaria(ctx) {
  await logado(ctx);
  if (ctx.u.perfil !== "secretary") falhar(403, "Ação disponível apenas para a secretaria.");
}

// Limite simples de tentativas por IP (protege login e recuperação de senha)
const tentativas = new Map();
export function limitar(chave, max = 10, janelaMin = 10) {
  return (ctx) => {
    const k = chave + ":" + ctx.ip,
      agora = Date.now(),
      l = (tentativas.get(k) || []).filter((t) => agora - t < janelaMin * 60000);
    if (l.length >= max) falhar(429, `Muitas tentativas. Aguarde ${janelaMin} minutos e tente novamente.`);
    l.push(agora);
    tentativas.set(k, l);
  };
}
