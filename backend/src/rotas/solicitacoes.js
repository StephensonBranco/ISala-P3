// Solicitações (RF04, RF05, RF13, RF15), chaves (RF07, RF19), fotos (RF10) e transferências (RF06, RF09)
import crypto from "node:crypto";
import { transacao, linha, linhas, SQL_TS } from "../db.js";
import { REGRAS, config } from "../config.js";
import { falhar, texto, inteiro } from "../http.js";
import { aluno, secretaria, logado } from "../auth.js";
import { salvarImagem } from "../arquivos.js";
import {
  reserva, codigo, nomeTipo, mudarStatus, historico, notificar, alertar, registrar,
  conflitos, bloqueio, entregaAtiva, sessaoDoAluno, fmtData, fmtHora,
} from "../regras.js";

const CATEGORIAS = ["Aula / monitoria", "Estudo em grupo", "Reunião de projeto", "Apresentação / evento", "Gravação", "Outro"];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const periodo = (r) => `${fmtData(r.inicio_em)} · ${fmtHora(r.inicio_em)}–${fmtHora(r.fim_em)}`;

// Quem pode receber uma chave por transferência
async function podeReceber(c, est, entrega) {
  if (entrega.id_estudante === est.id_estudante) return "Você já é o responsável por esta chave.";
  const b = await bloqueio(c, est.id_estudante);
  if (b) return b;
  if (await sessaoDoAluno(c, est.id_estudante)) return "Devolva a chave que está com você antes de receber outra.";
  return null;
}
const estudantePorUsuario = (c, idUsuario) =>
  linha(c, `SELECT e.*, u.email, u.email_confirmado FROM estudante e JOIN conta_usuario u USING (id_usuario) WHERE e.id_usuario = $1 AND u.ativo`, [idUsuario]);

// Código curto e legível para digitar quando a câmera não funciona
const codigoQr = () => Array.from(crypto.randomBytes(8), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");

export function rotasSolicitacoes(r) {
  // ------------------------------------------------------------------ criar
  r.post("/api/solicitacoes", aluno, async (ctx) => {
    const b = ctx.body,
      u = ctx.u;
    const tipo = b.tipo === "emprestimo" ? "imediata" : b.tipo === "reserva" ? "agendada" : falhar(400, "Tipo de solicitação inválido.");
    const idSala = inteiro(b.sala, "Sala");
    const finalidade = CATEGORIAS.includes(b.finalidade) ? b.finalidade : "Outro";
    // Empréstimo imediato só exige justificativa quando a finalidade é "Outro"
    const semJust = tipo === "imediata" && finalidade !== "Outro";
    const just = semJust ? String(b.justificativa ?? "").trim().slice(0, 255) : texto(b.justificativa, "Justificativa", { min: 5, max: 255 });
    if (!HORA.test(b.fim || "")) falhar(400, "Informe o horário final.");
    return transacao(async (c) => {
      await c.query(`SELECT 1 FROM estudante WHERE id_estudante = $1 FOR UPDATE`, [u.id_estudante]); // evita pedidos duplicados simultâneos
      const bl = await bloqueio(c, u.id_estudante);
      if (bl) falhar(403, bl);
      const sala = await linha(c, `SELECT * FROM sala WHERE id_sala = $1 AND ativa`, [idSala]);
      if (!sala) falhar(404, "Sala não encontrada.");
      let ini, fim;
      if (tipo === "agendada") {
        if (!DATA.test(b.data || "") || !HORA.test(b.inicio || "")) falhar(400, "Informe data e horário de início.");
        if (b.fim <= b.inicio) falhar(400, "O horário final deve ser depois do inicial.");
        if (b.inicio < REGRAS.abre || b.fim > REGRAS.fecha) falhar(400, `O bloco funciona das ${REGRAS.abre} às ${REGRAS.fecha}.`);
        ({ ini, fim } = await linha(c, `SELECT ${SQL_TS("$1", "$2")} AS ini, ${SQL_TS("$1", "$3")} AS fim`, [b.data, b.inicio, b.fim]));
        if (new Date(ini) <= new Date()) falhar(400, "Escolha um horário futuro.");
      } else {
        if (await sessaoDoAluno(c, u.id_estudante)) falhar(409, "Você já está com a chave de uma sala. Devolva-a antes de pedir um empréstimo imediato.");
        const aberto = await linha(
          c,
          `SELECT r.id_reserva, r.status FROM reserva r WHERE r.id_estudante = $1 AND r.tipo = 'imediata'
              AND (r.status = 'pending' OR (r.status = 'approved' AND NOT EXISTS (SELECT 1 FROM entrega_chave k WHERE k.id_reserva = r.id_reserva)))`,
          [u.id_estudante],
        );
        if (aberto) falhar(409, aberto.status === "pending" ? "Você já tem um empréstimo imediato aguardando aprovação." : "Você tem um empréstimo aprovado aguardando retirada.");
        // empréstimo imediato: começa agora e termina hoje, no horário informado
        ({ ini, fim } = await linha(c, `SELECT now() AS ini, ${SQL_TS(`(now() AT TIME ZONE '${config.fuso}')`, "$1")} AS fim`, [b.fim]));
        if (b.fim > REGRAS.fecha) falhar(400, `A devolução deve ser até ${REGRAS.fecha}.`);
        if (new Date(fim) - new Date(ini) < 15 * 60000) falhar(400, "A devolução prevista deve ser pelo menos 15 minutos depois de agora.");
      }
      const cf = await conflitos(c, idSala, ini, fim);
      if (cf.some((x) => x.status === "approved"))
        falhar(409, tipo === "imediata" ? "Essa sala não está livre até o horário escolhido. Escolha outra sala ou um horário de devolução mais cedo." : "Horário indisponível: a sala já tem uma solicitação aprovada nesse intervalo.");
      if (cf.some((x) => x.id_estudante === u.id_estudante)) falhar(409, "Você já tem um pedido para esta sala nesse horário.");
      const nova = await linha(
        c,
        `INSERT INTO reserva (id_estudante, id_sala, tipo, inicio_em, fim_em, finalidade, justificativa) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id_reserva`,
        [u.id_estudante, idSala, tipo, ini, fim, finalidade, just],
      );
      await historico(c, nova.id_reserva, u.id, "pending", null, "Solicitação criada");
      ctx.status = 201;
      return { ok: true, id: nova.id_reserva };
    });
  });

  // ------------------------------------------------------------------ avaliação (secretaria)
  r.post("/api/solicitacoes/:id/aprovar", secretaria, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      if (x.status !== "pending") falhar(409, "Esta solicitação não está mais pendente.");
      if (new Date(x.fim_em) < new Date()) falhar(409, "O horário desta solicitação já passou.");
      const cf = await conflitos(c, x.id_sala, x.inicio_em, x.fim_em, x.id_reserva);
      if (cf.some((o) => o.status === "approved")) falhar(409, "Conflito: já existe solicitação aprovada para essa sala e horário.");
      // RF15: avisa a secretaria antes de aprovar um pedido que disputa o horário com outros pendentes
      const avisos = [];
      const pend = cf.filter((o) => o.status === "pending");
      if (pend.length)
        avisos.push(`Este pedido conflita com ${pend.length} pedido(s) pendente(s): ${pend.map((o) => `${o.tipo === "agendada" ? "RES" : "EMP"}-${String(o.id_reserva).padStart(4, "0")} (${o.nome})`).join("; ")}. Depois desta aprovação, eles não poderão mais ser aprovados.`);
      const bl = await bloqueio(c, x.id_estudante);
      if (bl) avisos.push(`${x.nome_aluno} está bloqueado(a): ${bl}`);
      if (avisos.length && !ctx.body.forcar) falhar(409, avisos.join("\n"), "CONFIRMAR");
      await c.query(`UPDATE reserva SET avaliada_por = $2, avaliada_em = now() WHERE id_reserva = $1`, [x.id_reserva, ctx.u.id_secretaria]);
      await mudarStatus(c, x, "approved", ctx.u.id, "Aprovada");
      await notificar(c, x.id_usuario_aluno, `${nomeTipo(x)} ${codigo(x)} aprovada · sala ${x.codigo_sala}, ${periodo(x)}. Retire a chave na secretaria.`, "check");
      await registrar(c, ctx.u.id, "Aprovou solicitação", `${codigo(x)} · ${x.codigo_sala} · ${x.nome_aluno}`);
      return { ok: true };
    }),
  );

  r.post("/api/solicitacoes/:id/recusar", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Justificativa da recusa", { max: 255 });
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      if (x.status !== "pending") falhar(409, "Esta solicitação não está mais pendente.");
      await c.query(`UPDATE reserva SET avaliada_por = $2, avaliada_em = now(), observacao_secretaria = $3 WHERE id_reserva = $1`, [x.id_reserva, ctx.u.id_secretaria, just]);
      await mudarStatus(c, x, "denied", ctx.u.id, just);
      await notificar(c, x.id_usuario_aluno, `${nomeTipo(x)} ${codigo(x)} recusada · sala ${x.codigo_sala}. Motivo: ${just}`, "x");
      await registrar(c, ctx.u.id, "Recusou solicitação", `${codigo(x)} · ${x.nome_aluno} · motivo: ${just}`);
      return { ok: true };
    }),
  );

  // RF13 (aluno: pendente ou aprovada antes da retirada) e RF06 (secretaria: cancelar reserva aprovada)
  r.post("/api/solicitacoes/:id/cancelar", logado, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const retirada = await entregaAtiva(c, x.id_reserva);
      if (!(x.status === "pending" || (x.status === "approved" && !retirada))) falhar(409, "Esta solicitação não pode mais ser cancelada.");
      if (ctx.u.perfil === "student") {
        if (x.id_estudante !== ctx.u.id_estudante) falhar(403, "Você só pode cancelar as suas solicitações.");
        await mudarStatus(c, x, "cancelled", ctx.u.id, "Cancelada pelo aluno");
        await alertar(c, `${x.id_reserva}:canc`, "info", `Solicitação cancelada pelo aluno. A sala ${x.codigo_sala} foi liberada (${periodo(x)}).`, x.id_reserva);
      } else {
        const just = texto(ctx.body.justificativa, "Justificativa", { max: 255 });
        await c.query(`UPDATE reserva SET observacao_secretaria = $2 WHERE id_reserva = $1`, [x.id_reserva, just]);
        await mudarStatus(c, x, "cancelled", ctx.u.id, just);
        await notificar(c, x.id_usuario_aluno, `A secretaria cancelou ${codigo(x)} (sala ${x.codigo_sala}, ${periodo(x)}). Motivo: ${just}`, "x");
        await registrar(c, ctx.u.id, "Cancelou solicitação", `${codigo(x)} · ${x.nome_aluno} · ${just}`);
      }
      return { ok: true };
    }),
  );

  // ------------------------------------------------------------------ chaves
  // RF19: a secretaria registra a entrega da chave; o horário exato fica gravado (RF07)
  r.post("/api/solicitacoes/:id/retirada", secretaria, (ctx) =>
    transacao(async (c) => {
      const chave = texto(ctx.body.chave, "Identificação da chave", { max: 30 });
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      if (x.status !== "approved") falhar(409, "A solicitação precisa estar aprovada.");
      if (await entregaAtiva(c, x.id_reserva)) falhar(409, "A chave desta solicitação já foi retirada.");
      if (await sessaoDoAluno(c, x.id_estudante)) falhar(409, "O aluno já está com outra chave. Registre a devolução dela antes.");
      const ocupada = await linha(
        c,
        `SELECT 1 FROM entrega_chave k JOIN reserva r USING (id_reserva) WHERE r.id_sala = $1 AND k.status_devolucao <> 'devolucao_confirmada'`,
        [x.id_sala],
      );
      if (ocupada) falhar(409, "A chave desta sala ainda não foi devolvida por outro aluno.");
      await c.query(
        `INSERT INTO entrega_chave (id_reserva, id_estudante, entregue_por, numero_chave, retirada_em) VALUES ($1, $2, $3, $4, now())`,
        [x.id_reserva, x.id_estudante, ctx.u.id_secretaria, chave],
      );
      await historico(c, x.id_reserva, ctx.u.id, "approved", "approved", "Chave retirada");
      await notificar(c, x.id_usuario_aluno, `Chave da sala ${x.codigo_sala} entregue às ${fmtHora(new Date())}. Envie a foto panorâmica de abertura em até ${REGRAS.prazoFotoMin} minutos.`, "key");
      await registrar(c, ctx.u.id, "Registrou retirada de chave", `${codigo(x)} · ${x.codigo_sala} · ${x.nome_aluno}`);
      return { ok: true };
    }),
  );

  // RF10: foto de abertura (responsabilidade de quem retirou a chave)
  r.post("/api/solicitacoes/:id/foto-abertura", aluno, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const k = await entregaAtiva(c, x.id_reserva, true);
      if (!k || x.id_estudante !== ctx.u.id_estudante) falhar(403, "Apenas quem retirou a chave envia a foto de abertura.");
      if (await linha(c, `SELECT 1 FROM foto_sala WHERE id_reserva = $1 AND tipo = 'abertura' AND status <> 'recusada'`, [x.id_reserva]))
        falhar(409, "A foto de abertura já foi registrada.");
      const arq = salvarImagem(ctx.body.foto, "salas");
      await c.query(
        `INSERT INTO foto_sala (id_reserva, id_estudante, tipo, caminho_arquivo, status, enviada_em) VALUES ($1, $2, 'abertura', $3, 'em_analise', now())`,
        [x.id_reserva, ctx.u.id_estudante, arq],
      );
      await historico(c, x.id_reserva, ctx.u.id, "approved", "approved", "Foto de abertura enviada");
      return { ok: true };
    }),
  );

  // Devolução: foto de fechamento obrigatória; a secretaria confirma depois (RF10, RF19)
  r.post("/api/solicitacoes/:id/devolver", aluno, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const k = await entregaAtiva(c, x.id_reserva, true);
      if (!k || k.id_estudante !== ctx.u.id_estudante) falhar(403, "Apenas o responsável atual pela chave pode devolvê-la.");
      if (await linha(c, `SELECT 1 FROM transferencia_chave WHERE id_entrega = $1 AND status = 'pendente'`, [k.id_entrega]))
        falhar(409, "Há uma transferência pendente. Cancele-a antes de devolver a chave.");
      const arq = salvarImagem(ctx.body.foto, "salas");
      // nova foto substitui a anterior ainda não avaliada
      await c.query(`UPDATE foto_sala SET status = 'recusada' WHERE id_reserva = $1 AND tipo = 'fechamento' AND status = 'em_analise'`, [x.id_reserva]);
      await c.query(
        `INSERT INTO foto_sala (id_reserva, id_estudante, tipo, caminho_arquivo, status, enviada_em) VALUES ($1, $2, 'fechamento', $3, 'em_analise', now())`,
        [x.id_reserva, ctx.u.id_estudante, arq],
      );
      await c.query(`UPDATE entrega_chave SET status_devolucao = 'devolucao_pendente', devolvida_em = now() WHERE id_entrega = $1`, [k.id_entrega]);
      await historico(c, x.id_reserva, ctx.u.id, "approved", "approved", "Foto de fechamento enviada; devolução solicitada");
      return { ok: true };
    }),
  );

  r.post("/api/solicitacoes/:id/devolucao/confirmar", secretaria, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const k = await entregaAtiva(c, x.id_reserva, true);
      if (!k || k.status_devolucao !== "devolucao_pendente") falhar(409, "Não há devolução pendente para esta solicitação.");
      if (!(await linha(c, `SELECT 1 FROM foto_sala WHERE id_reserva = $1 AND tipo = 'fechamento' AND status = 'em_analise'`, [x.id_reserva])))
        falhar(409, "Sem a foto de fechamento a devolução não pode ser concluída.");
      await c.query(
        `UPDATE entrega_chave SET status_devolucao = 'devolucao_confirmada', devolucao_confirmada_por = $2, devolucao_confirmada_em = now() WHERE id_entrega = $1`,
        [k.id_entrega, ctx.u.id_secretaria],
      );
      await c.query(`UPDATE foto_sala SET status = 'aceita', avaliada_por = $2, avaliada_em = now() WHERE id_reserva = $1 AND status = 'em_analise'`, [x.id_reserva, ctx.u.id_secretaria]);
      await mudarStatus(c, x, "completed", ctx.u.id, "Devolução confirmada");
      const dono = await linha(c, `SELECT id_usuario FROM estudante WHERE id_estudante = $1`, [k.id_estudante]);
      await notificar(c, dono.id_usuario, `Devolução da chave da sala ${x.codigo_sala} confirmada às ${fmtHora(new Date())}.`, "check");
      await registrar(c, ctx.u.id, "Confirmou devolução de chave", `${codigo(x)} · ${x.codigo_sala}`);
      return { ok: true };
    }),
  );

  r.post("/api/solicitacoes/:id/devolucao/recusar", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Motivo", { max: 255 });
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const k = await entregaAtiva(c, x.id_reserva, true);
      if (!k || k.status_devolucao !== "devolucao_pendente") falhar(409, "Não há devolução pendente para esta solicitação.");
      await c.query(`UPDATE entrega_chave SET status_devolucao = 'em_uso', devolvida_em = NULL WHERE id_entrega = $1`, [k.id_entrega]);
      await c.query(`UPDATE foto_sala SET status = 'recusada', avaliada_por = $2, avaliada_em = now() WHERE id_reserva = $1 AND tipo = 'fechamento' AND status = 'em_analise'`, [x.id_reserva, ctx.u.id_secretaria]);
      await historico(c, x.id_reserva, ctx.u.id, "approved", "approved", "Devolução recusada: " + just);
      const dono = await linha(c, `SELECT id_usuario FROM estudante WHERE id_estudante = $1`, [k.id_estudante]);
      await notificar(c, dono.id_usuario, `Devolução da sala ${x.codigo_sala} recusada: ${just}. Envie uma nova foto de fechamento.`, "x");
      await registrar(c, ctx.u.id, "Recusou devolução", `${codigo(x)} · ${just}`);
      return { ok: true };
    }),
  );

  // ------------------------------------------------------------------ transferência (RF09)
  r.post("/api/solicitacoes/:id/transferencia", aluno, (ctx) =>
    transacao(async (c) => {
      const metodo = ctx.body.metodo === "qr" ? "qr" : ctx.body.metodo === "email" ? "email" : falhar(400, "Escolha QR Code ou e-mail.");
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const k = await entregaAtiva(c, x.id_reserva, true);
      if (!k || k.id_estudante !== ctx.u.id_estudante || k.status_devolucao !== "em_uso") falhar(403, "Apenas o responsável atual pela chave pode transferi-la.");
      if (x.id_estudante === ctx.u.id_estudante && !(await linha(c, `SELECT 1 FROM foto_sala WHERE id_reserva = $1 AND tipo = 'abertura' AND status <> 'recusada'`, [x.id_reserva])))
        falhar(409, "Envie a foto de abertura antes de transferir a chave.");
      let destino = null;
      if (metodo === "email") {
        const email = String(ctx.body.email || "").trim().toLowerCase();
        if (!/@ic\.ufal\.br$/.test(email)) falhar(400, "Informe um e-mail com final @ic.ufal.br.");
        destino = await linha(c, `SELECT e.*, u.email FROM estudante e JOIN conta_usuario u USING (id_usuario) WHERE u.email = $1 AND u.ativo AND u.email_confirmado`, [email]);
        if (!destino) falhar(400, "Não há aluno com conta confirmada com esse e-mail.");
        if (destino.id_estudante === ctx.u.id_estudante) falhar(400, "Informe o e-mail de outro aluno.");
        if (await podeReceber(c, destino, k)) falhar(400, "Esse aluno não pode receber a chave agora (sessão ativa, restrição ou banimento).");
      }
      const t = await linha(
        c,
        `INSERT INTO transferencia_chave (id_entrega, id_estudante_origem, id_estudante_destino, metodo, token, expira_em)
         VALUES ($1, $2, $3, $4::metodo_transf, $5, CASE WHEN $4::metodo_transf = 'qr' THEN now() + make_interval(mins => $6) END) RETURNING id_transferencia, token`,
        [k.id_entrega, ctx.u.id_estudante, destino && destino.id_estudante, metodo, metodo === "qr" ? codigoQr() : null, REGRAS.validadeQrMin],
      );
      // foto da sala no momento do repasse (fim do trecho de quem transfere)
      const arq = salvarImagem(ctx.body.foto, "salas");
      await c.query(
        `INSERT INTO foto_sala (id_reserva, id_estudante, tipo, id_transferencia, caminho_arquivo, status, enviada_em) VALUES ($1, $2, 'transferencia', $3, $4, 'em_analise', now())`,
        [x.id_reserva, ctx.u.id_estudante, t.id_transferencia, arq],
      );
      if (destino)
        await notificar(c, destino.id_usuario, `${ctx.u.nome} quer transferir para você a chave da sala ${x.codigo_sala}. Abra a aba Sessão para aceitar ou recusar.`, "swap");
      return { ok: true, codigo: t.token };
    }),
  );

  r.post("/api/solicitacoes/:id/transferencia/novo-codigo", aluno, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"));
      const t = await linha(
        c,
        `UPDATE transferencia_chave t SET token = $3, expira_em = now() + make_interval(mins => $4)
           FROM entrega_chave k WHERE k.id_entrega = t.id_entrega AND k.id_reserva = $1 AND t.status = 'pendente' AND t.metodo = 'qr' AND t.id_estudante_origem = $2
         RETURNING t.token`,
        [x.id_reserva, ctx.u.id_estudante, codigoQr(), REGRAS.validadeQrMin],
      );
      if (!t) falhar(404, "Não há transferência por QR Code pendente.");
      return { ok: true, codigo: t.token };
    }),
  );

  r.delete("/api/solicitacoes/:id/transferencia", aluno, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"));
      const t = await linha(
        c,
        `UPDATE transferencia_chave t SET status = 'cancelada' FROM entrega_chave k
          WHERE k.id_entrega = t.id_entrega AND k.id_reserva = $1 AND t.status = 'pendente' AND t.id_estudante_origem = $2
        RETURNING t.id_estudante_destino`,
        [x.id_reserva, ctx.u.id_estudante],
      );
      if (!t) falhar(404, "Não há transferência pendente.");
      if (t.id_estudante_destino) {
        const d = await linha(c, `SELECT id_usuario FROM estudante WHERE id_estudante = $1`, [t.id_estudante_destino]);
        await notificar(c, d.id_usuario, `${ctx.u.nome} cancelou o convite de transferência da sala ${x.codigo_sala}.`, "x");
      }
      return { ok: true };
    }),
  );

  // Código lido pela câmera ou digitado: devolve os dados para o aluno confirmar o aceite
  r.post("/api/transferencias/codigo", aluno, (ctx) =>
    transacao(async (c) => {
      const cod = String(ctx.body.codigo || "").trim().toUpperCase();
      if (!cod) falhar(400, "Digite ou leia o código de transferência.");
      const t = await linha(
        c,
        `SELECT t.*, k.id_reserva, k.id_estudante AS atual, k.id_entrega FROM transferencia_chave t JOIN entrega_chave k USING (id_entrega)
          WHERE t.token = $1 AND t.metodo = 'qr' AND t.status = 'pendente'`,
        [cod],
      );
      if (!t) falhar(404, "Código inválido ou chave indisponível para transferência.");
      if (new Date(t.expira_em) < new Date()) falhar(410, "Este código expirou. Peça um novo ao responsável.");
      const eu = await estudantePorUsuario(c, ctx.u.id);
      const motivo = await podeReceber(c, eu, { id_estudante: t.atual });
      if (motivo) falhar(409, motivo);
      return { ok: true, id: t.id_reserva };
    }),
  );

  r.post("/api/solicitacoes/:id/transferencia/responder", aluno, (ctx) =>
    transacao(async (c) => {
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const k = await entregaAtiva(c, x.id_reserva, true);
      const t = k && (await linha(c, `SELECT * FROM transferencia_chave WHERE id_entrega = $1 AND status = 'pendente' FOR UPDATE`, [k.id_entrega]));
      if (!t) falhar(404, "Este convite não está mais disponível.");
      if (t.metodo === "email" && t.id_estudante_destino !== ctx.u.id_estudante) falhar(403, "Este convite não é para você.");
      if (t.metodo === "qr") {
        if (String(ctx.body.codigo || "").toUpperCase() !== t.token) falhar(403, "Código de transferência inválido.");
        if (new Date(t.expira_em) < new Date()) falhar(410, "Este código expirou. Peça um novo ao responsável.");
      }
      const origem = await linha(c, `SELECT id_usuario, nome_completo FROM estudante WHERE id_estudante = $1`, [t.id_estudante_origem]);
      if (!ctx.body.aceitar) {
        if (t.metodo === "email") await c.query(`UPDATE transferencia_chave SET status = 'recusada' WHERE id_transferencia = $1`, [t.id_transferencia]);
        await notificar(c, origem.id_usuario, `${ctx.u.nome} recusou a transferência da chave da sala ${x.codigo_sala}.`, "x");
        return { ok: true };
      }
      const eu = await estudantePorUsuario(c, ctx.u.id);
      const motivo = await podeReceber(c, eu, k);
      if (motivo) falhar(409, motivo);
      await c.query(`UPDATE transferencia_chave SET status = 'concluida', concluida_em = now(), id_estudante_destino = $2 WHERE id_transferencia = $1`, [t.id_transferencia, ctx.u.id_estudante]);
      await c.query(`UPDATE entrega_chave SET id_estudante = $2 WHERE id_entrega = $1`, [k.id_entrega, ctx.u.id_estudante]);
      await historico(c, x.id_reserva, ctx.u.id, "approved", "approved", `Transferência de ${origem.nome_completo} para ${ctx.u.nome} (${t.metodo === "qr" ? "QR Code" : "e-mail"})`);
      await notificar(c, origem.id_usuario, `Transferência concluída: ${ctx.u.nome} agora é responsável pela chave da sala ${x.codigo_sala}.`, "swap");
      await notificar(c, ctx.u.id, `Você recebeu a chave da sala ${x.codigo_sala}. Ao final do uso, envie a foto de fechamento.`, "key");
      return { ok: true };
    }),
  );

  // RF06: transferência manual de posse pela secretaria
  r.post("/api/solicitacoes/:id/transferencia-manual", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Justificativa", { max: 255 });
      const x = await reserva(c, inteiro(ctx.params.id, "Solicitação"), true);
      const k = await entregaAtiva(c, x.id_reserva, true);
      if (!k || k.status_devolucao !== "em_uso") falhar(409, "A chave desta solicitação não está em uso.");
      const destino = await estudantePorUsuario(c, inteiro(ctx.body.para, "Novo responsável"));
      if (!destino || !destino.email_confirmado) falhar(400, "Aluno não encontrado.");
      const motivo = await podeReceber(c, destino, k);
      if (motivo) falhar(409, motivo);
      await c.query(`UPDATE transferencia_chave SET status = 'cancelada' WHERE id_entrega = $1 AND status = 'pendente'`, [k.id_entrega]);
      await c.query(
        `INSERT INTO transferencia_chave (id_entrega, id_estudante_origem, id_estudante_destino, metodo, status, realizada_por, justificativa, concluida_em)
         VALUES ($1, $2, $3, 'manual', 'concluida', $4, $5, now())`,
        [k.id_entrega, k.id_estudante, destino.id_estudante, ctx.u.id_secretaria, just],
      );
      await c.query(`UPDATE entrega_chave SET id_estudante = $2 WHERE id_entrega = $1`, [k.id_entrega, destino.id_estudante]);
      const origem = await linha(c, `SELECT id_usuario, nome_completo FROM estudante WHERE id_estudante = $1`, [k.id_estudante]);
      await historico(c, x.id_reserva, ctx.u.id, "approved", "approved", `Transferência manual para ${destino.nome_completo}`);
      await notificar(c, origem.id_usuario, `A secretaria transferiu a chave da sala ${x.codigo_sala} para ${destino.nome_completo}.`, "swap");
      await notificar(c, destino.id_usuario, `A secretaria transferiu para você a chave da sala ${x.codigo_sala}. Ao final, envie a foto de fechamento.`, "key");
      await registrar(c, ctx.u.id, "Transferiu posse de chave manualmente", `${codigo(x)} · ${origem.nome_completo} → ${destino.nome_completo} · ${just}`);
      return { ok: true };
    }),
  );
}
