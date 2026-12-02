// Gestão pela secretaria: salas (RF03), penalidades (RF12, RF20) e alertas (RF21)
import { transacao, linha, linhas } from "../db.js";
import { falhar, texto, inteiro } from "../http.js";
import { secretaria } from "../auth.js";
import { registrar, notificar, mudarStatus, aplicarStrike, codigo } from "../regras.js";

function dadosSala(b) {
  const cod = texto(b.codigo, "Código", { max: 30 }).toUpperCase();
  const nome = texto(b.nome, "Nome", { max: 120 });
  const cap = Number(b.capacidade);
  if (!Number.isInteger(cap) || cap <= 0) falhar(400, "A capacidade deve ser um número inteiro maior que zero.");
  const loc = texto(b.localizacao, "Localização", { max: 150, obrigatorio: false });
  return [cod, nome, cap, loc];
}

// Aluno pelo id de usuário, com bloqueio da linha para alterações de penalidade
async function alunoPorUsuario(c, id) {
  const e = await linha(c, `SELECT e.* FROM estudante e WHERE e.id_usuario = $1 FOR UPDATE`, [inteiro(id, "Usuário")]);
  if (!e) falhar(404, "Aluno não encontrado.");
  return e;
}

export function rotasGestao(r) {
  // ------------------------------------------------------------------ salas
  r.post("/api/salas", secretaria, (ctx) =>
    transacao(async (c) => {
      const d = dadosSala(ctx.body);
      const s = await linha(c, `INSERT INTO sala (codigo_sala, nome_sala, capacidade, localizacao) VALUES ($1, $2, $3, $4) RETURNING id_sala`, d);
      await registrar(c, ctx.u.id, "Cadastrou sala", `${d[0]} · ${d[1]}`);
      ctx.status = 201;
      return { ok: true, id: s.id_sala };
    }),
  );

  r.put("/api/salas/:id", secretaria, (ctx) =>
    transacao(async (c) => {
      const d = dadosSala(ctx.body);
      const s = await linha(c, `UPDATE sala SET codigo_sala = $2, nome_sala = $3, capacidade = $4, localizacao = $5 WHERE id_sala = $1 AND ativa RETURNING id_sala`, [inteiro(ctx.params.id, "Sala"), ...d]);
      if (!s) falhar(404, "Sala não encontrada.");
      await registrar(c, ctx.u.id, "Editou sala", `${d[0]} · ${d[1]}`);
      return { ok: true };
    }),
  );

  // Remoção lógica: o histórico da sala é preservado; pedidos futuros são cancelados
  r.delete("/api/salas/:id", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Justificativa", { max: 200 });
      const s = await linha(c, `SELECT * FROM sala WHERE id_sala = $1 AND ativa FOR UPDATE`, [inteiro(ctx.params.id, "Sala")]);
      if (!s) falhar(404, "Sala não encontrada.");
      if (await linha(c, `SELECT 1 FROM entrega_chave k JOIN reserva r USING (id_reserva) WHERE r.id_sala = $1 AND k.status_devolucao <> 'devolucao_confirmada'`, [s.id_sala]))
        falhar(409, "A chave desta sala está com um aluno. Registre a devolução antes de remover.");
      const abertas = await linhas(
        c,
        `SELECT r.*, e.id_usuario AS id_usuario_aluno FROM reserva r JOIN estudante e USING (id_estudante) WHERE r.id_sala = $1 AND r.status IN ('pending', 'approved') FOR UPDATE OF r`,
        [s.id_sala],
      );
      for (const x of abertas) {
        await c.query(`UPDATE reserva SET observacao_secretaria = $2 WHERE id_reserva = $1`, [x.id_reserva, `Sala removida do sistema: ${just}`]);
        await mudarStatus(c, x, "cancelled", ctx.u.id, "Sala removida: " + just);
        await notificar(c, x.id_usuario_aluno, `${codigo(x)} foi cancelada porque a sala ${s.codigo_sala} foi removida.`, "x");
      }
      await c.query(`UPDATE sala SET ativa = false WHERE id_sala = $1`, [s.id_sala]);
      await registrar(c, ctx.u.id, "Removeu sala", `${s.codigo_sala} · ${just}`);
      return { ok: true, canceladas: abertas.length };
    }),
  );

  // ------------------------------------------------------------------ penalidades
  r.post("/api/usuarios/:id/strikes", secretaria, (ctx) =>
    transacao(async (c) => {
      const motivo = texto(ctx.body.justificativa, "Justificativa", { max: 255 });
      const e = await alunoPorUsuario(c, ctx.params.id);
      const sala = ctx.body.sala ? inteiro(ctx.body.sala, "Sala") : null;
      await aplicarStrike(c, e, ctx.u.id_secretaria, ctx.u.id, motivo, sala);
      return { ok: true };
    }),
  );

  r.post("/api/usuarios/:id/strikes/:sid/remover", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Justificativa da remoção", { max: 255 });
      const e = await alunoPorUsuario(c, ctx.params.id);
      const s = await linha(
        c,
        `UPDATE strike SET ativo = false, removido_por = $3, removido_em = now(), motivo_remocao = $4
          WHERE id_strike = $1 AND id_estudante = $2 AND ativo RETURNING motivo`,
        [inteiro(ctx.params.sid, "Strike"), e.id_estudante, ctx.u.id_secretaria, just],
      );
      if (!s) falhar(404, "Strike não encontrado ou já removido.");
      await registrar(c, ctx.u.id, "Removeu strike", `${e.nome_completo} · “${s.motivo}” · ${just}`);
      await notificar(c, e.id_usuario, `Um strike foi removido pela secretaria: ${s.motivo}`, "check");
      return { ok: true };
    }),
  );

  r.post("/api/usuarios/:id/restricao/encerrar", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Justificativa", { max: 255 });
      const e = await alunoPorUsuario(c, ctx.params.id);
      const b = await linha(
        c,
        `UPDATE banimento SET ativo = false, encerrado_por = $2, encerrado_em = now(), motivo_encerramento = $3
          WHERE id_estudante = $1 AND tipo = 'temporario' AND ativo AND termina_em > now() RETURNING id_banimento`,
        [e.id_estudante, ctx.u.id_secretaria, just],
      );
      if (!b) falhar(404, "O aluno não tem restrição ativa.");
      await registrar(c, ctx.u.id, "Encerrou restrição", `${e.nome_completo} · ${just}`);
      await notificar(c, e.id_usuario, "Sua restrição foi encerrada pela secretaria. Você já pode fazer reservas.", "check");
      return { ok: true };
    }),
  );

  r.post("/api/usuarios/:id/banimento", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Justificativa", { max: 255 });
      const e = await alunoPorUsuario(c, ctx.params.id);
      if (await linha(c, `SELECT 1 FROM banimento WHERE id_estudante = $1 AND tipo = 'permanente' AND ativo`, [e.id_estudante])) falhar(409, "O aluno já está banido.");
      const { prox } = await linha(c, `SELECT coalesce(max(numero_no_historico), 0) + 1 AS prox FROM banimento WHERE id_estudante = $1`, [e.id_estudante]);
      await c.query(
        `INSERT INTO banimento (id_estudante, aplicado_por, tipo, iniciado_em, numero_no_historico, motivo) VALUES ($1, $2, 'permanente', now(), $3, $4)`,
        [e.id_estudante, ctx.u.id_secretaria, prox, just],
      );
      await registrar(c, ctx.u.id, "Baniu aluno", `${e.nome_completo} · ${just}`);
      await notificar(c, e.id_usuario, `Sua conta foi banida de reservas e empréstimos: ${just}`, "lock");
      return { ok: true };
    }),
  );

  r.post("/api/usuarios/:id/banimento/revogar", secretaria, (ctx) =>
    transacao(async (c) => {
      const just = texto(ctx.body.justificativa, "Justificativa", { max: 255 });
      const e = await alunoPorUsuario(c, ctx.params.id);
      const b = await linha(
        c,
        `UPDATE banimento SET ativo = false, encerrado_por = $2, encerrado_em = now(), motivo_encerramento = $3
          WHERE id_estudante = $1 AND tipo = 'permanente' AND ativo RETURNING id_banimento`,
        [e.id_estudante, ctx.u.id_secretaria, just],
      );
      if (!b) falhar(404, "O aluno não está banido.");
      await registrar(c, ctx.u.id, "Revogou banimento", `${e.nome_completo} · ${just}`);
      await notificar(c, e.id_usuario, "Seu banimento foi revogado pela secretaria.", "check");
      return { ok: true };
    }),
  );

  // ------------------------------------------------------------------ alertas
  r.post("/api/alertas/:id/tratar", secretaria, (ctx) =>
    transacao(async (c) => {
      const a = await linha(
        c,
        `UPDATE alerta SET status = 'tratado', tratado_por = $2, tratado_em = now() WHERE id_alerta = $1 AND status = 'pendente' RETURNING texto`,
        [inteiro(ctx.params.id, "Alerta"), ctx.u.id_secretaria],
      );
      if (!a) falhar(404, "Alerta não encontrado ou já tratado.");
      await registrar(c, ctx.u.id, "Tratou alerta", a.texto);
      return { ok: true };
    }),
  );
}

