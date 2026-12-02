-- =====================================================================
-- iSala · modelo físico (PostgreSQL 14+)
-- Baseado no modelo físico do grupo, com os ajustes necessários para
-- atender a todos os requisitos (ver "AJUSTES" nos comentários).
-- Executar em um banco vazio:  psql -d isala -f database/schema.sql
-- =====================================================================
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------- Tipos ----------
CREATE TYPE perfil_usuario    AS ENUM ('student', 'secretary');
CREATE TYPE status_reserva    AS ENUM ('pending', 'approved', 'denied',
                                       'cancelled', 'completed', 'expired');
CREATE TYPE tipo_reserva      AS ENUM ('agendada', 'imediata');
CREATE TYPE tipo_banimento    AS ENUM ('temporario', 'permanente');
CREATE TYPE status_devolucao  AS ENUM ('em_uso', 'devolucao_pendente',
                                       'devolucao_confirmada');
-- AJUSTE: 'manual' = transferência de posse feita pela secretaria (RF06)
CREATE TYPE metodo_transf     AS ENUM ('qr', 'email', 'manual');
CREATE TYPE status_convite    AS ENUM ('pendente', 'concluida',
                                       'recusada', 'cancelada');
-- AJUSTE: 'fechamento' = foto panorâmica de devolução (RF10)
CREATE TYPE tipo_foto         AS ENUM ('abertura', 'transferencia', 'fechamento');
CREATE TYPE status_foto       AS ENUM ('pendente_envio', 'em_analise',
                                       'aceita', 'recusada');
-- AJUSTE: novos tipos
CREATE TYPE tipo_token        AS ENUM ('confirmacao', 'redefinicao');
CREATE TYPE severidade_alerta AS ENUM ('critico', 'atencao', 'info');
CREATE TYPE status_alerta     AS ENUM ('pendente', 'tratado');

-- ---------- Contas ----------
CREATE TABLE conta_usuario (
  id_usuario        INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email             VARCHAR(255) NOT NULL UNIQUE
                    CHECK (email = lower(email) AND email LIKE '%@ic.ufal.br'),
  hash_senha        VARCHAR(255) NOT NULL,            -- scrypt com sal (RNF04)
  perfil            perfil_usuario NOT NULL,
  ativo             BOOLEAN NOT NULL DEFAULT TRUE,
  email_confirmado  BOOLEAN NOT NULL DEFAULT FALSE,   -- AJUSTE: duplo opt-in (RF01)
  criado_em         TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE estudante (
  id_estudante      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_usuario        INT NOT NULL UNIQUE REFERENCES conta_usuario(id_usuario),
  numero_matricula  VARCHAR(30) NOT NULL UNIQUE CHECK (numero_matricula ~ '^[0-9]+$'),
  nome_completo     VARCHAR(150) NOT NULL,
  curso             VARCHAR(120),
  foto_perfil       VARCHAR(255)                      -- AJUSTE: foto de perfil (RF01, RF22)
);

CREATE TABLE secretaria (
  id_secretaria  INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_usuario     INT NOT NULL UNIQUE REFERENCES conta_usuario(id_usuario),
  nome_completo  VARCHAR(150) NOT NULL
);

-- AJUSTE: links de confirmação de e-mail (RF17, 1h) e de redefinição de senha (RF16)
CREATE TABLE token_email (
  id_token    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_usuario  INT NOT NULL REFERENCES conta_usuario(id_usuario),
  tipo        tipo_token NOT NULL,
  hash_token  CHAR(64) NOT NULL UNIQUE,               -- SHA-256 do token enviado
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_em   TIMESTAMPTZ NOT NULL,
  usado_em    TIMESTAMPTZ
);

-- AJUSTE: sessões de login com expiração de 24h (RNF04)
CREATE TABLE sessao (
  hash_token  CHAR(64) PRIMARY KEY,
  id_usuario  INT NOT NULL REFERENCES conta_usuario(id_usuario),
  criada_em   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_em   TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sessao_usuario ON sessao (id_usuario);

-- ---------- Salas ----------
CREATE TABLE sala (
  id_sala      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo_sala  VARCHAR(30)  NOT NULL,
  nome_sala    VARCHAR(120) NOT NULL,
  capacidade   INT NOT NULL CHECK (capacidade > 0),
  localizacao  VARCHAR(150),
  ativa        BOOLEAN NOT NULL DEFAULT TRUE           -- remoção lógica preserva o histórico
);
-- AJUSTE: código único apenas entre salas ativas (permite recadastrar uma sala removida)
CREATE UNIQUE INDEX uq_sala_codigo_ativa ON sala (lower(codigo_sala)) WHERE ativa;

-- ---------- Reservas / empréstimos ----------
CREATE TABLE reserva (
  id_reserva     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_estudante   INT NOT NULL REFERENCES estudante(id_estudante),
  id_sala        INT NOT NULL REFERENCES sala(id_sala),
  tipo           tipo_reserva NOT NULL DEFAULT 'agendada',
  inicio_em      TIMESTAMPTZ NOT NULL,
  fim_em         TIMESTAMPTZ NOT NULL,                 -- no empréstimo imediato: devolução prevista
  finalidade     VARCHAR(60),                          -- categoria pública exibida no status da sala (RF08)
  justificativa  VARCHAR(255) NOT NULL,                -- AJUSTE: motivo detalhado, privado (RF11)
  status         status_reserva NOT NULL DEFAULT 'pending',
  avaliada_por   INT REFERENCES secretaria(id_secretaria),
  avaliada_em    TIMESTAMPTZ,
  observacao_secretaria VARCHAR(255),                  -- AJUSTE: motivo de recusa/cancelamento
  criada_em      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (fim_em > inicio_em),
  CHECK ((avaliada_por IS NULL) = (avaliada_em IS NULL)),
  -- AJUSTE: RF15 impede duas reservas APROVADAS no mesmo horário; pedidos pendentes
  -- podem disputar o horário e a secretaria é avisada ao aprovar um deles.
  EXCLUDE USING gist (id_sala WITH =, tstzrange(inicio_em, fim_em) WITH &&)
    WHERE (status = 'approved')
);
CREATE INDEX idx_reserva_estudante ON reserva (id_estudante);
CREATE INDEX idx_reserva_status    ON reserva (status);
CREATE INDEX idx_reserva_sala_ini  ON reserva (id_sala, inicio_em);

CREATE TABLE historico_reserva (
  id_historico     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_reserva       INT NOT NULL REFERENCES reserva(id_reserva),
  alterado_por     INT REFERENCES conta_usuario(id_usuario),   -- AJUSTE: NULL = sistema (prazos)
  status_anterior  status_reserva,
  novo_status      status_reserva NOT NULL,
  alterado_em      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  observacoes      VARCHAR(255)
);
CREATE INDEX idx_hist_reserva ON historico_reserva (id_reserva);

-- ---------- Chaves ----------
CREATE TABLE entrega_chave (
  id_entrega            INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_reserva            INT NOT NULL REFERENCES reserva(id_reserva),
  id_estudante          INT NOT NULL REFERENCES estudante(id_estudante), -- responsável ATUAL (muda na transferência)
  entregue_por          INT NOT NULL REFERENCES secretaria(id_secretaria),
  numero_chave          VARCHAR(30) NOT NULL,
  retirada_em           TIMESTAMPTZ NOT NULL,                             -- registrado pela secretaria (RF19)
  devolvida_em          TIMESTAMPTZ,                                      -- quando o aluno pediu a devolução
  status_devolucao      status_devolucao NOT NULL DEFAULT 'em_uso',
  devolucao_confirmada_por INT REFERENCES secretaria(id_secretaria),
  devolucao_confirmada_em  TIMESTAMPTZ,
  observacoes_condicao  VARCHAR(255),
  CHECK (devolvida_em IS NULL OR devolvida_em >= retirada_em),
  CHECK ((status_devolucao = 'em_uso') = (devolvida_em IS NULL)),
  CHECK ((status_devolucao = 'devolucao_confirmada')
         = (devolucao_confirmada_por IS NOT NULL AND devolucao_confirmada_em IS NOT NULL))
);
-- uma sessão ativa por aluno (chave com ele, devolução ainda não confirmada)
CREATE UNIQUE INDEX uq_sessao_ativa_aluno    ON entrega_chave (id_estudante) WHERE status_devolucao <> 'devolucao_confirmada';
-- uma chave física não pode estar com duas pessoas
CREATE UNIQUE INDEX uq_chave_em_uso          ON entrega_chave (numero_chave) WHERE status_devolucao <> 'devolucao_confirmada';
-- uma entrega ativa por reserva
CREATE UNIQUE INDEX uq_entrega_ativa_reserva ON entrega_chave (id_reserva)   WHERE status_devolucao <> 'devolucao_confirmada';

-- transferência de chave entre alunos (QR Code, e-mail ou manual pela secretaria) (RF09, RF06)
CREATE TABLE transferencia_chave (
  id_transferencia      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_entrega            INT NOT NULL REFERENCES entrega_chave(id_entrega),
  id_estudante_origem   INT NOT NULL REFERENCES estudante(id_estudante),
  id_estudante_destino  INT REFERENCES estudante(id_estudante),   -- no QR, definido ao aceitar
  metodo                metodo_transf NOT NULL,
  token                 VARCHAR(64) UNIQUE,
  expira_em             TIMESTAMPTZ,                              -- AJUSTE: validade do QR Code
  status                status_convite NOT NULL DEFAULT 'pendente',
  realizada_por         INT REFERENCES secretaria(id_secretaria), -- AJUSTE: transferência manual
  justificativa         VARCHAR(255),                             -- AJUSTE: transferência manual
  criada_em             TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  concluida_em          TIMESTAMPTZ,
  CHECK (id_estudante_destino IS DISTINCT FROM id_estudante_origem),
  CHECK (metodo <> 'qr' OR token IS NOT NULL),
  CHECK (metodo <> 'email' OR id_estudante_destino IS NOT NULL),
  CHECK (metodo <> 'manual' OR (realizada_por IS NOT NULL AND justificativa IS NOT NULL)),
  CHECK ((status = 'concluida') = (concluida_em IS NOT NULL))
);
-- só um convite pendente por entrega
CREATE UNIQUE INDEX uq_transf_pendente ON transferencia_chave (id_entrega) WHERE status = 'pendente';

-- fotos panorâmicas da sala (RF10). Cada trecho de posse tem duas fotos:
-- abertura ou transferência no início; transferência ou fechamento no fim.
CREATE TABLE foto_sala (
  id_foto           INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_reserva        INT NOT NULL REFERENCES reserva(id_reserva),
  id_estudante      INT NOT NULL REFERENCES estudante(id_estudante),  -- quem registrou
  tipo              tipo_foto NOT NULL,
  id_transferencia  INT REFERENCES transferencia_chave(id_transferencia),
  caminho_arquivo   VARCHAR(255),
  status            status_foto NOT NULL DEFAULT 'pendente_envio',
  enviada_em        TIMESTAMPTZ,
  avaliada_por      INT REFERENCES secretaria(id_secretaria),
  avaliada_em       TIMESTAMPTZ,
  CHECK ((tipo = 'transferencia') = (id_transferencia IS NOT NULL)),
  CHECK (status = 'pendente_envio' OR caminho_arquivo IS NOT NULL)
);
-- Foto recusada: o registro fica como 'recusada' e o aluno envia outra.
CREATE INDEX idx_foto_status  ON foto_sala (status);
CREATE INDEX idx_foto_reserva ON foto_sala (id_reserva);

-- ---------- Punições (RF12) ----------
CREATE TABLE strike (
  id_strike     INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_estudante  INT NOT NULL REFERENCES estudante(id_estudante),
  aplicado_por  INT NOT NULL REFERENCES secretaria(id_secretaria),
  id_reserva    INT REFERENCES reserva(id_reserva),
  id_entrega    INT REFERENCES entrega_chave(id_entrega),
  id_sala       INT REFERENCES sala(id_sala),                -- AJUSTE: sala relacionada
  iniciado_em   TIMESTAMPTZ NOT NULL,
  termina_em    TIMESTAMPTZ NOT NULL,                        -- 6 meses corridos
  motivo        VARCHAR(255) NOT NULL,                       -- justificativa obrigatória
  ativo         BOOLEAN NOT NULL DEFAULT TRUE,
  removido_por  INT REFERENCES secretaria(id_secretaria),    -- AJUSTE: remoção com justificativa
  removido_em   TIMESTAMPTZ,
  motivo_remocao VARCHAR(255),
  CHECK (termina_em > iniciado_em),
  CHECK (ativo OR (removido_por IS NOT NULL AND motivo_remocao IS NOT NULL))
);
CREATE INDEX idx_strike_estudante ON strike (id_estudante, termina_em);

-- 'temporario' = restrição de 6 meses ao atingir 3 strikes ativos;
-- 'permanente' = banimento (3ª restrição ou decisão da secretaria).
CREATE TABLE banimento (
  id_banimento         INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_estudante         INT NOT NULL REFERENCES estudante(id_estudante),
  aplicado_por         INT NOT NULL REFERENCES secretaria(id_secretaria),
  tipo                 tipo_banimento NOT NULL,
  iniciado_em          TIMESTAMPTZ NOT NULL,
  termina_em           TIMESTAMPTZ,
  numero_no_historico  INT NOT NULL,
  motivo               VARCHAR(255),
  ativo                BOOLEAN NOT NULL DEFAULT TRUE,
  encerrado_por        INT REFERENCES secretaria(id_secretaria),  -- AJUSTE: encerramento antecipado
  encerrado_em         TIMESTAMPTZ,
  motivo_encerramento  VARCHAR(255),
  UNIQUE (id_estudante, numero_no_historico),
  CHECK ((tipo = 'permanente' AND termina_em IS NULL)
      OR (tipo = 'temporario' AND termina_em IS NOT NULL AND termina_em > iniciado_em))
);

-- AJUSTE: o bloqueio vem das restrições/banimentos registrados. A restrição é criada
-- no momento do 3º strike ativo, então a secretaria pode encerrá-la antes do prazo.
CREATE VIEW estudante_bloqueado AS
SELECT DISTINCT b.id_estudante
FROM banimento b
WHERE b.ativo AND (b.tipo = 'permanente' OR b.termina_em > now());

-- ---------- AJUSTE: comunicação e rastreabilidade ----------
-- central de notificações do aluno (RF14)
CREATE TABLE notificacao (
  id_notificacao  INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_usuario      INT NOT NULL REFERENCES conta_usuario(id_usuario),
  texto           VARCHAR(400) NOT NULL,
  icone           VARCHAR(20) NOT NULL DEFAULT 'bell',
  chave           VARCHAR(80) UNIQUE,          -- evita duplicar avisos automáticos (lembretes)
  criada_em       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  lida            BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX idx_notificacao_usuario ON notificacao (id_usuario, criada_em DESC);

-- painel de alertas da secretaria (RF07, RF10, RF13, RF21)
CREATE TABLE alerta (
  id_alerta    INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chave        VARCHAR(80) NOT NULL UNIQUE,
  severidade   severidade_alerta NOT NULL,
  texto        VARCHAR(400) NOT NULL,
  id_reserva   INT REFERENCES reserva(id_reserva),
  criado_em    TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status       status_alerta NOT NULL DEFAULT 'pendente',
  tratado_por  INT REFERENCES secretaria(id_secretaria),
  tratado_em   TIMESTAMPTZ,
  CHECK ((status = 'tratado') = (tratado_por IS NOT NULL AND tratado_em IS NOT NULL))
);

-- log das ações da secretaria com autor, data e hora (RNF07)
CREATE TABLE log_acao (
  id_log      INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  id_usuario  INT REFERENCES conta_usuario(id_usuario),
  acao        VARCHAR(80) NOT NULL,
  detalhe     VARCHAR(500),
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_log_data ON log_acao (criado_em DESC);
