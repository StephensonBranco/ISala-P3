// Teste de ponta a ponta da API do iSala (Node 20+, sem dependências).
// ATENÇÃO: cria usuários, salas e solicitações. Use um banco de TESTE vazio:
//   1) npm run db:criar -- --zerar      (apaga tudo!)
//   2) npm start                        (em outro terminal)
//   3) npm test
// Variáveis opcionais: BASE (padrão http://localhost:3000) e TZ_TESTE (padrão America/Sao_Paulo).
// Como empréstimos precisam terminar até 22:00, rode antes das 21:00 no fuso do servidor.
const BASE = process.env.BASE || "http://localhost:3000";
const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAV0lEQVR4Xu3RAQkAIQAEQTXmxzGdseRTLMJMgjt2fvuMl62Xx/8cqClQU6CmQE2BmgI1BWoK1BSoKVBToKZATYGaAjUFagrUFKgpUFOgpkBNgZoCNQVqF0wYAgRVAcYbAAAAAElFTkSuQmCC";
let ok = 0;
const falhas = [];

class Cliente {
  constructor(nome) { this.nome = nome; this.cookie = ""; }
  async req(metodo, url, body) {
    const r = await fetch(BASE + url, { method: metodo, headers: { "Content-Type": "application/json", Cookie: this.cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) this.cookie = sc.split(";")[0];
    const tipo = r.headers.get("content-type") || "";
    const dados = tipo.includes("json") ? await r.json() : await r.arrayBuffer();
    return { status: r.status, dados };
  }
  post(u, b) { return this.req("POST", u, b || {}); }
  get(u) { return this.req("GET", u); }
  del(u, b) { return this.req("DELETE", u, b || {}); }
  put(u, b) { return this.req("PUT", u, b); }
  estado() { return this.get("/api/estado").then((r) => r.dados); }
}
function checar(cond, msg, extra) {
  if (cond) ok++;
  else { falhas.push(msg); console.log("FALHOU:", msg, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : ""); }
}
const esperado = (r, st, msg) => checar(r.status === st, `${msg} (esperado ${st}, veio ${r.status})`, r.dados);
const linkToken = (l) => new URL(l).searchParams.values().next().value;
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: process.env.TZ_TESTE || "America/Sao_Paulo" });
const amanha = () => new Date(Date.now() + 864e5).toLocaleDateString("sv-SE", { timeZone: process.env.TZ_TESTE || "America/Sao_Paulo" });
const horaDaqui = (min) => new Date(Date.now() + min * 6e4).toLocaleTimeString("pt-BR", { timeZone: process.env.TZ_TESTE || "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

async function cadastrar(nome, email, mat) {
  const c = new Cliente(nome);
  const r = await c.post("/api/auth/cadastro", { nome, email, matricula: mat, curso: "Ciência da Computação", senha: "senha1234", foto: IMG, lgpd: true });
  esperado(r, 201, `cadastro ${email}`);
  const r2 = await c.post("/api/auth/login", { email, senha: "senha1234" });
  esperado(r2, 403, "login antes de confirmar");
  checar(r2.dados.codigo === "NAO_CONFIRMADO", "código NAO_CONFIRMADO");
  const rr = await c.post("/api/auth/reenviar", { email });
  esperado(await c.post("/api/auth/confirmar", { token: linkToken(r.dados.linkDev) }), 400, "link antigo invalidado após reenvio");
  esperado(await c.post("/api/auth/confirmar", { token: linkToken(rr.dados.linkDev) }), 200, "confirmar e-mail");
  esperado(await c.post("/api/auth/login", { email, senha: "senha1234" }), 200, "login aluno");
  return c;
}

// --- validações de cadastro
const anon = new Cliente("anon");
esperado(await anon.post("/api/auth/cadastro", { nome: "Fulano Silva", email: "x@gmail.com", matricula: "123456", senha: "senha1234", foto: IMG, lgpd: true }), 400, "cadastro e-mail não IC");
esperado(await anon.post("/api/auth/cadastro", { nome: "Fulano Silva", email: "x@ic.ufal.br", matricula: "123456", senha: "senha1234", foto: "data:image/gif;base64,R0lGOD", lgpd: true }), 400, "cadastro foto GIF");
esperado(await anon.get("/api/estado"), 401, "estado sem login");

const sec = new Cliente("sec");
esperado(await sec.post("/api/auth/login", { email: "secretaria@ic.ufal.br", senha: "errada" }), 401, "login senha errada");
esperado(await sec.post("/api/auth/login", { email: "secretaria@ic.ufal.br", senha: "secretaria123" }), 200, "login secretaria");

const ana = await cadastrar("Ana Lima", "ana@ic.ufal.br", "20230018");
const bia = await cadastrar("Beatriz Costa", "bia@ic.ufal.br", "20230019");
const caio = await cadastrar("Caio Souza", "caio@ic.ufal.br", "20230020");
esperado(await anon.post("/api/auth/cadastro", { nome: "Outra Ana", email: "ana@ic.ufal.br", matricula: "999999", senha: "senha1234", foto: IMG, lgpd: true }), 409, "e-mail duplicado");

// --- salas
esperado(await ana.post("/api/salas", { codigo: "A-101", nome: "Lab", capacidade: 30 }), 403, "aluno não cria sala");
const s1 = (await sec.post("/api/salas", { codigo: "a-101", nome: "Laboratório de Informática", capacidade: 30, localizacao: "Bloco A" })).dados.id;
const s2 = (await sec.post("/api/salas", { codigo: "B-205", nome: "Sala de Reunião", capacidade: 12 })).dados.id;
esperado(await sec.post("/api/salas", { codigo: "A-101", nome: "x", capacidade: 3 }), 409, "código de sala duplicado");
esperado(await sec.put(`/api/salas/${s2}`, { codigo: "B-205", nome: "Sala de Reunião 2", capacidade: 14 }), 200, "editar sala");

// --- reserva antecipada e conflitos (RF04, RF15)
const r1 = await ana.post("/api/solicitacoes", { tipo: "reserva", sala: s1, data: amanha(), inicio: "14:00", fim: "16:00", finalidade: "Estudo em grupo", justificativa: "Estudo de Compiladores" });
esperado(r1, 201, "criar reserva");
const r2 = await bia.post("/api/solicitacoes", { tipo: "reserva", sala: s1, data: amanha(), inicio: "15:00", fim: "17:00", finalidade: "Outro", justificativa: "Reunião do grupo PET" });
esperado(r2, 201, "reserva pendente conflitante permitida");
esperado(await ana.post("/api/solicitacoes", { tipo: "reserva", sala: s1, data: amanha(), inicio: "15:00", fim: "15:30", justificativa: "repetida" }), 409, "aluno não repete pedido no mesmo horário");
esperado(await ana.post("/api/solicitacoes", { tipo: "reserva", sala: s1, data: amanha(), inicio: "06:00", fim: "07:30", justificativa: "cedo demais" }), 400, "fora do horário do bloco");
const ap = await sec.post(`/api/solicitacoes/${r1.dados.id}/aprovar`);
esperado(ap, 409, "aprovar com conflito pendente pede confirmação");
checar(ap.dados.codigo === "CONFIRMAR", "código CONFIRMAR");
esperado(await sec.post(`/api/solicitacoes/${r1.dados.id}/aprovar`, { forcar: true }), 200, "aprovar forçando");
esperado(await sec.post(`/api/solicitacoes/${r2.dados.id}/aprovar`, { forcar: true }), 409, "não aprova duas no mesmo horário (RF15)");
esperado(await sec.post(`/api/solicitacoes/${r2.dados.id}/recusar`, {}), 400, "recusa exige justificativa");
esperado(await sec.post(`/api/solicitacoes/${r2.dados.id}/recusar`, { justificativa: "Horário já reservado" }), 200, "recusar");
esperado(await bia.post("/api/solicitacoes", { tipo: "reserva", sala: s1, data: amanha(), inicio: "15:00", fim: "16:00", justificativa: "de novo" }), 409, "conflito com aprovada");

// privacidade (RF11): Bia vê a reserva da Ana sem justificativa
let eb = await bia.estado();
let xa = eb.reqs.find((x) => x.id === r1.dados.id);
checar(xa && xa.why === null && xa.cat === "Estudo em grupo", "justificativa oculta para outros alunos", xa);
checar(eb.notes.some((n) => /recusada/.test(n.t)), "Bia notificada da recusa");
// RF13: Ana cancela a reserva aprovada (antes da retirada)
esperado(await bia.post(`/api/solicitacoes/${r1.dados.id}/cancelar`), 403, "aluno não cancela pedido de outro");
esperado(await ana.post(`/api/solicitacoes/${r1.dados.id}/cancelar`), 200, "aluno cancela aprovada antes da retirada");
checar((await sec.estado()).alerts.some((a) => a.k === `${r1.dados.id}:canc`), "alerta de cancelamento");

// --- empréstimo imediato e sessão
const fimEmp = horaDaqui(30);
const e1 = await ana.post("/api/solicitacoes", { tipo: "emprestimo", sala: s2, fim: fimEmp, finalidade: "Reunião de projeto", justificativa: "Reunião rápida" });
esperado(e1, 201, "empréstimo imediato");
esperado(await ana.post("/api/solicitacoes", { tipo: "emprestimo", sala: s1, fim: fimEmp, justificativa: "segundo" }), 409, "um empréstimo por vez");
esperado(await sec.post(`/api/solicitacoes/${e1.dados.id}/aprovar`), 200, "aprovar empréstimo");
esperado(await bia.post("/api/solicitacoes", { tipo: "emprestimo", sala: s2, fim: fimEmp, justificativa: "quero também" }), 409, "sala emprestada não está livre");
esperado(await sec.post(`/api/solicitacoes/${e1.dados.id}/retirada`, { chave: "Chave B-205" }), 200, "registrar retirada");
esperado(await sec.post(`/api/solicitacoes/${e1.dados.id}/retirada`, { chave: "Chave B-205" }), 409, "retirada duplicada");
esperado(await ana.post(`/api/solicitacoes/${e1.dados.id}/transferencia`, { metodo: "qr", foto: IMG }), 409, "transferir sem foto de abertura");
esperado(await ana.post(`/api/solicitacoes/${e1.dados.id}/foto-abertura`, { foto: IMG }), 200, "foto de abertura");
esperado(await ana.post(`/api/solicitacoes/${e1.dados.id}/foto-abertura`, { foto: IMG }), 409, "foto de abertura duplicada");
let ea = await ana.estado();
let xe = ea.reqs.find((x) => x.id === e1.dados.id);
checar(xe.pO && xe.pO.img, "Ana vê a própria foto de abertura", xe.pO);
esperado(await ana.get(xe.pO.img), 200, "baixar foto própria");
esperado(await bia.get(xe.pO.img), 403, "outro aluno não baixa a foto (RF10)");
esperado(await sec.get(xe.pO.img), 200, "secretaria baixa a foto");

// --- transferência por e-mail (Ana -> Bia), recusa, depois QR (Ana -> Caio)
esperado(await ana.post(`/api/solicitacoes/${e1.dados.id}/transferencia`, { metodo: "email", email: "ana@ic.ufal.br", foto: IMG }), 400, "transferir para si mesmo");
esperado(await ana.post(`/api/solicitacoes/${e1.dados.id}/transferencia`, { metodo: "email", email: "bia@ic.ufal.br", foto: IMG }), 200, "convite por e-mail");
eb = await bia.estado();
xa = eb.reqs.find((x) => x.id === e1.dados.id);
checar(xa.tr && xa.tr.m === "email" && xa.tr.to === "bia@ic.ufal.br" && !xa.tr.ph, "Bia vê o convite sem a foto", xa.tr);
esperado(await caio.post(`/api/solicitacoes/${e1.dados.id}/transferencia/responder`, { aceitar: true }), 403, "convite não é do Caio");
esperado(await bia.post(`/api/solicitacoes/${e1.dados.id}/transferencia/responder`, { aceitar: false }), 200, "Bia recusa");
checar((await ana.estado()).notes.some((n) => /recusou a transferência/.test(n.t)), "Ana avisada da recusa");
const qr = await ana.post(`/api/solicitacoes/${e1.dados.id}/transferencia`, { metodo: "qr", foto: IMG });
esperado(qr, 200, "gerar QR");
const cod = qr.dados.codigo;
esperado(await caio.post("/api/transferencias/codigo", { codigo: "ERRADO" }), 404, "código inválido");
esperado(await caio.post("/api/transferencias/codigo", { codigo: cod.toLowerCase() }), 200, "código válido (sem diferenciar maiúsculas)");
esperado(await caio.post(`/api/solicitacoes/${e1.dados.id}/transferencia/responder`, { aceitar: true, codigo: cod }), 200, "Caio aceita pelo QR");
let ec = await caio.estado();
xe = ec.reqs.find((x) => x.id === e1.dados.id);
checar(xe.user === ec.me && xe.why === null && xe.pO === null, "Caio é o responsável e não vê justificativa nem foto de Ana", xe);
esperado(await ana.post(`/api/solicitacoes/${e1.dados.id}/devolver`, { foto: IMG }), 403, "Ana não devolve mais");

// --- devolução com recusa e confirmação
esperado(await caio.post(`/api/solicitacoes/${e1.dados.id}/devolver`, { foto: IMG }), 200, "Caio devolve com foto");
esperado(await sec.post(`/api/solicitacoes/${e1.dados.id}/devolucao/recusar`, { justificativa: "Foto escura" }), 200, "secretaria recusa devolução");
esperado(await sec.post(`/api/solicitacoes/${e1.dados.id}/devolucao/confirmar`), 409, "sem devolução pendente");
esperado(await caio.post(`/api/solicitacoes/${e1.dados.id}/devolver`, { foto: IMG }), 200, "Caio envia nova foto");
let es = await sec.estado();
xe = es.reqs.find((x) => x.id === e1.dados.id);
checar(xe.hist.length === 1 && xe.hist[0].ph && xe.pO && xe.pC && xe.ret === "pendente", "secretaria vê a cadeia de fotos completa", xe);
esperado(await sec.post(`/api/solicitacoes/${e1.dados.id}/devolucao/confirmar`), 200, "confirmar devolução");
es = await sec.estado();
xe = es.reqs.find((x) => x.id === e1.dados.id);
checar(xe.status === "concluida" && xe.retAt && xe.ret === "confirmada", "status concluída", xe);
checar(xe.log.length >= 8, "histórico de status completo", xe.log.length);

// --- transferência manual pela secretaria
const e2 = await bia.post("/api/solicitacoes", { tipo: "emprestimo", sala: s2, fim: horaDaqui(30), justificativa: "Estudo para prova" });
esperado(e2, 201, "novo empréstimo Bia");
await sec.post(`/api/solicitacoes/${e2.dados.id}/aprovar`);
await sec.post(`/api/solicitacoes/${e2.dados.id}/retirada`, { chave: "Chave B-205" });
const idAna = (await ana.estado()).me;
esperado(await sec.post(`/api/solicitacoes/${e2.dados.id}/transferencia-manual`, { para: idAna }), 400, "manual exige justificativa");
esperado(await sec.post(`/api/solicitacoes/${e2.dados.id}/transferencia-manual`, { para: idAna, justificativa: "Bia precisou sair" }), 200, "transferência manual");
ea = await ana.estado();
checar(ea.reqs.find((x) => x.id === e2.dados.id).user === idAna, "Ana responsável após transferência manual");

// --- penalidades (RF12)
const idCaio = ec.me;
for (let i = 1; i <= 3; i++) esperado(await sec.post(`/api/usuarios/${idCaio}/strikes`, { justificativa: `Ocorrência ${i}`, sala: s1 }), 200, `strike ${i}`);
ec = await caio.estado();
const uc = ec.users.find((u) => u.id === idCaio);
checar(uc.strikes.length === 3 && uc.restr.length === 1, "3 strikes geram restrição", uc);
esperado(await caio.post("/api/solicitacoes", { tipo: "reserva", sala: s1, data: amanha(), inicio: "09:00", fim: "10:00", justificativa: "bloqueado?" }), 403, "aluno restrito bloqueado");
esperado(await sec.post(`/api/usuarios/${idCaio}/restricao/encerrar`, { justificativa: "Revisão do caso" }), 200, "encerrar restrição");
esperado(await caio.post("/api/solicitacoes", { tipo: "reserva", sala: s1, data: amanha(), inicio: "09:00", fim: "10:00", justificativa: "liberado agora" }), 201, "aluno liberado após encerrar");
esperado(await sec.post(`/api/usuarios/${idCaio}/strikes/${uc.strikes[0].id}/remover`, { justificativa: "Aplicado por engano" }), 200, "remover strike");
esperado(await sec.post(`/api/usuarios/${idCaio}/banimento`, { justificativa: "Teste" }), 200, "banir");
esperado(await sec.post(`/api/usuarios/${idCaio}/strikes`, { justificativa: "x" }), 409, "sem strike em banido");
esperado(await sec.post(`/api/usuarios/${idCaio}/banimento/revogar`, { justificativa: "Teste" }), 200, "revogar banimento");
checar((await caio.estado()).notes.filter((n) => /strike|restri|banid|banimento/i.test(n.t)).length >= 5, "notificações de penalidades");

// --- prazos (RF07/RF10): simula retirada antiga sem foto e reserva vencida
const e3 = await caio.post("/api/solicitacoes", { tipo: "emprestimo", sala: s1, fim: horaDaqui(25), justificativa: "teste de prazos" });
esperado(e3, 201, "empréstimo para teste de prazos");
await sec.post(`/api/solicitacoes/${e3.dados.id}/aprovar`, { forcar: true });
await sec.post(`/api/solicitacoes/${e3.dados.id}/retirada`, { chave: "Chave A-101" });

// --- remoção de sala, alertas, log, senha, logout
esperado(await sec.del(`/api/salas/${s1}`, { justificativa: "Reforma" }), 409, "não remove sala com chave em uso");
const al = (await sec.estado()).alerts.find((a) => a.st === "pendente");
esperado(await sec.post(`/api/alertas/${al.id}/tratar`), 200, "tratar alerta");
esperado(await sec.post(`/api/alertas/${al.id}/tratar`), 404, "alerta já tratado");
checar((await sec.estado()).log.length >= 15, "log de ações registrado");
esperado(await ana.post("/api/conta/senha", { atual: "errada", nova: "novasenha1" }), 400, "senha atual errada");
esperado(await ana.post("/api/conta/senha", { atual: "senha1234", nova: "novasenha1" }), 200, "trocar senha");
esperado(await ana.post("/api/conta/foto", { foto: IMG }), 200, "trocar foto de perfil");
const fe = await anon.post("/api/auth/esqueci", { email: "bia@ic.ufal.br" });
esperado(await anon.post("/api/auth/redefinir", { token: linkToken(fe.dados.linkDev), senha: "123" }), 400, "senha curta na redefinição");
esperado(await anon.post("/api/auth/redefinir", { token: linkToken(fe.dados.linkDev), senha: "outrasenha1" }), 200, "redefinir senha");
esperado(await bia.get("/api/estado"), 401, "sessões antigas encerradas após redefinir");
esperado(await ana.post("/api/auth/logout"), 200, "logout");
esperado(await ana.get("/api/estado"), 401, "sem acesso após logout");

console.log(`\n${ok} verificações OK, ${falhas.length} falha(s).`);
process.exit(falhas.length ? 1 : 0);
