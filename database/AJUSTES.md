# Ajustes no modelo físico

O `schema.sql` mantém a estrutura do modelo físico do grupo (tabelas, nomes e chaves).
As mudanças abaixo foram necessárias para cumprir os requisitos e devem ser refletidas no
diagrama (PDF do modelo físico).

## Tipos (ENUM)

| Tipo | Mudança | Motivo |
| --- | --- | --- |
| `tipo_foto` | + `fechamento` | Foto panorâmica de devolução (RF10) |
| `metodo_transf` | + `manual` | Transferência de posse feita pela secretaria (RF06) |
| `tipo_token` | novo (`confirmacao`, `redefinicao`) | Links enviados por e-mail (RF16, RF17) |
| `severidade_alerta` | novo (`critico`, `atencao`, `info`) | Painel de alertas (RF21) |
| `status_alerta` | novo (`pendente`, `tratado`) | Painel de alertas (RF21) |

## Colunas novas ou alteradas

| Tabela | Coluna | Motivo |
| --- | --- | --- |
| `conta_usuario` | `email_confirmado`, `criado_em` | Confirmação por e-mail, duplo opt-in (RF01) |
| `estudante` | `foto_perfil` | Foto de perfil (RF01, RF22) |
| `sala` | código único **apenas entre salas ativas** (índice parcial) | Permite recadastrar o código de uma sala removida |
| `reserva` | `finalidade` passa a ser a categoria pública (até 60 caracteres) | Exibida no status da sala (RF08) |
| `reserva` | + `justificativa` (obrigatória) | Motivo detalhado, visível só ao aluno e à secretaria (RF11) |
| `reserva` | + `observacao_secretaria` | Motivo de recusa ou cancelamento |
| `reserva` | restrição `EXCLUDE` vale só para `approved` | RF15: impede duas reservas **aprovadas** no mesmo horário. Pendentes podem disputar o horário, e a secretaria é avisada ao aprovar |
| `historico_reserva` | `alterado_por` pode ser NULL | Mudanças automáticas do sistema (expiração por prazo) |
| `entrega_chave` | `id_estudante` = responsável **atual** | Atualizado a cada transferência de posse |
| `entrega_chave` | índice `uq_sessao_ativa_aluno` considera também `devolucao_pendente` | Aluno com devolução não confirmada não recebe outra chave |
| `transferencia_chave` | + `expira_em`, `realizada_por`, `justificativa` | Validade do QR Code e transferência manual |
| `strike` | + `id_sala`, `removido_por`, `removido_em`, `motivo_remocao`; `motivo` obrigatório | Inclusão e remoção com justificativa (RF12) |
| `banimento` | + `encerrado_por`, `encerrado_em`, `motivo_encerramento` | Encerramento antecipado de restrição ou revogação de banimento |

No `banimento`, o tipo `temporario` representa a **restrição de 6 meses** (3 strikes ativos)
e o tipo `permanente` representa o **banimento** (3ª restrição ou decisão da secretaria).

## Tabelas novas

| Tabela | Requisito |
| --- | --- |
| `token_email` | Links de confirmação (1h) e de redefinição de senha (RF16, RF17). Guarda só o hash do token |
| `sessao` | Sessões de login com expiração de 24h (RNF04) |
| `notificacao` | Central de notificações do aluno (RF14) |
| `alerta` | Painel de alertas com status pendente/tratado (RF07, RF10, RF13, RF21) |
| `log_acao` | Registro das ações da secretaria com autor, data e hora (RNF07) |

## Visão `estudante_bloqueado`

Passa a considerar apenas restrições e banimentos registrados em `banimento`. A restrição é
criada no momento do 3º strike ativo, o que permite à secretaria encerrá-la antes do prazo.
