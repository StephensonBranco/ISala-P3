// Estado que o front-end precisa para desenhar as telas, já filtrado pelo perfil do usuário.
// Aluno: dados públicos das salas e da agenda + tudo o que é dele. Justificativas e fotos
// de outras pessoas nunca saem do servidor (RF11, RF10, RNF02).
import crypto from "node:crypto";
import { pool, linhas, linha, SQL_DATA, SQL_HORA, SQL_MS } from "../db.js";
import { logado } from "../auth.js";
import { falhar, inteiro } from "../http.js";
import { enviarArquivo } from "../arquivos.js";
import { STATUS_PT } from "../regras.js";
import { verificarPrazosSeNecessario } from "../prazos.js";

const urlPerfil = (id, foto) => (foto ? `/api/perfil/${id}/foto?v=${crypto.createHash("md5").update(foto).digest("hex").slice(0, 8)}` : null);

export async function montarEstado(u) {
  const sec = u.perfil === "secretary";
  const eu = u.id_estudante;

  const salas = await linhas(pool, `SELECT id_sala AS id, codigo_sala AS code, nome_sala AS name, capacidade AS cap, localizacao AS loc, ativa AS active FROM sala ORDER BY codigo_sala`);

  const reqs = await linhas(
    pool,
    `SELECT r.id_reserva, r.tipo, r.id_estudante, eo.id_usuario AS owner, r.id_sala AS room,
            ${SQL_DATA("r.inicio_em")} AS date, ${SQL_HORA("r.inicio_em")} AS start, ${SQL_HORA("r.fim_em")} AS fim,
            r.finalidade AS cat, r.justificativa AS why, r.status, ${SQL_MS("r.criada_em")} AS at,
            sa.id_usuario AS by_, ${SQL_MS("r.avaliada_em")} AS ap_at, r.observacao_secretaria AS just,
            k.id_entrega, k.id_estudante AS est_holder, eh.id_usuario AS holder, ${SQL_MS("k.retirada_em")} AS out_,
            sk.id_usuario AS out_by, k.numero_chave, k.status_devolucao, ${SQL_MS("k.devolucao_confirmada_em")} AS ret_at, sc.id_usuario AS ret_by,
            ${SQL_MS("(SELECT max(h.alterado_em) FROM historico_reserva h WHERE h.id_reserva = r.id_reserva AND h.novo_status = 'cancelled')")} AS canc
       FROM reserva r
       JOIN estudante eo ON eo.id_estudante = r.id_estudante
       LEFT JOIN secretaria sa ON sa.id_secretaria = r.avaliada_por
       LEFT JOIN LATERAL (SELECT * FROM entrega_chave k WHERE k.id_reserva = r.id_reserva
                           ORDER BY (k.status_devolucao <> 'devolucao_confirmada') DESC, k.retirada_em DESC LIMIT 1) k ON true
       LEFT JOIN estudante eh ON eh.id_estudante = k.id_estudante
       LEFT JOIN secretaria sk ON sk.id_secretaria = k.entregue_por
       LEFT JOIN secretaria sc ON sc.id_secretaria = k.devolucao_confirmada_por
      WHERE $1::boolean
         OR r.id_estudante = $2 OR k.id_estudante = $2
         OR EXISTS (SELECT 1 FROM transferencia_chave t JOIN entrega_chave k2 USING (id_entrega)
                     WHERE k2.id_reserva = r.id_reserva AND $2 IN (t.id_estudante_origem, t.id_estudante_destino))
         OR r.status IN ('pending', 'approved')
         OR (r.status = 'completed' AND r.inicio_em > now() - interval '35 days')
      ORDER BY r.id_reserva`,
    [sec, eu || 0],
  );
  const ids = reqs.map((r) => r.id_reserva);
  const minhas = new Set(reqs.filter((r) => sec || r.id_estudante === eu).map((r) => r.id_reserva));

  const fotos = ids.length
    ? await linhas(
        pool,
        `SELECT f.id_foto, f.id_reserva, f.tipo, f.id_transferencia, e.id_usuario AS autor, ${SQL_MS("f.enviada_em")} AS at
           FROM foto_sala f JOIN estudante e USING (id_estudante)
          WHERE f.id_reserva = ANY($1::int[]) AND f.status <> 'recusada' AND f.caminho_arquivo IS NOT NULL
          ORDER BY f.enviada_em`,
        [`{${ids.join(",")}}`],
      )
    : [];
  const transf = ids.length
    ? await linhas(
        pool,
        `SELECT t.id_transferencia, k.id_reserva, t.id_entrega, t.metodo, t.status, t.token, ${SQL_MS("t.expira_em")} AS exp,
                ${SQL_MS("t.criada_em")} AS criada, ${SQL_MS("t.concluida_em")} AS concl, t.justificativa,
                eo.id_usuario AS de, ed.id_usuario AS para, ud.email AS email_para, ed.id_estudante AS est_para, sr.id_usuario AS por
           FROM transferencia_chave t JOIN entrega_chave k USING (id_entrega)
           JOIN estudante eo ON eo.id_estudante = t.id_estudante_origem
           LEFT JOIN estudante ed ON ed.id_estudante = t.id_estudante_destino
           LEFT JOIN conta_usuario ud ON ud.id_usuario = ed.id_usuario
           LEFT JOIN secretaria sr ON sr.id_secretaria = t.realizada_por
          WHERE k.id_reserva = ANY($1::int[]) AND t.status IN ('concluida', 'pendente')
          ORDER BY t.concluida_em NULLS LAST, t.id_transferencia`,
        [`{${ids.join(",")}}`],
      )
    : [];
  const hist = minhas.size
    ? await linhas(
        pool,
        `SELECT id_reserva, ${SQL_MS("alterado_em")} AS at, status_anterior, novo_status, alterado_por, observacoes
           FROM historico_reserva WHERE id_reserva = ANY($1::int[]) ORDER BY alterado_em, id_historico`,
        [`{${[...minhas].join(",")}}`],
      )
    : [];

  // Foto visível só para quem registrou e para a secretaria
  const foto = (f) => (f && (sec || f.autor === u.id) ? { img: `/api/fotos/${f.id_foto}`, at: f.at, de: f.autor } : null);
  const porReserva = (lista) => lista.reduce((m, x) => ((m[x.id_reserva] ||= []).push(x), m), {});
  const F = porReserva(fotos), T = porReserva(transf), Hh = porReserva(hist);

  const saida = reqs.map((r) => {
    const vejoTudo = sec || r.id_estudante === eu;
    const fs = F[r.id_reserva] || [],
      ts = T[r.id_reserva] || [];
    const ultima = (tipo) => fs.filter((f) => f.tipo === tipo).pop();
    const pend = ts.find((t) => t.status === "pendente" && t.id_entrega === r.id_entrega);
    let tr = null;
    if (pend && (sec || r.est_holder === eu))
      tr = { m: pend.metodo, at: pend.criada, to: pend.email_para, tk: sec ? undefined : pend.token, exp: pend.exp, ph: foto(fs.find((f) => f.id_transferencia === pend.id_transferencia)) };
    else if (pend && pend.metodo === "email" && pend.est_para === eu) tr = { m: "email", to: u.email };
    return {
      id: r.id_reserva,
      n: r.id_reserva,
      type: r.tipo === "agendada" ? "reserva" : "emprestimo",
      owner: r.owner,
      user: r.holder || r.owner,
      room: r.room,
      date: r.date,
      start: r.start,
      end: r.fim,
      cat: r.cat,
      why: vejoTudo ? r.why : null,
      status: STATUS_PT[r.status],
      at: r.at,
      by: r.by_,
      apAt: r.ap_at,
      just: vejoTudo ? r.just : null,
      canc: r.status === "cancelled" ? r.canc : null,
      out: r.out_,
      outBy: sec ? r.out_by : null,
      chave: sec ? r.numero_chave : null,
      pO: foto(ultima("abertura")),
      pC: foto(ultima("fechamento")),
      ret: r.status_devolucao === "devolucao_pendente" ? "pendente" : r.status_devolucao === "devolucao_confirmada" ? "confirmada" : undefined,
      retAt: r.ret_at,
      retBy: sec ? r.ret_by : null,
      hist: ts
        .filter((t) => t.status === "concluida")
        .map((t) => ({ id: t.id_transferencia, from: t.de, to: t.para, at: t.concl, m: t.metodo, by: t.por, why: sec ? t.justificativa : null, ph: foto(fs.find((f) => f.id_transferencia === t.id_transferencia)) })),
      tr,
      log: vejoTudo
        ? (Hh[r.id_reserva] || []).map((h) => ({ at: h.at, de: STATUS_PT[h.status_anterior], st: STATUS_PT[h.novo_status], by: h.alterado_por || "sistema", obs: h.observacoes }))
        : [],
    };
  });

  // Usuários: a secretaria vê todos; o aluno vê a si mesmo e só o nome/foto de quem aparece nas salas
  const alunos = await linhas(
    pool,
    `SELECT u.id_usuario AS id, e.id_estudante, e.nome_completo AS name, u.email, e.numero_matricula AS mat, e.curso AS course,
            e.foto_perfil, u.email_confirmado AS confirmed, ${SQL_MS("u.criado_em")} AS at
       FROM estudante e JOIN conta_usuario u USING (id_usuario)
      WHERE $1::boolean OR e.id_estudante = $2 OR u.id_usuario = ANY($3::int[])
      ORDER BY e.nome_completo`,
    [sec, eu || 0, `{${[...new Set(saida.flatMap((x) => [x.owner, x.user, ...x.hist.flatMap((h) => [h.from, h.to])]))].join(",")}}`],
  );
  const completos = new Set(alunos.filter((a) => sec || a.id_estudante === eu).map((a) => a.id_estudante));
  const strikes = completos.size
    ? await linhas(
        pool,
        `SELECT s.id_strike AS id, s.id_estudante, s.motivo AS why, ${SQL_MS("s.iniciado_em")} AS at, ${SQL_MS("s.termina_em")} AS exp,
                sa.id_usuario AS by_, s.id_sala AS room, s.ativo, ${SQL_MS("s.removido_em")} AS rm_at, sr.id_usuario AS rm_by, s.motivo_remocao
           FROM strike s JOIN secretaria sa ON sa.id_secretaria = s.aplicado_por LEFT JOIN secretaria sr ON sr.id_secretaria = s.removido_por
          WHERE s.id_estudante = ANY($1::int[]) ORDER BY s.iniciado_em`,
        [`{${[...completos].join(",")}}`],
      )
    : [];
  const bans = completos.size
    ? await linhas(
        pool,
        `SELECT b.id_banimento AS id, b.id_estudante, b.tipo, ${SQL_MS("b.iniciado_em")} AS at, ${SQL_MS("b.termina_em")} AS exp,
                sa.id_usuario AS by_, b.motivo, b.ativo, ${SQL_MS("b.encerrado_em")} AS enc_at, se.id_usuario AS enc_by, b.motivo_encerramento
           FROM banimento b JOIN secretaria sa ON sa.id_secretaria = b.aplicado_por LEFT JOIN secretaria se ON se.id_secretaria = b.encerrado_por
          WHERE b.id_estudante = ANY($1::int[]) ORDER BY b.numero_no_historico`,
        [`{${[...completos].join(",")}}`],
      )
    : [];
  const users = alunos.map((a) => {
    if (!completos.has(a.id_estudante)) return { id: a.id, name: a.name, role: "al", photo: urlPerfil(a.id, a.foto_perfil), strikes: [], restr: [], ban: null };
    const bs = bans.filter((b) => b.id_estudante === a.id_estudante);
    const perm = bs.find((b) => b.tipo === "permanente" && b.ativo);
    return {
      id: a.id, name: a.name, email: a.email, mat: a.mat, course: a.course, role: "al", photo: urlPerfil(a.id, a.foto_perfil),
      confirmed: a.confirmed, at: a.at,
      strikes: strikes
        .filter((s) => s.id_estudante === a.id_estudante)
        .map((s) => ({ id: s.id, why: s.why, at: s.at, exp: s.exp, by: s.by_, room: s.room, rm: s.ativo ? null : { at: s.rm_at, by: s.rm_by, why: s.motivo_remocao } })),
      restr: bs
        .filter((b) => b.tipo === "temporario")
        .map((b) => ({ id: b.id, at: b.at, exp: b.ativo ? b.exp : Math.min(b.exp, b.enc_at || b.exp), by: b.by_, rm: b.ativo ? null : { at: b.enc_at, by: b.enc_by, why: b.motivo_encerramento } })),
      ban: perm ? { at: perm.at, by: perm.by_, why: perm.motivo } : null,
    };
  });
  const secs = await linhas(pool, `SELECT u.id_usuario AS id, s.nome_completo AS name, u.email FROM secretaria s JOIN conta_usuario u USING (id_usuario)`);
  secs.forEach((s) => users.push({ id: s.id, name: s.name, email: sec ? s.email : undefined, role: "sec", strikes: [], restr: [], ban: null, confirmed: true }));

  const notes = await linhas(
    pool,
    `SELECT id_notificacao AS id, id_usuario AS u, texto AS t, icone AS ic, ${SQL_MS("criada_em")} AS at, lida AS read, chave AS k
       FROM notificacao WHERE id_usuario = $1 ORDER BY criada_em DESC LIMIT 200`,
    [u.id],
  );
  const alerts = sec
    ? await linhas(
        pool,
        `SELECT a.id_alerta AS id, a.chave AS k, a.severidade AS s, a.texto AS t, a.id_reserva AS req, ${SQL_MS("a.criado_em")} AS at,
                a.status AS st, ts.id_usuario AS "by", ${SQL_MS("a.tratado_em")} AS "resAt"
           FROM alerta a LEFT JOIN secretaria ts ON ts.id_secretaria = a.tratado_por ORDER BY a.criado_em DESC LIMIT 500`,
      )
    : [];
  const log = sec
    ? await linhas(pool, `SELECT id_log AS id, ${SQL_MS("criado_em")} AS at, id_usuario AS "by", acao, detalhe AS det FROM log_acao ORDER BY criado_em DESC LIMIT 1000`)
    : [];

  return { v: 4, me: u.id, agora: Date.now(), seq: 0, users, rooms: salas, reqs: saida, notes, alerts, log };
}

export function rotasEstado(r) {
  r.get("/api/estado", logado, async (ctx) => {
    await verificarPrazosSeNecessario();
    return montarEstado(ctx.u);
  });

  // RF10/RNF02: foto da sala só para quem a registrou e para a secretaria
  r.get("/api/fotos/:id", logado, async (ctx) => {
    const f = await linha(pool, `SELECT f.caminho_arquivo, e.id_usuario AS autor FROM foto_sala f JOIN estudante e USING (id_estudante) WHERE f.id_foto = $1`, [inteiro(ctx.params.id, "Foto")]);
    if (!f) falhar(404, "Foto não encontrada.");
    if (ctx.u.perfil !== "secretary" && f.autor !== ctx.u.id) falhar(403, "Você não tem permissão para ver esta foto.");
    enviarArquivo(ctx.res, f.caminho_arquivo);
  });

  r.get("/api/perfil/:id/foto", logado, async (ctx) => {
    const f = await linha(pool, `SELECT foto_perfil FROM estudante WHERE id_usuario = $1`, [inteiro(ctx.params.id, "Usuário")]);
    enviarArquivo(ctx.res, f && f.foto_perfil);
  });

  r.post("/api/notificacoes/lidas", logado, async (ctx) => {
    await pool.query(`UPDATE notificacao SET lida = true WHERE id_usuario = $1 AND NOT lida`, [ctx.u.id]);
    return { ok: true };
  });
}
