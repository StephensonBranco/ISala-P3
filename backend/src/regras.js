// Regras de negócio compartilhadas pelas rotas e pela verificação de prazos
import { linha, linhas } from "./db.js";
import { REGRAS, config } from "./config.js";
import { falhar } from "./http.js";

export const STATUS_PT = { pending: "pendente", approved: "aprovada", denied: "recusada", cancelled: "cancelada", completed: "concluida", expired: "expirada" };

// Avisos dentro do sistema (RF14). A chave evita duplicar avisos automáticos.
export async function notificar(c, idUsuario, texto, icone = "bell", chave = null) {
  await c.query(
    `INSERT INTO notificacao (id_usuario, texto, icone, chave) VALUES ($1, $2, $3, $4) ON CONFLICT (chave) DO NOTHING`,
    [idUsuario, String(texto).slice(0, 400), icone, chave],
  );
}
// Alertas para a secretaria (RF21)
export async function alertar(c, chave, severidade, texto, idReserva) {
  await c.query(
    `INSERT INTO alerta (chave, severidade, texto, id_reserva) VALUES ($1, $2, $3, $4) ON CONFLICT (chave) DO NOTHING`,
    [chave, severidade, String(texto).slice(0, 400), idReserva],
  );
}
// Log das ações da secretaria (RNF07)
export async function registrar(c, idUsuario, acao, detalhe) {
  await c.query(`INSERT INTO log_acao (id_usuario, acao, detalhe) VALUES ($1, $2, $3)`, [idUsuario, acao, String(detalhe || "").slice(0, 500)]);
}

// Mudança de status com histórico. "obs" também registra eventos sem troca de status.
export async function historico(c, idReserva, por, novo, anterior, obs) {
  await c.query(
    `INSERT INTO historico_reserva (id_reserva, alterado_por, status_anterior, novo_status, observacoes) VALUES ($1, $2, $3, $4, $5)`,
    [idReserva, por, anterior, novo, obs ? String(obs).slice(0, 255) : null],
  );
}
export async function mudarStatus(c, r, novo, por, obs, extra = "") {
  await c.query(`UPDATE reserva SET status = $2 ${extra} WHERE id_reserva = $1`, [r.id_reserva, novo]);
  await historico(c, r.id_reserva, por, novo, r.status, obs);
}

// Solicitação com dados da sala e do aluno. "travar" bloqueia a linha até o fim da transação.
export async function reserva(c, id, travar = false) {
  const r = await linha(
    c,
    `SELECT r.*, s.codigo_sala, s.nome_sala, e.id_usuario AS id_usuario_aluno, e.nome_completo AS nome_aluno, u.email AS email_aluno
       FROM reserva r JOIN sala s USING (id_sala) JOIN estudante e USING (id_estudante) JOIN conta_usuario u ON u.id_usuario = e.id_usuario
      WHERE r.id_reserva = $1 ${travar ? "FOR UPDATE OF r" : ""}`,
    [id],
  );
  if (!r) falhar(404, "Solicitação não encontrada.");
  return r;
}
export const codigo = (r) => `${r.tipo === "agendada" ? "RES" : "EMP"}-${String(r.id_reserva).padStart(4, "0")}`;
export const nomeTipo = (r) => (r.tipo === "agendada" ? "Reserva antecipada" : "Empréstimo imediato");

// Entrega de chave ainda não concluída (sessão ativa) de uma solicitação
export const entregaAtiva = (c, idReserva, travar = false) =>
  linha(c, `SELECT * FROM entrega_chave WHERE id_reserva = $1 AND status_devolucao <> 'devolucao_confirmada' ${travar ? "FOR UPDATE" : ""}`, [idReserva]);
// Sessão ativa de um aluno (chave com ele e devolução não confirmada)
export const sessaoDoAluno = (c, idEstudante) =>
  linha(c, `SELECT * FROM entrega_chave WHERE id_estudante = $1 AND status_devolucao <> 'devolucao_confirmada'`, [idEstudante]);

// RF12: bloqueio por restrição temporária ou banimento permanente
export async function bloqueio(c, idEstudante) {
  const b = await linha(
    c,
    `SELECT tipo, termina_em FROM banimento WHERE id_estudante = $1 AND ativo AND (tipo = 'permanente' OR termina_em > now())
      ORDER BY tipo = 'permanente' DESC LIMIT 1`,
    [idEstudante],
  );
  if (!b) return null;
  return b.tipo === "permanente"
    ? "Conta banida permanentemente de reservas e empréstimos."
    : `Conta restrita até ${new Date(b.termina_em).toLocaleDateString("pt-BR", { timeZone: config.fuso })} (3 strikes ativos). Reservas e empréstimos estão bloqueados.`;
}

// RF15: solicitações pendentes ou aprovadas que ocupam a sala no intervalo.
// Uma chave ainda não devolvida ocupa a sala até agora, mesmo depois do horário combinado.
export function conflitos(c, idSala, inicio, fim, ignorar = null) {
  return linhas(
    c,
    `SELECT r.id_reserva, r.status, r.tipo, r.id_estudante, e.nome_completo AS nome
       FROM reserva r
       JOIN estudante e USING (id_estudante)
       LEFT JOIN entrega_chave k ON k.id_reserva = r.id_reserva AND k.status_devolucao <> 'devolucao_confirmada'
      WHERE r.id_sala = $1 AND r.status IN ('pending', 'approved') AND ($4::int IS NULL OR r.id_reserva <> $4)
        AND tstzrange(r.inicio_em, CASE WHEN k.id_entrega IS NOT NULL THEN greatest(r.fim_em, now()) ELSE r.fim_em END)
            && tstzrange($2::timestamptz, $3::timestamptz)`,
    [idSala, inicio, fim, ignorar],
  );
}

// RF12: strike com validade de 6 meses; 3 ativos geram restrição de 6 meses;
// a 3ª restrição do histórico gera banimento permanente.
export async function aplicarStrike(c, est, idSecretaria, idUsuarioSec, motivo, idSala) {
  await c.query(`SELECT 1 FROM estudante WHERE id_estudante = $1 FOR UPDATE`, [est.id_estudante]);
  if (await linha(c, `SELECT 1 FROM banimento WHERE id_estudante = $1 AND ativo AND tipo = 'permanente'`, [est.id_estudante]))
    falhar(409, "Usuário banido: não é possível aplicar novos strikes.");
  const s = await linha(
    c,
    `INSERT INTO strike (id_estudante, aplicado_por, id_sala, iniciado_em, termina_em, motivo)
     VALUES ($1, $2, $3, now(), now() + make_interval(months => $4), $5) RETURNING termina_em`,
    [est.id_estudante, idSecretaria, idSala, REGRAS.mesesStrike, motivo],
  );
  await registrar(c, idUsuarioSec, "Aplicou strike", `${est.nome_completo} · ${motivo}`);
  await notificar(c, est.id_usuario, `Você recebeu um strike: ${motivo}. Ele expira em ${fmtData(s.termina_em)}.`, "alert");
  const { n } = await linha(c, `SELECT count(*)::int AS n FROM strike WHERE id_estudante = $1 AND ativo AND termina_em > now()`, [est.id_estudante]);
  const restrito = await linha(c, `SELECT 1 FROM banimento WHERE id_estudante = $1 AND ativo AND tipo = 'temporario' AND termina_em > now()`, [est.id_estudante]);
  if (n >= 3 && !restrito) {
    const { prox } = await linha(c, `SELECT coalesce(max(numero_no_historico), 0) + 1 AS prox FROM banimento WHERE id_estudante = $1`, [est.id_estudante]);
    const { total } = await linha(c, `SELECT count(*)::int + 1 AS total FROM banimento WHERE id_estudante = $1 AND tipo = 'temporario'`, [est.id_estudante]);
    const rr = await linha(
      c,
      `INSERT INTO banimento (id_estudante, aplicado_por, tipo, iniciado_em, termina_em, numero_no_historico, motivo)
       VALUES ($1, $2, 'temporario', now(), now() + make_interval(months => $3), $4, '3 strikes ativos') RETURNING termina_em`,
      [est.id_estudante, idSecretaria, REGRAS.mesesRestricao, prox],
    );
    await registrar(c, idUsuarioSec, "Restrição automática (3 strikes)", `${est.nome_completo} · até ${fmtData(rr.termina_em)}`);
    if (total >= REGRAS.restricoesParaBan) {
      await c.query(
        `INSERT INTO banimento (id_estudante, aplicado_por, tipo, iniciado_em, numero_no_historico, motivo)
         VALUES ($1, $2, 'permanente', now(), $3, $4)`,
        [est.id_estudante, idSecretaria, prox + 1, `${total}ª restrição no histórico.`],
      );
      await registrar(c, idUsuarioSec, "Banimento automático (3 restrições)", est.nome_completo);
      await notificar(c, est.id_usuario, "Sua conta foi banida permanentemente de reservas e empréstimos (3ª restrição).", "lock");
    } else
      await notificar(c, est.id_usuario, `Você atingiu 3 strikes ativos. Reservas e empréstimos bloqueados até ${fmtData(rr.termina_em)}.`, "lock");
  }
}

export const fmtData = (d) => new Date(d).toLocaleDateString("pt-BR", { timeZone: config.fuso });
export const fmtHora = (d) => new Date(d).toLocaleTimeString("pt-BR", { timeZone: config.fuso, hour: "2-digit", minute: "2-digit" });
