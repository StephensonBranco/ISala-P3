# iSala

Aplicação web para reserva de salas e controle (comodato) das chaves do bloco do
Instituto de Computação da UFAL, com aprovação pela secretaria, fotos de abertura e
fechamento, transferência de posse, strikes, restrições e banimentos.

Grupo **Petrezos**: Lucilêda Neta, Stephenson Branco e Yann Kevin.

## Arquitetura

| Parte | Tecnologia | Pasta |
| --- | --- | --- |
| Front-end | HTML, CSS e JavaScript puro (sem framework) | `frontend/` |
| Back-end (API REST) | Node.js 20+ com módulos nativos (`http`, `crypto`) e o driver `pg` | `backend/` |
| Banco de dados | PostgreSQL 14+ | `database/schema.sql` |

O servidor Node entrega o front-end e a API no mesmo endereço (`/` e `/api/...`),
então não é preciso configurar CORS.

## Como rodar (máquina local)

### 1. Pré-requisitos

- [Node.js](https://nodejs.org) 20 ou mais recente
- [PostgreSQL](https://www.postgresql.org/download/) 14 ou mais recente

### 2. Banco de dados

Crie um banco vazio chamado `isala` (pelo pgAdmin ou pelo terminal):

    createdb -U postgres isala

### 3. Configuração

    cd backend
    cp .env.example .env        (no Windows: copy .env.example .env)

Abra o `.env` e ajuste:

- `DATABASE_URL`: usuário, senha e porta do seu PostgreSQL, como em `postgres://postgres:SUA_SENHA@localhost:5432/isala`
- `SECRETARIA_SENHA`: senha da conta inicial da secretaria (mínimo de 8 caracteres)

### 4. Instalação e criação das tabelas

    npm install
    npm run db:criar

O segundo comando executa `database/schema.sql` e cria a conta da secretaria definida no `.env`.

### 5. Iniciar

    npm start

Acesse <http://localhost:3000>. Para recarregar o servidor automaticamente durante o
desenvolvimento, use `npm run dev`.

### Comandos úteis

| Comando | O que faz |
| --- | --- |
| `npm run db:criar` | Cria as tabelas (se ainda não existirem) e a conta da secretaria |
| `npm run db:criar -- --zerar` | **Apaga todos os dados** e recria o banco do zero |
| `npm run secretaria -- "Nome" email@ic.ufal.br senha` | Cria outra conta de secretaria |
| `npm test` | Teste automático de toda a API (rode num banco de teste zerado, com o servidor ligado) |

## E-mails (confirmação de conta e recuperação de senha)

- **Sem servidor de e-mail** (padrão, `SMTP_HOST` vazio): o conteúdo do e-mail aparece no
  terminal do servidor e em `backend/logs/emails.log`. Na tela de confirmação aparece um
  botão para abrir o link, para facilitar os testes.
- **Com servidor de e-mail**: preencha `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e
  `SMTP_FROM` no `.env`. Os links passam a ser enviados de verdade e o botão de teste some.
  O pacote `nodemailer` é instalado junto pelo `npm install`.

## Câmera no celular

O navegador só libera a câmera em `localhost` ou em HTTPS. Ao abrir o sistema pelo celular
usando o IP do computador (por exemplo `http://192.168.0.10:3000`), a câmera ao vivo não
abre, mas o botão **Enviar arquivo** usa a câmera nativa do celular normalmente. O mesmo
vale para a leitura do QR Code: dá para digitar o código de 8 caracteres exibido abaixo dele.

## Segurança e privacidade

- Senhas guardadas com hash **scrypt** com sal, equivalente ao bcrypt/Argon2 (RNF04). O
  algoritmo vem do próprio Node.js, então não depende de compilação nativa no Windows.
- Sessão em cookie `HttpOnly` que expira em 24h. O banco guarda só o hash do token.
- Links de confirmação e de redefinição valem 1 hora e são de uso único. Redefinir a senha
  encerra todas as sessões abertas.
- Limite de tentativas por IP no login, no cadastro e na recuperação de senha.
- Fotos das salas e justificativas só chegam a quem as registrou e à secretaria (RF10,
  RF11, RNF02). As fotos são servidas por uma rota com verificação de permissão, nunca
  como arquivo público.
- Fotos aceitas somente em JPG/PNG de até 10 MB, com conferência do conteúdo do arquivo
  (RNF10). As fotos das salas são apagadas 6 meses após a devolução (RNF06).
- Todas as ações da secretaria ficam registradas com autor, data e hora (RNF07).

## Tarefas automáticas (a cada minuto)

- Alerta quando a retirada ou a devolução não é registrada em até 2h após o horário combinado (RF07)
- Lembretes da foto de abertura a cada 5 min e alerta crítico após 6 lembretes (RF10)
- Expiração de pedidos não avaliados e de chaves não retiradas até o fim do horário
- Limpeza de sessões vencidas e de fotos antigas

## Estrutura

    frontend/
      index.html, css/styles.css, img/logo.svg
      js/app.js        núcleo: comunicação com a API, regras de exibição, login e telas do aluno
      js/extras.js     calendário semanal e portal da secretaria
      js/sessao.js     sessão da chave, fotos, transferência, conta e avisos
    backend/
      src/server.js    servidor HTTP (API + arquivos do front-end)
      src/http.js      roteador mínimo, leitura de JSON, cookies e erros
      src/auth.js      senhas, sessões e controle de acesso por perfil
      src/regras.js    regras de negócio (conflitos, bloqueios, strikes)
      src/prazos.js    verificação periódica de prazos
      src/arquivos.js  fotos e e-mail
      src/rotas/       rotas da API (auth, estado, solicitações, gestão)
      src/scripts/     criação do banco e de contas da secretaria
      testes/          teste automático da API
    database/
      schema.sql       modelo físico (PostgreSQL)
      AJUSTES.md       mudanças em relação ao modelo físico original

## Principais rotas da API

| Método e rota | Perfil | Função |
| --- | --- | --- |
| `POST /api/auth/cadastro` · `/confirmar` · `/reenviar` | público | Cadastro com confirmação por e-mail (RF01, RF17) |
| `POST /api/auth/login` · `/logout` | público | Acesso (RF02) |
| `POST /api/auth/esqueci` · `/redefinir` | público | Recuperação de senha (RF16) |
| `GET /api/estado` | logado | Dados para as telas, filtrados pelo perfil |
| `POST /api/solicitacoes` | aluno | Reserva antecipada ou empréstimo imediato (RF04, RF05) |
| `POST /api/solicitacoes/:id/aprovar` · `/recusar` · `/cancelar` | secretaria/aluno | Avaliação e cancelamento (RF13, RF15) |
| `POST /api/solicitacoes/:id/retirada` | secretaria | Entrega da chave (RF19) |
| `POST /api/solicitacoes/:id/foto-abertura` · `/devolver` | aluno | Fotos de abertura e fechamento (RF10) |
| `POST /api/solicitacoes/:id/devolucao/confirmar` · `/recusar` | secretaria | Devolução (RF19) |
| `POST /api/solicitacoes/:id/transferencia` · `/responder` | aluno | Troca de posse por QR Code ou e-mail (RF09) |
| `POST /api/solicitacoes/:id/transferencia-manual` | secretaria | Transferência pela secretaria (RF06) |
| `POST/PUT/DELETE /api/salas` | secretaria | Cadastro de salas (RF03) |
| `POST /api/usuarios/:id/strikes` · `/restricao/encerrar` · `/banimento` | secretaria | Penalidades (RF12) |
| `POST /api/alertas/:id/tratar` | secretaria | Painel de alertas (RF21) |
| `GET /api/fotos/:id` | dono ou secretaria | Foto da sala com controle de acesso |
