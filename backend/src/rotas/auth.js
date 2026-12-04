// Autenticação e conta: cadastro (RF01), confirmação (RF17), login (RF02), senha (RF16), perfil (RF22)
import { pool, transacao, linha } from "../db.js";
import { config, REGRAS } from "../config.js";
import { falhar, texto } from "../http.js";
import { hashSenha, conferirSenha, validarSenha, abrirSessao, fecharSessao, logado, aluno, limitar, sha256, tokenAleatorio } from "../auth.js";
import { salvarImagem, apagarArquivo, enviarEmail, emailEmModoDev } from "../arquivos.js";

const EMAIL_IC = /^[^\s@]+@ic\.ufal\.br$/;
const CURSOS = ["Ciência da Computação", "Engenharia de Computação", "Pós-graduação em Informática", "Outro"];

// Cria um token de e-mail (o banco guarda só o hash) e envia o link
async function enviarLink(c, ctx, idUsuario, email, tipo) {
  const t = tokenAleatorio();
  await c.query(`UPDATE token_email SET usado_em = now() WHERE id_usuario = $1 AND tipo = $2 AND usado_em IS NULL`, [idUsuario, tipo]);
  await c.query(
    `INSERT INTO token_email (id_usuario, tipo, hash_token, expira_em) VALUES ($1, $2, $3, now() + make_interval(hours => $4))`,
    [idUsuario, tipo, sha256(t), REGRAS.validadeLinkHoras],
  );
  // Sem servidor de e-mail (testes), o link usa o endereço pelo qual a pessoa acessou o sistema
  // (ex.: o IP do computador no celular), pois "localhost" no celular aponta para o próprio celular.
  const host = ctx?.req?.headers?.host;
  const base = emailEmModoDev() && host ? `${ctx.req.headers["x-forwarded-proto"] === "https" ? "https" : "http"}://${host}` : config.appUrl;
  const link = `${base}/?${tipo === "confirmacao" ? "confirmar" : "redefinir"}=${t}`;
  const assunto = tipo === "confirmacao" ? "iSala · confirme seu e-mail institucional" : "iSala · redefinição de senha";
  const corpo =
    tipo === "confirmacao"
      ? `Olá!\n\nPara ativar sua conta no iSala, abra o link abaixo:\n${link}\n\nO link vale por 1 hora. Se você não criou esta conta, ignore este e-mail.`
      : `Olá!\n\nPara criar uma nova senha no iSala, abra o link abaixo:\n${link}\n\nO link vale por 1 hora. Se você não pediu a redefinição, ignore este e-mail.`;
  await enviarEmail(email, assunto, corpo);
  // Sem servidor de e-mail configurado, o link volta para a tela (apenas em desenvolvimento)
  return emailEmModoDev() ? link : undefined;
}

async function usarToken(c, token, tipo) {
  const t = await linha(c, `SELECT * FROM token_email WHERE hash_token = $1 AND tipo = $2 FOR UPDATE`, [sha256(String(token || "")), tipo]);
  if (!t || t.usado_em) falhar(400, "Link inválido ou já utilizado. Solicite um novo.", "LINK_INVALIDO");
  if (new Date(t.expira_em) < new Date()) falhar(400, "Este link expirou. Solicite um novo.", "LINK_EXPIRADO");
  await c.query(`UPDATE token_email SET usado_em = now() WHERE id_token = $1`, [t.id_token]);
  return t;
}

export function rotasAuth(r) {
  r.post("/api/auth/cadastro", limitar("cadastro", 10, 10), async (ctx) => {
    const b = ctx.body;
    const nome = texto(b.nome, "Nome completo", { max: 150 }).replace(/\s+/g, " ");
    if (nome.split(" ").length < 2) falhar(400, "Informe seu nome completo.");
    const email = String(b.email || "").trim().toLowerCase();
    if (!EMAIL_IC.test(email)) falhar(400, "A criação de contas é exclusiva para e-mails com final @ic.ufal.br.");
    const mat = String(b.matricula || "").trim();
    if (!/^[0-9]{6,12}$/.test(mat)) falhar(400, "A matrícula deve ter apenas números (6 a 12 dígitos).");
    const curso = CURSOS.includes(b.curso) ? b.curso : null;
    validarSenha(b.senha);
    if (b.lgpd !== true) falhar(400, "É preciso concordar com o aviso de privacidade.");
    if (!b.foto) falhar(400, "Escolha uma foto de perfil (JPG ou PNG).");
    const hash = await hashSenha(b.senha);
    const foto = salvarImagem(b.foto, "perfis");
    try {
      const linkDev = await transacao(async (c) => {
        const u = await linha(c, `INSERT INTO conta_usuario (email, hash_senha, perfil) VALUES ($1, $2, 'student') RETURNING id_usuario`, [email, hash]);
        await c.query(`INSERT INTO estudante (id_usuario, numero_matricula, nome_completo, curso, foto_perfil) VALUES ($1, $2, $3, $4, $5)`, [u.id_usuario, mat, nome, curso, foto]);
        return enviarLink(c, ctx, u.id_usuario, email, "confirmacao");
      });
      ctx.status = 201;
      return { ok: true, email, linkDev };
    } catch (e) {
      apagarArquivo(foto);
      throw e;
    }
  });

  r.post("/api/auth/confirmar", async (ctx) => {
    const email = await transacao(async (c) => {
      const t = await usarToken(c, ctx.body.token, "confirmacao");
      const u = await linha(c, `UPDATE conta_usuario SET email_confirmado = true WHERE id_usuario = $1 RETURNING email`, [t.id_usuario]);
      return u.email;
    });
    return { ok: true, email };
  });

  r.post("/api/auth/reenviar", limitar("reenviar", 5, 10), async (ctx) => {
    const email = String(ctx.body.email || "").trim().toLowerCase();
    const linkDev = await transacao(async (c) => {
      const u = await linha(c, `SELECT id_usuario, email_confirmado FROM conta_usuario WHERE email = $1`, [email]);
      if (!u || u.email_confirmado) return undefined; // resposta igual para não revelar contas
      return enviarLink(c, ctx, u.id_usuario, email, "confirmacao");
    });
    return { ok: true, linkDev };
  });

  r.post("/api/auth/login", limitar("login", 10, 5), async (ctx) => {
    const email = String(ctx.body.email || "").trim().toLowerCase();
    if (!EMAIL_IC.test(email)) falhar(400, "Use um e-mail institucional válido, com final @ic.ufal.br.");
    if (!ctx.body.senha) falhar(400, "Informe sua senha.");
    const u = await linha(pool, `SELECT id_usuario, hash_senha, ativo, email_confirmado, perfil FROM conta_usuario WHERE email = $1`, [email]);
    if (!u || !u.ativo || !(await conferirSenha(String(ctx.body.senha), u.hash_senha))) falhar(401, "E-mail ou senha incorretos.");
    if (!u.email_confirmado) falhar(403, "Confirme seu e-mail antes de entrar.", "NAO_CONFIRMADO");
    await abrirSessao(ctx, u.id_usuario);
    return { ok: true, perfil: u.perfil };
  });

  r.post("/api/auth/logout", async (ctx) => {
    await fecharSessao(ctx);
    return { ok: true };
  });

  r.post("/api/auth/esqueci", limitar("esqueci", 5, 10), async (ctx) => {
    const email = String(ctx.body.email || "").trim().toLowerCase();
    if (!EMAIL_IC.test(email)) falhar(400, "Use um e-mail institucional válido, com final @ic.ufal.br.");
    const linkDev = await transacao(async (c) => {
      const u = await linha(c, `SELECT id_usuario FROM conta_usuario WHERE email = $1 AND ativo`, [email]);
      return u ? enviarLink(c, ctx, u.id_usuario, email, "redefinicao") : undefined;
    });
    return { ok: true, linkDev }; // mesma resposta exista ou não a conta
  });

  r.post("/api/auth/redefinir", async (ctx) => {
    validarSenha(ctx.body.senha);
    const hash = await hashSenha(ctx.body.senha);
    const email = await transacao(async (c) => {
      const t = await usarToken(c, ctx.body.token, "redefinicao");
      // abrir o link também comprova o e-mail; todas as sessões antigas são encerradas
      const u = await linha(c, `UPDATE conta_usuario SET hash_senha = $2, email_confirmado = true WHERE id_usuario = $1 RETURNING email`, [t.id_usuario, hash]);
      await c.query(`DELETE FROM sessao WHERE id_usuario = $1`, [t.id_usuario]);
      return u.email;
    });
    return { ok: true, email };
  });

  r.get("/api/auth/eu", logado, (ctx) => ({ id: ctx.u.id, perfil: ctx.u.perfil, nome: ctx.u.nome, email: ctx.u.email }));

  r.post("/api/conta/senha", logado, async (ctx) => {
    const u = await linha(pool, `SELECT hash_senha FROM conta_usuario WHERE id_usuario = $1`, [ctx.u.id]);
    if (!(await conferirSenha(String(ctx.body.atual || ""), u.hash_senha))) falhar(400, "Senha atual incorreta.");
    validarSenha(ctx.body.nova);
    if (ctx.body.nova === ctx.body.atual) falhar(400, "A nova senha deve ser diferente da atual.");
    await pool.query(`UPDATE conta_usuario SET hash_senha = $2 WHERE id_usuario = $1`, [ctx.u.id, await hashSenha(ctx.body.nova)]);
    return { ok: true };
  });

  r.post("/api/conta/foto", aluno, async (ctx) => {
    const nova = salvarImagem(ctx.body.foto, "perfis");
    const antiga = await linha(pool, `SELECT foto_perfil FROM estudante WHERE id_estudante = $1`, [ctx.u.id_estudante]);
    await pool.query(`UPDATE estudante SET foto_perfil = $2 WHERE id_estudante = $1`, [ctx.u.id_estudante, nova]);
    apagarArquivo(antiga && antiga.foto_perfil);
    return { ok: true };
  });
}
