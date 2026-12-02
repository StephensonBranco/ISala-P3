// Roteador HTTP mínimo (sem framework): rotas com parâmetros, corpo JSON, cookies e erros
export class Erro extends Error {
  constructor(status, mensagem, codigo) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}
export const falhar = (status, msg, codigo) => {
  throw new Erro(status, msg, codigo);
};

const LIMITE_CORPO = 16 * 1024 * 1024; // fotos chegam em base64 (até 10 MB cada, RNF10)

async function lerCorpo(req) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return {};
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total > LIMITE_CORPO) falhar(413, "Envio muito grande. As fotos devem ter no máximo 10 MB.");
    partes.push(p);
  }
  if (!total) return {};
  if (!String(req.headers["content-type"] || "").includes("application/json")) falhar(415, "Envie os dados em JSON.");
  try {
    return JSON.parse(Buffer.concat(partes).toString("utf8"));
  } catch {
    falhar(400, "JSON inválido.");
  }
}

export function lerCookies(req) {
  const c = {};
  for (const p of String(req.headers.cookie || "").split(";")) {
    const i = p.indexOf("=");
    if (i > 0) c[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  }
  return c;
}

export function json(res, status, dados, extraHeaders = {}) {
  const corpo = JSON.stringify(dados);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders });
  res.end(corpo);
}

export class Roteador {
  constructor() {
    this.rotas = [];
  }
  adicionar(metodo, caminho, ...handlers) {
    const nomes = [];
    const re = new RegExp(
      "^" +
        caminho.replace(/:(\w+)/g, (_, n) => {
          nomes.push(n);
          return "([^/]+)";
        }) +
        "/?$",
    );
    this.rotas.push({ metodo, re, nomes, handlers });
  }
  get(c, ...h) { this.adicionar("GET", c, ...h); }
  post(c, ...h) { this.adicionar("POST", c, ...h); }
  put(c, ...h) { this.adicionar("PUT", c, ...h); }
  delete(c, ...h) { this.adicionar("DELETE", c, ...h); }

  // Devolve true se alguma rota tratou a requisição
  async tratar(req, res, url, antes = []) {
    const candidatas = this.rotas.filter((r) => r.re.test(url.pathname));
    if (!candidatas.length) return false;
    const rota = candidatas.find((r) => r.metodo === req.method);
    if (!rota) {
      json(res, 405, { erro: "Método não permitido." });
      return true;
    }
    const m = url.pathname.match(rota.re);
    const ctx = {
      req,
      res,
      url,
      query: Object.fromEntries(url.searchParams),
      params: Object.fromEntries(rota.nomes.map((n, i) => [n, decodeURIComponent(m[i + 1])])),
      cookies: lerCookies(req),
      headers: {},
      ip: req.socket.remoteAddress,
    };
    try {
      ctx.body = await lerCorpo(req);
      let resultado;
      for (const h of [...antes, ...rota.handlers]) {
        resultado = await h(ctx);
        if (res.headersSent) return true; // a rota já respondeu (ex.: envio de arquivo)
      }
      json(res, ctx.status || 200, resultado ?? { ok: true }, ctx.headers);
    } catch (e) {
      responderErro(res, e);
    }
    return true;
  }
}

export function responderErro(res, e) {
  if (res.headersSent) return res.end();
  if (e instanceof Erro) return json(res, e.status, { erro: e.message, codigo: e.codigo });
  // Erros de restrição do banco viram mensagens compreensíveis (RNF08)
  if (e.code === "23P01") return json(res, 409, { erro: "Conflito: já existe uma solicitação aprovada para essa sala nesse horário." });
  if (e.code === "23505") {
    const msgs = {
      uq_sessao_ativa_aluno: "O aluno já está com outra chave. Registre a devolução dela antes.",
      uq_chave_em_uso: "Essa chave já está com outra pessoa.",
      uq_entrega_ativa_reserva: "A chave desta solicitação já foi retirada.",
      uq_transf_pendente: "Já existe uma transferência pendente para esta chave.",
      uq_sala_codigo_ativa: "Já existe uma sala com esse código.",
      conta_usuario_email_key: "Já existe uma conta com esse e-mail.",
      estudante_numero_matricula_key: "Já existe uma conta com essa matrícula.",
    };
    return json(res, 409, { erro: msgs[e.constraint] || "Registro duplicado." });
  }
  if (e.code === "23514" || e.code === "22007" || e.code === "22008" || e.code === "22P02")
    return json(res, 400, { erro: "Dados inválidos. Verifique datas, horários e campos preenchidos." });
  console.error("[erro]", e);
  json(res, 500, { erro: "Erro interno no servidor. Tente novamente." });
}

// Validação de campos de texto
export function texto(v, nome, { min = 1, max = 255, obrigatorio = true } = {}) {
  const s = String(v ?? "").trim();
  if (!s && !obrigatorio) return null;
  if (s.length < min) falhar(400, min > 1 ? `${nome}: informe pelo menos ${min} caracteres.` : `${nome} é obrigatório(a).`);
  if (s.length > max) falhar(400, `${nome}: máximo de ${max} caracteres.`);
  return s;
}
export const inteiro = (v, nome) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) falhar(400, `${nome} inválido(a).`);
  return n;
};
