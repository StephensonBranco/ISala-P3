// Verificação periódica de prazos (roda a cada minuto no servidor):
// - RF07: alerta se a retirada ou a devolução não for registrada em até 2h após o horário combinado
// - RF10: lembretes da foto de abertura a cada 5 min; alerta crítico após 6 lembretes
// - pedidos não avaliados ou chaves não retiradas até o fim do horário expiram
// - RNF06: fotos das salas são apagadas 6 meses após a devolução
import { pool, transacao, linhas } from "./db.js";
import { REGRAS } from "./config.js";
import { notificar, alertar, mudarStatus, codigo, fmtHora } from "./regras.js";
import { apagarArquivo } from "./arquivos.js";

const MIN = 60000,
  H = 3600000;

export async function verificarPrazos() {
  const agora = Date.now();

  // Pedidos pendentes cujo horário já terminou
  const vencidos = await linhas(
    pool,
    `SELECT r.*, e.id_usuario AS id_usuario_aluno FROM reserva r JOIN estudante e USING (id_estudante) WHERE r.status = 'pending' AND r.fim_em < now()`,
  );
  for (const x of vencidos)
    await transacao(async (c) => {
      await mudarStatus(c, x, "expired", null, "Não avaliada até o fim do horário pedido");
      await notificar(c, x.id_usuario_aluno, `${codigo(x)} expirou sem avaliação da secretaria.`, "clock");
    });

  // Aprovados sem retirada
  const semRetirada = await linhas(
    pool,
    `SELECT r.*, s.codigo_sala, e.id_usuario AS id_usuario_aluno FROM reserva r JOIN sala s USING (id_sala) JOIN estudante e USING (id_estudante)
      WHERE r.status = 'approved' AND NOT EXISTS (SELECT 1 FROM entrega_chave k WHERE k.id_reserva = r.id_reserva)`,
  );
  for (const x of semRetirada) {
    const combinado = new Date(x.tipo === "agendada" ? x.inicio_em : x.avaliada_em).getTime();
    if (agora > combinado + REGRAS.toleranciaHoras * H)
      await alertar(pool, `${x.id_reserva}:ret`, "atencao", `Retirada não registrada em até 2h após o horário combinado (${fmtHora(combinado)}). A sala pode estar disponível.`, x.id_reserva);
    if (agora > new Date(x.fim_em).getTime())
      await transacao(async (c) => {
        await mudarStatus(c, x, "expired", null, "Chave não retirada até o fim do horário");
        await notificar(c, x.id_usuario_aluno, `${codigo(x)} expirou: a chave da sala ${x.codigo_sala} não foi retirada.`, "clock");
      });
  }

  // Chaves fora da secretaria
  const emUso = await linhas(
    pool,
    `SELECT r.id_reserva, r.fim_em, s.codigo_sala, eo.id_usuario AS dono, eh.id_usuario AS responsavel, k.retirada_em,
            EXISTS (SELECT 1 FROM foto_sala f WHERE f.id_reserva = r.id_reserva AND f.tipo = 'abertura' AND f.status <> 'recusada') AS tem_abertura
       FROM entrega_chave k JOIN reserva r USING (id_reserva) JOIN sala s USING (id_sala)
       JOIN estudante eo ON eo.id_estudante = r.id_estudante JOIN estudante eh ON eh.id_estudante = k.id_estudante
      WHERE k.status_devolucao <> 'devolucao_confirmada'`,
  );
  for (const x of emUso) {
    const fim = new Date(x.fim_em).getTime();
    if (!x.tem_abertura) {
      const n = Math.min(REGRAS.maxLembretes, Math.floor((agora - new Date(x.retirada_em).getTime()) / (REGRAS.intervaloLembreteMin * MIN)));
      for (let i = 1; i <= n; i++)
        await notificar(pool, x.dono, `Lembrete ${i}/${REGRAS.maxLembretes}: envie a foto panorâmica de abertura da sala ${x.codigo_sala}.`, "cam", `${x.id_reserva}:fo${i}`);
      if (n >= REGRAS.maxLembretes)
        await alertar(pool, `${x.id_reserva}:fo`, "critico", `Foto de abertura não enviada após ${REGRAS.maxLembretes} lembretes (30 min).`, x.id_reserva);
    }
    if (agora > fim)
      await notificar(pool, x.responsavel, `O horário combinado da sala ${x.codigo_sala} terminou às ${fmtHora(fim)}. Devolva a chave na secretaria.`, "clock", `${x.id_reserva}:fim`);
    if (agora > fim + REGRAS.toleranciaHoras * H)
      await alertar(pool, `${x.id_reserva}:dev`, "critico", `Devolução não registrada em até 2h após o horário combinado (${fmtHora(fim)}). Possível retenção da chave.`, x.id_reserva);
  }

  // Limpeza: sessões e links vencidos; fotos de salas após o prazo de retenção (RNF06)
  await pool.query(`DELETE FROM sessao WHERE expira_em < now()`);
  await pool.query(`DELETE FROM token_email WHERE expira_em < now() - interval '7 days'`);
  const antigas = await linhas(
    pool,
    `SELECT f.id_foto, f.caminho_arquivo FROM foto_sala f JOIN entrega_chave k ON k.id_reserva = f.id_reserva
      WHERE k.devolucao_confirmada_em < now() - make_interval(months => $1) AND f.caminho_arquivo <> 'expirada'`,
    [REGRAS.mesesRetencaoFotos],
  );
  for (const f of antigas) {
    apagarArquivo(f.caminho_arquivo);
    await pool.query(`UPDATE foto_sala SET caminho_arquivo = 'expirada' WHERE id_foto = $1`, [f.id_foto]);
  }
}

let ultima = 0,
  rodando = null;
export async function verificarPrazosSeNecessario(forcar = false) {
  if (rodando) return rodando;
  if (!forcar && Date.now() - ultima < 15000) return;
  ultima = Date.now();
  rodando = verificarPrazos()
    .catch((e) => console.error("[prazos]", e.message))
    .finally(() => (rodando = null));
  return rodando;
}
