/* ==========================================================================
   iSala · núcleo do front-end
   - Dados: comunicação com a API do back-end (GET /api/estado e ações)
   - Regras de negócio compartilhadas (status das salas, conflitos, penalidades)
   - Autenticação (login, cadastro com confirmação de e-mail, recuperação de senha)
   - Telas do aluno: Início, Sala, Reserva antecipada e Empréstimo imediato
   Carregado primeiro. extras.js (secretaria e calendário) e sessao.js
   (sessão, fotos, transferência, conta e avisos) completam os objetos A e V.
   ========================================================================== */

const MIN = 6e4,
  H = 36e5,
  D = 864e5;

// Regras definidas no documento de requisitos
const PRAZO_FOTO = 5 * MIN; //            RF10: foto de abertura em até 5 min após a retirada
const INTERVALO_LEMBRETE = 5 * MIN; //    RF10: lembretes a cada 5 min
const MAX_LEMBRETES = 6; //               RF10: após 6 lembretes (30 min) a secretaria é alertada
const TOLERANCIA = 2 * H; //              RF07: alerta se retirada/devolução não for registrada em até 2h
const VALIDADE_LINK = 1 * H; //           RF17: link de confirmação expira em 1h
const MESES_STRIKE = 6; //                RF12: strike expira em 6 meses corridos
const MESES_RESTRICAO = 6; //             RF12: 3 strikes ativos = restrição de 6 meses
const RESTRICOES_PARA_BAN = 3; //         RF12: 3 restrições = banimento permanente
const ABRE = "07:00",
  FECHA = "22:00"; //                     horário de funcionamento do bloco

// Finalidade pública do uso (RF08). A justificativa detalhada é privada (RF11).
const CATEGORIAS = [
  "Aula / monitoria",
  "Estudo em grupo",
  "Reunião de projeto",
  "Apresentação / evento",
  "Gravação",
  "Outro",
];
const CURSOS = [
  "Ciência da Computação",
  "Engenharia de Computação",
  "Pós-graduação em Informática",
  "Outro",
];

// ---------------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------------

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, "0");
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dkey = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const today = () => dkey(Date.now());
const ts = (d, t) => new Date(d + "T" + t).getTime();
const hm = (t) => {
  const d = new Date(t);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
};
const mn = (t) => {
  const [h, m] = t.split(":");
  return +h * 60 + +m;
};
const fmt = (t) => (t ? new Date(t).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const fd = (t) => new Date(t).toLocaleDateString("pt-BR");
const fdk = (k) => k.split("-").reverse().slice(0, 2).join("/");
const addMeses = (t, n) => {
  const d = new Date(t);
  d.setMonth(d.getMonth() + n);
  return d.getTime();
};
const diasAte = (t) => Math.max(0, Math.ceil((t - Date.now()) / D));
const primeiro = (n) => String(n || "").trim().split(/\s+/)[0];
const iniciais = (n) =>
  String(n || "?")
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

// Ícones (SVG em linha, sem dependências)
const ICONES = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M16 7l3 3M14 9l2 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 9M22 21a7 7 0 0 0-4-6.3"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
  door: '<path d="M4 21h16M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><circle cx="14.5" cy="12" r="1"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  cam: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3.5"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 17h4v4h-4"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  swap: '<path d="M17 3l4 4-4 4M21 7H7M7 21l-4-4 4-4M3 17h14"/>',
  ret: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
};
const ic = (n, c = "") => `<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true">${ICONES[n] || ""}</svg>`;

// Componentes de interface pequenos
const badge = (t, c = "gray") => `<span class="badge b-${c}">${esc(t)}</span>`;
const nota = (t, c = "info", i = "info") => `<div class="note ${c}">${ic(i, "sm")}<div>${t}</div></div>`;
const vazio = (t, i = "inbox") => `<div class="card empty">${ic(i)}<div>${t}</div></div>`;
const lbl = (t) => `<span class="lbl">${esc(t)}</span>`;
const avatar = (u, px = 32, sq = false) =>
  u && u.photo
    ? `<img class="av${sq ? " sq" : ""}" src="${u.photo}" alt="" width="${px}" height="${px}" style="width:${px}px;height:${px}px">`
    : `<span class="av-i" style="width:${px}px;height:${px}px;font-size:${Math.round(px * 0.38)}px${sq ? ";border-radius:12px" : ""}" aria-hidden="true">${esc(iniciais(u && u.name))}</span>`;
const quem = (u, px = 26) => `<span class="who">${avatar(u, px)}<span class="trunc">${esc(u.name)}</span></span>`;
const opts = (lista, sel) =>
  lista.map((o) => (Array.isArray(o) ? o : [o, o])).map(([v, t]) => `<option value="${esc(v)}"${v === sel ? " selected" : ""}>${esc(t)}</option>`).join("");

function toast(msg, erro = false) {
  const box = $("#toast");
  if (!box) return;
  const el = document.createElement("div");
  el.className = "tst" + (erro ? " err" : "");
  el.innerHTML = ic(erro ? "alert" : "check", "sm") + `<span>${esc(msg)}</span>`;
  box.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
const err = (m) => {
  const e = (modal && document.querySelector(".modal #m")) || $("#m");
  if (e) e.textContent = m;
  else toast(m, true);
};

// ---------------------------------------------------------------------------
// Dados: comunicação com a API (back-end)
// ---------------------------------------------------------------------------

// Estado vindo do servidor (GET /api/estado), já filtrado pelo perfil de quem está logado
const vazio_ = () => ({ me: null, users: [], rooms: [], reqs: [], notes: [], alerts: [], log: [] });
let db = vazio_();

// Chamada à API. Erros viram exceções com a mensagem do servidor (RNF08).
async function api(metodo, url, corpo) {
  let r;
  try {
    r = await fetch(url, {
      method: metodo,
      credentials: "same-origin",
      headers: corpo ? { "Content-Type": "application/json" } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (e) {
    throw Object.assign(new Error("Sem conexão com o servidor. Verifique sua internet e tente novamente."), { codigo: "REDE" });
  }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(dados.erro || "Erro inesperado. Tente novamente."), { codigo: dados.codigo, status: r.status });
  return dados;
}

// Os ids chegam como números; no front eles são tratados como texto (vêm dos onclick)
const CAMPOS_ID = new Set(["id", "me", "owner", "user", "room", "by", "outBy", "retBy", "from", "to", "u", "req", "de"]);
function idsComoTexto(o) {
  if (Array.isArray(o)) return o.forEach(idsComoTexto);
  if (!o || typeof o !== "object") return;
  for (const k in o) {
    if (CAMPOS_ID.has(k) && typeof o[k] === "number") o[k] = String(o[k]);
    else if (o[k] && typeof o[k] === "object") idsComoTexto(o[k]);
  }
}

async function carregar() {
  try {
    const novo = await api("GET", "/api/estado");
    idsComoTexto(novo);
    db = novo;
  } catch (e) {
    if (e.status === 401) db = vazio_();
    else throw e;
  }
}

// Executa uma ação e trata os erros (mensagem no formulário/modal ou aviso flutuante)
async function executar(fn) {
  try {
    return await fn();
  } catch (e) {
    if (e.codigo === "SESSAO") {
      db = vazio_();
      modal = null;
      mode = "in";
      R();
      toast(e.message, true);
    } else err(e.message);
    return undefined;
  }
}
// Atualiza os dados e redesenha a tela depois de uma ação bem-sucedida
async function recarregar(msg) {
  await carregar();
  R();
  if (msg) toast(msg);
}

// Acesso rápido aos registros
const me = () => (db.me ? db.users.find((x) => x.id === db.me) || null : null);
const usr = (id) =>
  db.users.find((u) => u.id === String(id)) || { name: id === "sistema" ? "Sistema" : "(usuário removido)", email: "", strikes: [], restr: [] };
const room = (id) => db.rooms.find((r) => r.id === String(id)) || { code: "?", name: "sala removida", cap: 0 };
const salasAtivas = () => db.rooms.filter((r) => r.active !== false);
const alunos = () => db.users.filter((u) => u.role === "al");
const req = (id) => db.reqs.find((r) => r.id === String(id));
const codigo = (x) => `${x.type === "reserva" ? "RES" : "EMP"}-${String(x.n).padStart(4, "0")}`;
const tipoNome = (x) => (x.type === "reserva" ? "Reserva antecipada" : "Empréstimo imediato");
const periodo = (x) => `${fdk(x.date)} · ${x.start}–${x.end}`;

// Status de uma solicitação: rótulo e cor
const STATUS = {
  pendente: ["Pendente", "blue"],
  aprovada: ["Aprovada", "green"],
  recusada: ["Recusada", "red"],
  cancelada: ["Cancelada", "gray"],
  concluida: ["Concluída", "gray"],
  expirada: ["Expirada", "amber"],
};
const etapa = (x) => {
  if (x.status === "aprovada" && x.ret === "pendente") return ["Devolução pendente", "amber"];
  if (x.status === "aprovada" && x.out) return ["Em uso", "amber"];
  if (x.status === "aprovada") return ["Aguardando retirada", "green"];
  return STATUS[x.status] || [x.status, "gray"];
};
const stBadge = (x) => badge(...etapa(x));

// ---------------------------------------------------------------------------
// Penalidades (RF12)
// ---------------------------------------------------------------------------

const strikesAtivos = (u) => (u.strikes || []).filter((s) => !s.rm && s.exp > Date.now());
const restricaoAtiva = (u) => (u.restr || []).find((r) => !r.rm && r.exp > Date.now());
const banido = (u) => !!(u.ban && !u.ban.rm);
const situacao = (u) =>
  banido(u) ? ["Banido", "navy"] : restricaoAtiva(u) ? ["Restrito", "amber"] : strikesAtivos(u).length ? [`${strikesAtivos(u).length} strike(s)`, "red"] : ["Ativo", "green"];
// Mensagem de bloqueio para novas reservas/empréstimos (vazio = liberado)
const bloqueio = (u) => {
  if (banido(u)) return "Sua conta está banida permanentemente de reservas e empréstimos.";
  const r = restricaoAtiva(u);
  if (r) return `Sua conta está restrita até ${fd(r.exp)} (3 strikes ativos). Reservas e empréstimos estão bloqueados.`;
  return "";
};

// ---------------------------------------------------------------------------
// Ocupação das salas (RF08) e conflitos (RF15)
// ---------------------------------------------------------------------------

// Intervalo ocupado por uma solicitação (uma sessão atrasada ocupa a sala até agora)
const intervalo = (x) => {
  const a = ts(x.date, x.start);
  let b = ts(x.date, x.end);
  if (x.out && !x.retAt) b = Math.max(b, Date.now());
  return [a, b];
};
// Solicitações que ainda ocupam a agenda
const ocupa = (x) => x.status === "pendente" || (x.status === "aprovada" && !x.retAt);
function conflitos(rid, date, start, end, ignorar) {
  const a = ts(date, start),
    b = ts(date, end);
  return db.reqs.filter((x) => {
    if (x.room !== rid || x.id === ignorar || !ocupa(x)) return false;
    const [c, d] = intervalo(x);
    return a < d && b > c;
  });
}
const aprovadas = (l) => l.filter((x) => x.status === "aprovada");
const pendentes = (l) => l.filter((x) => x.status === "pendente");

// Chave fora da secretaria nesta sala
const usoAtual = (rid) => db.reqs.find((x) => x.room === rid && x.status === "aprovada" && x.out && !x.retAt);
// Pedido aprovado aguardando retirada que já está no horário
const reservaAgora = (rid) =>
  db.reqs.find((x) => {
    if (x.room !== rid || x.status !== "aprovada" || x.out) return false;
    const [a, b] = intervalo(x);
    return Date.now() >= a && Date.now() < b;
  });
// Próxima reserva aprovada de hoje que ainda não começou
const proximaHoje = (rid) =>
  db.reqs
    .filter((x) => x.room === rid && x.status === "aprovada" && !x.out && x.date === today() && ts(x.date, x.start) > Date.now())
    .sort((a, b) => (a.start < b.start ? -1 : 1))[0];

function statusSala(r) {
  const u = usoAtual(r.id);
  if (u)
    return u.type === "reserva"
      ? { k: "uso", t: "Reservada · em uso", c: "amber", dot: "amber", x: u }
      : { k: "uso", t: "Empréstimo ativo", c: "red", dot: "red", x: u };
  const a = reservaAgora(r.id);
  if (a) return { k: "res", t: "Aguardando retirada", c: "blue", dot: "blue", x: a };
  const p = proximaHoje(r.id);
  if (p) return { k: "livre-res", t: "Reservada · livre agora", c: "blue", dot: "blue", x: p };
  return { k: "livre", t: "Livre", c: "green", dot: "green" };
}

// Horário até o qual a sala pode ser emprestada agora (null = indisponível)
function livreAte(r) {
  const s = statusSala(r);
  if (s.k === "uso" || s.k === "res") return null;
  const prox = db.reqs
    .filter((x) => x.room === r.id && x.status === "aprovada" && !x.retAt && x.date === today() && ts(x.date, x.start) > Date.now())
    .map((x) => x.start)
    .sort()[0];
  return prox && prox < FECHA ? prox : FECHA;
}

// Linha de detalhe da sala, respeitando a privacidade da justificativa (RF11)
function linhaSala(r, s) {
  if (s.k === "uso") return `${esc(primeiro(usr(s.x.user).name))} · ${esc(s.x.cat || tipoNome(s.x))} · até ${s.x.end}`;
  if (s.k === "res") return `Reservada ${s.x.start}–${s.x.end} · ${esc(s.x.cat || "")}`;
  if (s.k === "livre-res") return `Livre até ${s.x.start} · reserva ${s.x.start}–${s.x.end}`;
  return `${r.cap} lugares${r.loc ? " · " + esc(r.loc) : ""}`;
}

// ---------------------------------------------------------------------------
// Estado da interface
// ---------------------------------------------------------------------------

let tab = "home",
  mode = "in", // tela de autenticação: in | up | conf | esq | esq2 | nova
  pendEmail = "", // e-mail em confirmação ou recuperação de senha
  linkDev = "", // link do e-mail devolvido pela API quando não há servidor SMTP (desenvolvimento)
  linkEnviadoEm = 0,
  tokenLink = "", // token do link aberto (redefinição de senha)
  erroLink = "", // mensagem quando o link do e-mail é inválido ou expirou
  modal = null, // { html, size }
  sel = null; // sala aberta no portal do aluno
// Rascunhos dos formulários do aluno (não se perdem ao trocar de aba)
let RS = { step: 1, room: "", date: "", start: "", end: "", cat: CATEGORIAS[0], why: "", done: null };
let EM = { room: "", end: "", cat: CATEGORIAS[0], why: "", done: null, from: null };
const regFoto = { url: null };

const abrir = (html, size = "") => {
  modal = { html, size };
  R();
};
const fechar = () => {
  if (typeof pararCamera === "function") pararCamera();
  modal = null;
  R();
};
// Estrutura padrão de modal
const M = (titulo, sub, corpo, rodape = "") =>
  `<div class="mh"><div class="grow"><h2 id="mt">${titulo}</h2>${sub ? `<div class="m">${sub}</div>` : ""}</div><button class="ib" onclick="fechar()" aria-label="Fechar">${ic("x")}</button></div><div class="mbd">${corpo}</div>${rodape ? `<div class="mf">${rodape}</div>` : ""}`;

// ---------------------------------------------------------------------------
// Ações gerais e autenticação
// ---------------------------------------------------------------------------

const A = {
  go(t) {
    tab = t;
    if (t === "res" && RS.done) RS = { ...RS, step: 1, done: null };
    if (t === "emp" && EM.done) EM = { ...EM, done: null };
    window.scrollTo(0, 0);
    R();
  },
  mode(m) {
    mode = m;
    R();
  },
  tema() {
    const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro";
    document.documentElement.dataset.tema = t;
    try {
      localStorage.setItem("isala-tema", t);
    } catch (e) {}
    R();
  },
  out() {
    executar(async () => {
      await api("POST", "/api/auth/logout");
      db = vazio_();
      mode = "in";
      modal = null;
      R();
    });
  },
  // Depois do login: carrega os dados e abre a tela inicial do perfil
  async entrar() {
    await carregar();
    const u = me();
    tab = u && u.role === "sec" ? "dash" : "home";
    RS = { step: 1, room: "", date: "", start: "", end: "", cat: CATEGORIAS[0], why: "", done: null };
    EM = { room: "", end: "", cat: CATEGORIAS[0], why: "", done: null, from: null };
    window.scrollTo(0, 0);
    R();
  },

  // RF02: acesso apenas com conta ativa e confirmada (validação final no servidor)
  login(e) {
    e.preventDefault();
    const f = new FormData(e.target),
      em = String(f.get("e")).trim().toLowerCase(),
      pw = String(f.get("p"));
    if (!/^[^\s@]+@ic\.ufal\.br$/.test(em)) return err("Use um e-mail institucional válido, com final @ic.ufal.br.");
    if (!pw) return err("Informe sua senha.");
    executar(async () => {
      try {
        await api("POST", "/api/auth/login", { email: em, senha: pw });
      } catch (x) {
        if (x.codigo !== "NAO_CONFIRMADO") throw x;
        pendEmail = em;
        linkDev = "";
        $("#m").innerHTML = `Confirme seu e-mail antes de entrar. <button type="button" class="link" onclick="A.reenviar(true)">Reenviar link de confirmação</button>`;
        return;
      }
      await A.entrar();
    });
  },

  // RF01: cadastro com e-mail @ic.ufal.br, matrícula e foto; confirmação por e-mail (duplo opt-in)
  reg(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)),
      em = f.e.trim().toLowerCase(),
      mat = f.m.trim();
    if (f.n.trim().split(/\s+/).length < 2) return err("Informe seu nome completo.");
    if (!/^[^\s@]+@ic\.ufal\.br$/.test(em)) return err("A criação de contas é exclusiva para e-mails com final @ic.ufal.br.");
    if (!/^[0-9]{6,12}$/.test(mat)) return err("A matrícula deve ter apenas números (6 a 12 dígitos).");
    if (!regFoto.url) return err("Escolha uma foto de perfil (JPG ou PNG).");
    if (f.p.length < 8) return err("A senha deve ter pelo menos 8 caracteres.");
    if (f.p !== f.p2) return err("A confirmação não confere com a senha.");
    if (!f.lgpd) return err("É preciso concordar com o aviso de privacidade.");
    const botao = e.target.querySelector("button.btn.lg");
    botao.classList.add("off");
    executar(async () => {
      const r = await api("POST", "/api/auth/cadastro", {
        nome: f.n, email: em, matricula: mat, curso: f.c, senha: f.p, foto: regFoto.url, lgpd: true,
      });
      regFoto.url = null;
      pendEmail = em;
      linkDev = r.linkDev || "";
      linkEnviadoEm = Date.now();
      mode = "conf";
      R();
    }).finally(() => botao.classList.remove("off"));
  },
  // Abre o link recebido por e-mail (no modo de desenvolvimento, o link vem na resposta da API)
  abrirLinkDev() {
    if (!linkDev) return;
    location.href = linkDev;
  },
  // RF17: link expira em 1h e pode ser reenviado
  reenviar(daTelaDeLogin) {
    executar(async () => {
      const r = await api("POST", "/api/auth/reenviar", { email: pendEmail });
      linkDev = r.linkDev || "";
      linkEnviadoEm = Date.now();
      if (daTelaDeLogin) mode = "conf";
      R();
      toast("Novo link enviado para " + pendEmail + ". Ele vale por 1 hora.");
    });
  },
  // RF16: recuperação de senha pelo e-mail institucional
  esqueci(e) {
    e.preventDefault();
    const em = String(new FormData(e.target).get("e")).trim().toLowerCase();
    if (!/^[^\s@]+@ic\.ufal\.br$/.test(em)) return err("Use um e-mail institucional válido, com final @ic.ufal.br.");
    executar(async () => {
      const r = await api("POST", "/api/auth/esqueci", { email: em });
      pendEmail = em;
      linkDev = r.linkDev || "";
      mode = "esq2";
      R();
    });
  },
  novaSenha(e) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (f.p.length < 8) return err("A senha deve ter pelo menos 8 caracteres.");
    if (f.p !== f.p2) return err("A confirmação não confere com a senha.");
    executar(async () => {
      const r = await api("POST", "/api/auth/redefinir", { token: tokenLink, senha: f.p });
      tokenLink = "";
      pendEmail = r.email;
      mode = "in";
      R();
      toast("Senha redefinida. Entre com a nova senha.");
    });
  },
  privacidade() {
    abrir(
      M(
        "Aviso de privacidade",
        "Lei Geral de Proteção de Dados (LGPD)",
        `<div class="col s">
<p>O iSala coleta apenas os dados necessários para controlar o uso das salas do IC: <b>nome, e-mail institucional, matrícula, curso e foto de perfil</b>.</p>
<p>Durante o uso, o sistema registra horários de solicitação, retirada e devolução da chave, transferências de posse e as <b>fotos panorâmicas</b> de abertura, transferência e fechamento da sala.</p>
<p>As fotos e as justificativas só podem ser vistas por quem as registrou e pela secretaria do bloco. Outros alunos veem apenas o status da sala e a finalidade geral do uso.</p>
<p>As fotos das salas são mantidas por <b>6 meses</b> após a devolução e depois apagadas. Os demais registros são mantidos enquanto a conta estiver ativa.</p>
<p>Você pode atualizar sua foto de perfil a qualquer momento na tela Conta.</p></div>`,
        `<button class="btn" onclick="fechar()">Entendi</button>`,
      ),
    );
  },

  // Navegação do aluno
  sala(id) {
    sel = id;
    calInit(id);
    tab = "sala";
    window.scrollTo(0, 0);
    R();
  },
  pick(id, t) {
    if (t === "res") RS = { ...RS, step: 1, room: id, done: null };
    else EM = { ...EM, room: "", from: id, done: null };
    calInit(id);
    tab = t;
    R();
  },
};

// Foto de perfil no cadastro (JPG/PNG, recortada e reduzida)
function fotoCadastro(input) {
  regFoto.url = null;
  const f = input.files[0];
  if (!f) return;
  const erro = validarImagem(f);
  if (erro) {
    input.value = "";
    return err(erro);
  }
  err("");
  reduzirImagem(f, 240, true, (url) => {
    regFoto.url = url;
    const p = $("#prev");
    if (p) p.innerHTML = `<img class="av" src="${url}" alt="Prévia da foto" style="width:56px;height:56px">`;
  });
}
// RNF10: apenas JPG/PNG, com limite de tamanho
function validarImagem(f) {
  if (!/^image\/(jpeg|png)$/.test(f.type)) return "Envie uma imagem JPG ou PNG.";
  if (f.size > 10 * 1024 * 1024) return "A imagem deve ter no máximo 10 MB.";
  return "";
}
// Compressão no envio: lado máximo em px; quadrado = recorte central (foto de perfil)
function reduzirImagem(origem, lado, quadrado, cb) {
  const desenhar = (url) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      if (quadrado) {
        const k = lado / Math.min(img.width, img.height);
        c.width = c.height = lado;
        c.getContext("2d").drawImage(img, (lado - img.width * k) / 2, (lado - img.height * k) / 2, img.width * k, img.height * k);
      } else {
        const k = Math.min(1, lado / Math.max(img.width, img.height));
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      }
      cb(c.toDataURL("image/jpeg", 0.72));
    };
    img.onerror = () => err("Não foi possível ler a imagem.");
    img.src = url;
  };
  if (typeof origem === "string") return desenhar(origem);
  const r = new FileReader();
  r.onload = () => desenhar(r.result);
  r.readAsDataURL(origem);
}
const soNumeros = (i) => (i.value = i.value.replace(/\D/g, ""));

// ---------------------------------------------------------------------------
// Telas de autenticação
// ---------------------------------------------------------------------------

const marca = (sub) =>
  `<div class="auth-top"><div class="pill"><span class="dot"></span>${lbl("Instituto de Computação · UFAL")}</div><div class="brand" style="justify-content:center"><img class="logo" src="img/logo.svg" alt=""><span class="brand-n">iSala</span></div>${sub ? `<p class="m" style="margin-top:8px">${sub}</p>` : ""}</div>`;
const temaBtn = () =>
  `<button class="ib" onclick="A.tema()" aria-label="Alternar tema claro/escuro" title="Alternar tema">${ic(document.documentElement.dataset.tema === "escuro" ? "sun" : "moon")}</button>`;
const passos = (n, total, nomes) =>
  `<div class="steps">${[...Array(total)]
    .map((_, i) => `<div class="st${i < n ? " on" : ""}">${i + 1 < n ? ic("check", "sm") : i + 1}</div>${i < total - 1 ? `<div class="ln${i + 1 < n ? " on" : ""}"></div>` : ""}`)
    .join("")}<span class="lbl" style="margin-left:6px">${nomes[n - 1]}</span></div>`;

function auth() {
  let corpo = "";
  if (mode === "in")
    corpo = `${marca("Reserva de salas e controle de chaves do IC")}
<form class="card" onsubmit="A.login(event)" novalidate>
  <h2 style="margin-bottom:14px">Entrar</h2>
  <div class="field"><label class="lbl" for="le">E-mail institucional</label><input id="le" name="e" type="email" placeholder="seu.nome@ic.ufal.br" autocomplete="username" required></div>
  <div class="field"><label class="lbl" for="lp">Senha</label><input id="lp" name="p" type="password" placeholder="••••••••" autocomplete="current-password" required></div>
  <div class="row" style="margin-top:8px"><span></span><button type="button" class="link" onclick="A.mode('esq')">Esqueci minha senha</button></div>
  <div class="err-msg" id="m" role="alert"></div>
  <button class="btn block lg" style="margin-top:12px">Entrar</button>
  <div class="or">ou</div>
  <button type="button" class="btn sec block" onclick="A.mode('up')">Criar conta institucional</button>
  <p class="m xs" style="text-align:center;margin-top:12px">Acesso exclusivo para contas confirmadas com e-mail @ic.ufal.br</p>
</form>
`;
  else if (mode === "up")
    corpo = `<button class="btn ghost sm" onclick="A.mode('in')" style="margin-bottom:12px">${ic("back", "sm")} Voltar</button>
${passos(1, 3, ["Dados", "E-mail enviado", "Conta confirmada"])}
<form class="card" onsubmit="A.reg(event)" novalidate>
  <h2>Criar conta</h2><p class="m" style="margin:4px 0 14px">Use seu e-mail institucional ativo do Instituto de Computação.</p>
  <div class="field"><label class="lbl" for="rn">Nome completo</label><input id="rn" name="n" autocomplete="name" required></div>
  <div class="field"><label class="lbl" for="re">E-mail institucional</label><input id="re" name="e" type="email" placeholder="seu.nome@ic.ufal.br" required></div>
  <div class="g2" style="margin-top:12px"><div class="field" style="margin:0"><label class="lbl" for="rm">Matrícula</label><input id="rm" name="m" inputmode="numeric" oninput="soNumeros(this)" placeholder="20240001" required></div>
  <div class="field" style="margin:0"><label class="lbl" for="rc">Curso</label><select id="rc" name="c">${opts(CURSOS)}</select></div></div>
  <div class="field"><label class="lbl" for="rf">Foto de perfil</label><div class="preview-av"><span id="prev">${avatar(null, 56)}</span><input id="rf" type="file" accept="image/jpeg,image/png" onchange="fotoCadastro(this)"></div><span class="hint">JPG ou PNG, até 10 MB. A imagem é recortada e comprimida.</span></div>
  <div class="field"><label class="lbl" for="rp">Senha</label><input id="rp" name="p" type="password" placeholder="Mínimo de 8 caracteres" autocomplete="new-password" required></div>
  <div class="field"><label class="lbl" for="rp2">Confirmar senha</label><input id="rp2" name="p2" type="password" autocomplete="new-password" required></div>
  <label class="check"><input type="checkbox" name="lgpd"><span>Li e concordo com o <button type="button" class="link" onclick="A.privacidade()">aviso de privacidade</button>.</span></label>
  <div class="err-msg" id="m" role="alert"></div>
  <button class="btn block lg" style="margin-top:14px">Criar conta e enviar confirmação</button>
</form>`;
  else if (mode === "conf")
    corpo = `${passos(2, 3, ["Dados", "E-mail enviado", "Conta confirmada"])}
<div class="card">
  <div class="big-ic b-blue">${ic("at")}</div>
  <h2>Confirme seu e-mail</h2>
  <p class="m" style="margin-top:4px">Enviamos um link de validação para:</p>
  <p class="b" style="margin-top:2px;word-break:break-all">${esc(pendEmail)}</p>
  <div class="note info mt">${ic("info", "sm")}<div>A conta só é liberada após a confirmação. ${linkEnviadoEm ? `O link vale até <b>${hm(linkEnviadoEm + VALIDADE_LINK)}</b> (1 hora).` : "O link vale por 1 hora."} Verifique também a caixa de spam.</div></div>
  <div class="row mt" style="justify-content:flex-start">${badge("Pendente", "blue")}<span class="s">Aguardando confirmação do e-mail</span></div>
  <div class="err-msg" id="m" role="alert"></div>
  ${linkDev ? `<button class="btn block lg mt" onclick="A.abrirLinkDev()">Abrir link de confirmação</button><p class="m xs mt2">Modo de desenvolvimento: sem servidor de e-mail configurado, o link também aparece no terminal do back-end.</p>` : ""}
  <button class="btn ${linkDev ? "ghost" : "sec"} block mt" onclick="A.reenviar()">Não recebeu? Reenviar e-mail</button>
</div>
<button class="btn ghost sm" style="margin-top:12px" onclick="A.mode('in')">${ic("back", "sm")} Ir para o login</button>`;
  else if (mode === "ok")
    corpo = `${passos(3, 3, ["Dados", "E-mail enviado", "Conta confirmada"])}
<div class="card">
  <div class="big-ic b-green">${ic("check")}</div>
  <h2>Conta confirmada</h2>
  <p class="m" style="margin-top:4px">Seu e-mail institucional foi validado. Agora você já pode entrar e reservar salas.</p>
  <div class="note ok mt">${ic("check", "sm")}<div><b>${esc(pendEmail)}</b> está ativo.</div></div>
  <button class="btn block lg mt" onclick="A.mode('in')">Ir para o login</button>
</div>`;
  else if (mode === "esq")
    corpo = `${marca()}
<form class="card" onsubmit="A.esqueci(event)" novalidate>
  <h2>Recuperar senha</h2><p class="m" style="margin:4px 0 14px">Informe o e-mail institucional cadastrado. Enviaremos um link para criar uma nova senha.</p>
  <div class="field"><label class="lbl" for="fe">E-mail institucional</label><input id="fe" name="e" type="email" placeholder="seu.nome@ic.ufal.br" value="${esc(pendEmail)}" required></div>
  <div class="err-msg" id="m" role="alert"></div>
  <button class="btn block lg" style="margin-top:14px">Enviar link</button>
  <button type="button" class="btn ghost block mt2" onclick="A.mode('in')">Voltar ao login</button>
</form>`;
  else if (mode === "esq2")
    corpo = `${marca()}
<div class="card">
  <div class="big-ic b-blue">${ic("mail")}</div>
  <h2>Verifique seu e-mail</h2>
  <p class="m" style="margin-top:4px">Se houver uma conta com <b>${esc(pendEmail)}</b>, enviamos um link para redefinir a senha. O link vale por 1 hora.</p>
  <div class="err-msg" id="m" role="alert"></div>
  ${linkDev ? `<button class="btn block lg mt" onclick="A.abrirLinkDev()">Abrir link de redefinição</button><p class="m xs mt2">Modo de desenvolvimento: o link também aparece no terminal do back-end.</p>` : ""}
  <button class="btn ghost block mt2" onclick="A.mode('in')">Voltar ao login</button>
</div>`;
  else if (mode === "link")
    corpo = `${marca()}
<div class="card">
  <div class="big-ic b-red">${ic("alert")}</div>
  <h2>Link inválido</h2>
  <p class="m" style="margin-top:4px">${esc(erroLink)}</p>
  <button class="btn block lg mt" onclick="A.mode('in')">Ir para o login</button>
  <button class="btn ghost block mt2" onclick="A.mode('esq')">Recuperar senha</button>
</div>`;
  else if (mode === "nova")
    corpo = `${marca()}
<form class="card" onsubmit="A.novaSenha(event)" novalidate>
  <h2>Nova senha</h2><p class="m" style="margin:4px 0 14px">Crie uma nova senha para acessar o iSala.</p>
  <div class="field"><label class="lbl" for="np">Nova senha</label><input id="np" name="p" type="password" placeholder="Mínimo de 8 caracteres" autocomplete="new-password" required></div>
  <div class="field"><label class="lbl" for="np2">Confirmar nova senha</label><input id="np2" name="p2" type="password" autocomplete="new-password" required></div>
  <div class="err-msg" id="m" role="alert"></div>
  <button class="btn block lg" style="margin-top:14px">Salvar nova senha</button>
</form>`;
  return `<div class="auth"><div class="auth-box"><div class="row" style="justify-content:flex-end;margin-bottom:6px">${temaBtn()}</div>${corpo}</div></div>`;
}

// ---------------------------------------------------------------------------
// Telas do aluno (mobile)
// ---------------------------------------------------------------------------

const V = {
  home(u) {
    const salas = salasAtivas(),
      st = salas.map(statusSala),
      ativa = typeof sessaoAtiva === "function" && sessaoAtiva(u),
      bl = bloqueio(u),
      h = new Date().getHours();
    return `
<div class="hello"><p class="m">${h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"},</p><h2>${esc(primeiro(u.name))}</h2></div>
${bl ? `<div class="note err mb">${ic("lock", "sm")}<div>${bl}</div></div>` : ""}
${ativa ? `<button class="banner key" onclick="A.go('ses')">${ic("key", "lg")}<div class="grow"><b>Você está com a chave da ${esc(room(ativa.room).code)}</b><div class="xs" style="opacity:.7">Término previsto às ${ativa.end} · toque para ver a sessão</div></div>${ic("right")}</button>` : ""}
<div class="sum">
  <span class="b-green">${st.filter((s) => s.k === "livre" || s.k === "livre-res").length} livres agora</span>
  <span class="b-blue">${st.filter((s) => s.k === "res" || s.k === "livre-res").length} com reserva hoje</span>
  <span class="b-red">${st.filter((s) => s.k === "uso").length} em uso</span>
</div>
<div class="shortcuts">
  <button class="shortcut dark" onclick="A.go('res')">${ic("cal")}<b>Reserva antecipada</b>${lbl("agendar")}</button>
  <button class="shortcut" onclick="A.go('emp')">${ic("zap")}<b>Empréstimo imediato</b>${lbl("pegar agora")}</button>
</div>
<div class="sec-t"><h2 style="font-size:15px">Status das salas</h2>${lbl("hoje · " + hm(Date.now()))}</div>
${
  salas.length
    ? salas
        .map((r, i) => {
          const s = st[i];
          return `<button class="room" onclick="A.sala('${r.id}')"><span class="dot d-${s.dot}"></span><div class="grow"><div class="row start nw" style="gap:8px"><span class="code">${esc(r.code)}</span><span class="m trunc">${esc(r.name)}</span></div><div class="xs m trunc" style="margin-top:2px">${linhaSala(r, s)}</div></div>${badge(s.t, s.c)}</button>`;
        })
        .join("")
    : vazio("Nenhuma sala cadastrada ainda. A secretaria precisa cadastrá-las.", "door")
}`;
  },

  // Sala selecionada: calendário semanal e atalhos (RF08)
  sala() {
    const r = db.rooms.find((x) => x.id === sel);
    if (!r) return V.home(me());
    const s = statusSala(r);
    return `
<div class="card">
  <div class="row top"><div><span class="lbl">${esc(r.code)}</span><h2 style="margin-top:2px">${esc(r.name)}</h2><p class="m">${r.cap} lugares${r.loc ? " · " + esc(r.loc) : ""}</p></div>${badge(s.t, s.c)}</div>
  ${s.x ? `<p class="s mt">${linhaSala(r, s)}</p>` : ""}
</div>
<div class="sec-t"><h2 style="font-size:15px">Agenda da semana</h2></div>
<div id="cal">${calHTML()}</div>
<div class="col mt">
  <button class="btn block lg" onclick="A.pick('${r.id}','res')">${ic("cal", "sm")} Solicitar reserva antecipada</button>
  <button class="btn sec block lg" onclick="A.pick('${r.id}','emp')">${ic("zap", "sm")} Solicitar empréstimo imediato</button>
</div>`;
  },

  // RF04: reserva antecipada em duas etapas, com verificação de conflito (RF15)
  res(u) {
    const salas = salasAtivas();
    if (!salas.length) return vazio("Nenhuma sala cadastrada ainda.", "door");
    const bl = bloqueio(u);
    if (bl) return `<div class="note err">${ic("lock", "sm")}<div>${bl}</div></div>`;
    if (RS.done) {
      const x = req(RS.done);
      return `<div class="card" style="text-align:center;padding:28px 18px">
  <div class="big-ic b-green" style="margin:0 auto 12px">${ic("check")}</div>
  <h2>Solicitação enviada!</h2><p class="m" style="margin:4px 0 12px">Aguardando análise da secretaria. Você será avisado no sistema.</p>
  ${badge("Pendente", "blue")}
  <div class="card flat mt" style="text-align:left">${lbl(codigo(x))}<p class="b mt2">${esc(room(x.room).code)} · ${periodo(x)}</p><p class="m">${esc(x.cat)}</p></div>
  <div class="note info mt" style="text-align:left">${ic("info", "sm")}<div>Após a aprovação, retire a chave na secretaria. Se a retirada ou a devolução não for registrada em até 2h após o horário combinado, a secretaria é alertada.</div></div>
  <button class="btn block lg mt" onclick="A.go('home')">Voltar ao início</button>
  <button class="btn ghost block mt2" onclick="A.rsNova()">Fazer outra reserva</button>
</div>`;
    }
    if (!RS.room || !salas.some((r) => r.id === RS.room)) RS.room = salas[0].id;
    if (CAL.rid !== RS.room) calInit(RS.room, RS.date);
    if (RS.step === 2)
      return `${passos(2, 2, ["Data, horário e sala", "Finalidade e justificativa"])}
<div class="card flat">${lbl("Resumo")}<p class="b mt2">${esc(room(RS.room).code)} · ${esc(room(RS.room).name)}</p><p class="s">${fdk(RS.date)}/${RS.date.slice(0, 4)} · ${RS.start}–${RS.end}</p></div>
<form class="card mt" onsubmit="A.rsEnviar(event)" novalidate>
  <div class="field"><label class="lbl" for="rcat">Finalidade</label><select id="rcat" name="cat" onchange="RS.cat=this.value">${opts(CATEGORIAS, RS.cat)}</select><span class="hint">Aparece no status da sala para todos os usuários.</span></div>
  <div class="field"><label class="lbl" for="rwhy">Justificativa</label><textarea id="rwhy" name="why" rows="4" maxlength="255" placeholder="Descreva brevemente o motivo do uso" oninput="RS.why=this.value">${esc(RS.why)}</textarea><span class="hint">${ic("lock", "sm")} Visível apenas para você e para a secretaria.</span></div>
  <div class="err-msg" id="m" role="alert"></div>
  <button class="btn block lg" style="margin-top:14px">${ic("send", "sm")} Enviar solicitação</button>
  <button type="button" class="btn ghost block mt2" onclick="A.rsVoltar()">Voltar</button>
</form>`;
    return `${passos(1, 2, ["Data, horário e sala", "Finalidade e justificativa"])}
<div class="card">
  <div class="field"><label class="lbl" for="rsr">Sala</label><select id="rsr" name="room" onchange="A.rsCampo(this)">${opts(salas.map((r) => [r.id, `${r.code} · ${r.name} (${r.cap} lugares)`]), RS.room)}</select></div>
  <div class="field"><label class="lbl" for="rsd">Data</label><input id="rsd" type="date" name="date" min="${today()}" value="${RS.date}" onchange="A.rsCampo(this)"></div>
  <div class="g2" style="margin-top:12px">
    <div class="field" style="margin:0"><label class="lbl" for="rss">Início</label><input id="rss" type="time" name="start" min="${ABRE}" max="${FECHA}" step="900" value="${RS.start}" onchange="A.rsCampo(this)"></div>
    <div class="field" style="margin:0"><label class="lbl" for="rse">Fim</label><input id="rse" type="time" name="end" min="${ABRE}" max="${FECHA}" step="900" value="${RS.end}" onchange="A.rsCampo(this)"></div>
  </div>
  <div id="rs-info" class="mt">${rsInfo().html}</div>
  <button id="rs-go" class="btn block lg mt${rsInfo().ok ? "" : " off"}" onclick="A.rsAvancar()">Continuar</button>
</div>
<div class="sec-t"><h2 style="font-size:15px">Agenda da sala</h2><span class="m xs">Toque em um dia para escolher a data</span></div>
<div id="cal">${calHTML()}</div>`;
  },

  // RF05: empréstimo imediato apenas de salas livres
  emp(u) {
    const salas = salasAtivas();
    if (!salas.length) return vazio("Nenhuma sala cadastrada ainda.", "door");
    const bl = bloqueio(u);
    if (bl) return `<div class="note err">${ic("lock", "sm")}<div>${bl}</div></div>`;
    if (EM.done) {
      const x = req(EM.done);
      return `<div class="card" style="text-align:center;padding:28px 18px">
  <div class="big-ic b-green" style="margin:0 auto 12px">${ic("check")}</div>
  <h2>Solicitação enviada!</h2><p class="m" style="margin:4px 0 12px">Aguardando confirmação da secretaria.</p>${badge("Pendente", "blue")}
  <div class="card flat mt" style="text-align:left">${lbl(codigo(x))}<p class="b mt2">${esc(room(x.room).code)} · hoje até ${x.end}</p><p class="m">${esc(x.cat)}</p></div>
  <button class="btn block lg mt" onclick="A.go('home')">Voltar ao início</button>
</div>`;
    }
    const aberto = typeof bloqueioEmprestimo === "function" ? bloqueioEmprestimo(u) : "";
    if (aberto) return `<div class="note warn">${ic("info", "sm")}<div>${aberto}</div></div><button class="btn sec block mt" onclick="A.go('ses')">Ver minha sessão</button>`;
    const livres = salas.map((r) => ({ r, ate: livreAte(r) })).filter((o) => o.ate && mn(o.ate) - mn(hm(Date.now())) >= 30);
    const de = EM.from && salas.find((r) => r.id === EM.from);
    if (de && livres.some((o) => o.r.id === de.id) && !EM.room) EM.room = de.id;
    if (!livres.some((o) => o.r.id === EM.room)) EM.room = "";
    const bloqueada = de && !livres.some((o) => o.r.id === de.id);
    if (!EM.end) {
      // sugestão: daqui a ~1h30, arredondado para a meia hora seguinte
      const t = Date.now() + 90 * MIN,
        m = Math.ceil(mn(hm(t)) / 30) * 30;
      EM.end = dkey(t) !== today() || m > mn(FECHA) ? FECHA : pad(Math.floor(m / 60)) + ":" + pad(m % 60);
    }
    return `
${bloqueada ? `<div class="note err mb">${ic("lock", "sm")}<div><b>Sala ${esc(de.code)} indisponível para empréstimo agora</b><br>Status atual: ${esc(statusSala(de).t)}. Escolha uma das salas livres abaixo ou faça uma reserva antecipada.</div></div>` : ""}
${de && !bloqueada ? `<div class="note info mb">${ic("pin", "sm")}<div>Sala <b>${esc(de.code)}</b> pré-selecionada a partir da agenda.</div></div>` : ""}
<h2 style="font-size:15px">Salas disponíveis agora</h2><p class="m xs" style="margin-bottom:10px">Toque para selecionar</p>
${
  livres.length
    ? livres
        .map(
          ({ r, ate }) =>
            `<button class="sel-room${EM.room === r.id ? " on" : ""}" onclick="A.emSala('${r.id}')"><div><b class="mono">${esc(r.code)}</b> <span class="m s">${esc(r.name)}</span><div class="m xs">${r.cap} lugares · livre até ${ate}</div></div>${EM.room === r.id ? `<span style="color:var(--p)">${ic("check")}</span>` : badge("Livre", "green")}</button>`,
        )
        .join("")
    : vazio("Nenhuma sala disponível no momento. Tente mais tarde ou faça uma reserva antecipada.", "lock")
}
${
  livres.length
    ? `<form class="card mt" onsubmit="A.emEnviar(event)" novalidate>
  <div class="field"><label class="lbl" for="emf">Devolução prevista (hoje)</label><input id="emf" type="time" name="end" min="${hm(Date.now())}" max="${FECHA}" step="900" value="${EM.end}" onchange="EM.end=this.value"><span class="hint">Horário combinado para devolver a chave na secretaria.</span></div>
  <div class="field"><label class="lbl" for="emc">Finalidade</label><select id="emc" onchange="EM.cat=this.value;R()">${opts(CATEGORIAS, EM.cat)}</select></div>
  ${EM.cat === "Outro" ? `<div class="field"><label class="lbl" for="emw">Justificativa</label><textarea id="emw" rows="3" maxlength="255" placeholder="Por que você precisa da sala agora?" oninput="EM.why=this.value">${esc(EM.why)}</textarea><span class="hint">${ic("lock", "sm")} Visível apenas para você e para a secretaria.</span></div>` : ""}
  <div class="err-msg" id="m" role="alert"></div>
  <button class="btn block lg${EM.room ? "" : " off"}" style="margin-top:14px">${EM.room ? `Solicitar empréstimo · ${esc(room(EM.room).code)}` : "Selecione uma sala"}</button>
</form>`
    : ""
}`;
  },
};

// Validação ao vivo da reserva antecipada
function rsInfo() {
  const { room: r, date: d, start: s, end: e } = RS;
  if (!d || !s || !e) return { ok: false, html: `<div class="note gray">${ic("info", "sm")}<div>Escolha data, início e fim para verificar a disponibilidade.</div></div>` };
  if (e <= s) return { ok: false, html: nota("O horário final deve ser depois do inicial.", "err", "alert") };
  if (s < ABRE || e > FECHA) return { ok: false, html: nota(`O bloco funciona das ${ABRE} às ${FECHA}.`, "err", "alert") };
  if (ts(d, s) < Date.now()) return { ok: false, html: nota("Escolha um horário futuro.", "err", "alert") };
  const c = conflitos(r, d, s, e),
    ap = aprovadas(c),
    pe = pendentes(c).filter((x) => x.owner !== db.me),
    meu = c.find((x) => x.owner === db.me);
  if (ap.length)
    return { ok: false, html: nota(`<b>Horário indisponível.</b> A sala ${esc(room(r).code)} já tem ${ap.map((x) => (x.type === "reserva" ? "reserva" : "empréstimo") + " " + x.start + "–" + x.end).join(", ")}. Escolha outro horário ou sala.`, "err", "alert") };
  if (meu) return { ok: false, html: nota("Você já tem um pedido para esta sala nesse horário.", "err", "alert") };
  let h = nota(`Horário disponível. Retire a chave na secretaria a partir das <b>${s}</b> e devolva até <b>${e}</b>. Se a retirada ou a devolução não for registrada em até 2h após o horário combinado, a secretaria é alertada.`, "ok", "check");
  if (pe.length) h += nota(`Há ${pe.length} pedido(s) pendente(s) nesse horário. Você pode enviar, mas a secretaria só aprova um deles.`, "warn", "alert");
  return { ok: true, html: h };
}

Object.assign(A, {
  rsCampo(el) {
    RS[el.name] = el.value;
    if (el.name === "room" || el.name === "date") {
      calInit(RS.room, RS.date || null);
      const c = $("#cal");
      if (c) c.innerHTML = calHTML();
    }
    const i = rsInfo();
    $("#rs-info").innerHTML = i.html;
    $("#rs-go").classList.toggle("off", !i.ok);
  },
  rsAvancar() {
    if (!rsInfo().ok) return;
    RS.step = 2;
    R();
  },
  rsVoltar() {
    RS.step = 1;
    R();
  },
  rsNova() {
    RS = { step: 1, room: RS.room, date: "", start: "", end: "", cat: CATEGORIAS[0], why: "", done: null };
    R();
  },
  rsEnviar(e) {
    e.preventDefault();
    const u = me();
    if (bloqueio(u)) return err(bloqueio(u));
    if (!rsInfo().ok) return err("O horário deixou de estar disponível. Volte e escolha outro.");
    if (RS.why.trim().length < 5) return err("Escreva uma justificativa (mínimo de 5 caracteres).");
    executar(async () => {
      const r = await api("POST", "/api/solicitacoes", {
        tipo: "reserva", sala: RS.room, data: RS.date, inicio: RS.start, fim: RS.end, finalidade: RS.cat, justificativa: RS.why.trim(),
      });
      await carregar();
      RS = { ...RS, done: String(r.id), why: "" };
      R();
    });
  },
  emSala(id) {
    EM.room = id;
    R();
  },
  emEnviar(e) {
    e.preventDefault();
    const u = me(),
      r = db.rooms.find((x) => x.id === EM.room);
    if (bloqueio(u)) return err(bloqueio(u));
    if (bloqueioEmprestimo(u)) return err(bloqueioEmprestimo(u));
    if (!r) return err("Selecione uma sala livre.");
    const ate = livreAte(r),
      agora = hm(Date.now());
    if (!ate) return err("Essa sala deixou de estar livre. Escolha outra.");
    if (!EM.end || mn(EM.end) - mn(agora) < 15) return err("A devolução prevista deve ser pelo menos 15 minutos depois de agora.");
    if (EM.end > ate) return err(`A sala ${r.code} tem reserva às ${ate}. Escolha uma devolução até ${ate}.`);
    const outro = EM.cat === "Outro";
    if (outro && EM.why.trim().length < 5) return err("Escreva uma justificativa (mínimo de 5 caracteres).");
    executar(async () => {
      const x = await api("POST", "/api/solicitacoes", { tipo: "emprestimo", sala: r.id, fim: EM.end, finalidade: EM.cat, justificativa: outro ? EM.why.trim() : "" });
      await carregar();
      EM = { room: "", end: "", cat: CATEGORIAS[0], why: "", done: String(x.id), from: null };
      R();
    });
  },
});

// ---------------------------------------------------------------------------
// Renderização
// ---------------------------------------------------------------------------

const TITULOS = { home: "iSala", sala: "Sala", res: "Reserva antecipada", emp: "Empréstimo imediato", ses: "Sessão", conta: "Minha conta", avisos: "Avisos" };

function shellAluno(u) {
  const naoLidas = tab === "avisos" ? 0 : (db.notes || []).filter((n) => n.u === u.id && !n.read).length,
    pend = typeof pendenciasSessao === "function" ? pendenciasSessao(u) : 0,
    voltar = tab === "sala" || tab === "avisos",
    T = [
      ["home", "Início", "home"],
      ["res", "Reservar", "cal"],
      ["emp", "Empréstimo", "zap"],
      ["ses", "Sessão", "key"],
      ["conta", "Conta", "user"],
    ];
  const titulo = tab === "sala" && sel ? `${esc(room(sel).code)} · ${esc(room(sel).name)}` : TITULOS[tab];
  return `<div class="phone">
<header class="ph-head">
  ${voltar ? `<button class="ib" onclick="A.go('home')" aria-label="Voltar">${ic("back")}</button>` : `<img class="logo sm" src="img/logo.svg" alt="iSala">`}
  <h1 class="trunc">${titulo}</h1>
  ${temaBtn()}
  <button class="ib" onclick="A.go('avisos')" aria-label="Avisos${naoLidas ? `: ${naoLidas} não lidos` : ""}">${ic("bell")}${naoLidas ? `<span class="cnt">${naoLidas}</span>` : ""}</button>
  <button class="ib" style="padding:0;overflow:hidden" onclick="A.go('conta')" aria-label="Minha conta">${avatar(u, 36)}</button>
</header>
<main class="ph-main">${V[tab](u)}</main>
<nav class="ph-nav" aria-label="Navegação principal">${T.map(
    ([k, l, i]) => `<button class="${tab === k || (k === "home" && tab === "sala") ? "on" : ""}" onclick="A.go('${k}')"${tab === k ? ' aria-current="page"' : ""}>${ic(i)}<span>${l}</span>${k === "ses" && pend ? `<span class="cnt">${pend}</span>` : ""}</button>`,
  ).join("")}</nav>
</div>`;
}

let R = function () {
  const u = me(),
    a = $("#app");
  if (!u) {
    a.innerHTML = auth();
  } else {
    const sec = u.role === "sec",
      abas = sec ? ["dash", "sol", "chv", "sal", "usr", "his", "ale", "log"] : ["home", "sala", "res", "emp", "ses", "conta", "avisos"];
    if (!abas.includes(tab)) tab = abas[0];
    a.innerHTML = sec ? shellSecretaria(u) : shellAluno(u);
  }
  a.insertAdjacentHTML(
    "beforeend",
    modal ? `<div class="ov" onclick="if(event.target===this)fechar()"><div class="modal ${modal.size}" role="dialog" aria-modal="true" aria-labelledby="mt">${modal.html}</div></div>` : "",
  );
  if (typeof depoisDeDesenhar === "function") depoisDeDesenhar();
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && modal) fechar();
});
