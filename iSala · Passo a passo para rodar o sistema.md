# iSala · Passo a passo para rodar o sistema

Guia de instalação e uso para o grupo Petrezos (Lucilêda Neta, Stephenson Branco e Yann Kevin).

## O que cada coisa é

- **Node.js** é o programa que executa o back-end (a "parte servidor" do sistema). Ele já vem com o **npm**, que baixa as bibliotecas de que o projeto precisa.
- **PostgreSQL** é o banco de dados, onde ficam usuários, salas, solicitações e fotos.
- **Terminal** é a janela de comandos, onde você digita as instruções abaixo.

Você instala os dois programas uma única vez. Depois, no dia a dia, só liga o servidor.

## Parte 1: instalar os programas (uma vez só)

### 1. Instalar o Node.js

1. Acesse **nodejs.org** e baixe a versão marcada como **LTS**. Precisa ser a 20 ou mais nova.
2. Execute o instalador e clique em "Next" até o fim, sem mudar nada.
3. Para conferir, abra o terminal. No Windows, aperte a tecla Windows, digite `cmd` e dê Enter. Depois digite:

```
node -v
npm -v
```

Devem aparecer dois números de versão, por exemplo `v22.11.0` e `10.9.0`. Se aparecer "não é reconhecido como comando", feche o terminal e abra de novo. Se persistir, reinicie o computador.

### 2. Instalar o PostgreSQL

1. Acesse **postgresql.org/download**, escolha seu sistema e baixe o instalador. Pode ser a versão 14 ou mais nova.
2. Durante a instalação, deixe tudo como está, com uma exceção: quando pedir uma **senha para o usuário `postgres`**, escolha uma e **anote**. Você vai usá-la daqui a pouco. Prefira só letras e números, sem símbolos como `@ : / # %`.
3. Mantenha a porta padrão `5432`. Se o instalador oferecer o "Stack Builder" no final, pode fechar.
4. O instalador já inclui o **pgAdmin**, um programa com interface gráfica para o banco.

### 3. Criar o banco `isala`

1. Abra o **pgAdmin** pelo menu Iniciar e digite a senha que você criou.
2. À esquerda, clique em *Servers* > *PostgreSQL*, depois com o botão direito em **Databases** > **Create** > **Database**.
3. Em "Database", escreva `isala` (minúsculo) e clique em **Save**.

## Parte 2: preparar o projeto (uma vez só)

### 4. Abrir o terminal na pasta do back-end

1. Descompacte o zip. Você terá uma pasta `isala` com `backend`, `frontend` e `database` dentro.
2. Entre na pasta **`backend`** pelo Explorador de Arquivos.
3. Clique na barra de endereço, apague o texto, digite `cmd` e dê Enter. Abre um terminal já dentro dessa pasta.

Se preferir, abra a pasta `isala` no VS Code e use o menu *Terminal* > *Novo Terminal*. Depois digite `cd backend`.

### 5. Criar o arquivo de configuração `.env`

No terminal, digite:

```
copy .env.example .env
```

No Mac ou Linux, use `cp .env.example .env`.

Agora abra o arquivo `.env` no Bloco de Notas ou no VS Code. Se ele não aparecer no Explorador, ative "Extensões de nomes de arquivos" no menu *Exibir*. Altere só duas linhas:

```
DATABASE_URL=postgres://postgres:SUA_SENHA_DO_POSTGRES@localhost:5432/isala
SECRETARIA_SENHA=uma-senha-forte-aqui
```

- Na primeira, troque `SUA_SENHA_DO_POSTGRES` pela senha do passo 2. Se ela tiver símbolos como `@` ou `#`, o sistema não consegue ler. Nesse caso, troque a senha do Postgres por uma só com letras e números.
- Na segunda, escolha a senha que a **secretaria** vai usar para entrar no sistema. Precisa ter pelo menos 8 caracteres.

Salve e feche. Deixe o resto como está.

### 6. Instalar as bibliotecas

No terminal (ainda na pasta `backend`):

```
npm install
```

Isso baixa as bibliotecas e precisa de internet. Leva de alguns segundos a um minuto. Avisos amarelos (`warn`) não são problema.

### 7. Criar as tabelas do banco

```
npm run db:criar
```

Se der certo, aparece:

```
Tabelas criadas.
Conta da secretaria criada: secretaria@ic.ufal.br
```

## Parte 3: usar o sistema

### 8. Ligar o servidor

```
npm start
```

Deve aparecer `[iSala] Servidor em http://localhost:3000`.

**Deixe essa janela aberta.** Fechar a janela desliga o sistema. Para desligar de propósito, aperte `Ctrl + C`.

### 9. Abrir no navegador

Acesse **http://localhost:3000**.

- **Secretaria:** entre com `secretaria@ic.ufal.br` e a senha que você pôs em `SECRETARIA_SENHA`.
- **Aluno:** clique em *Criar conta institucional*. Use qualquer e-mail que termine em `@ic.ufal.br` (pode ser inventado, como `teste@ic.ufal.br`), uma matrícula só com números e uma foto JPG ou PNG.

### 10. Primeiros passos

1. Entre como secretaria e vá em **Salas** > **Adicionar sala** para cadastrar as salas. O sistema começa vazio.
2. Crie a conta de aluno. Como não há servidor de e-mail configurado, a tela de confirmação mostra o botão **Abrir link de confirmação**. Clique nele para ativar a conta. O conteúdo do e-mail também aparece no terminal onde o servidor está rodando.
3. Para testar aluno e secretaria ao mesmo tempo, use dois navegadores diferentes, ou uma janela normal e uma anônima.

## Nos outros dias

Não precisa repetir nada acima. Basta:

1. Abrir o terminal na pasta `backend`.
2. Digitar `npm start`.
3. Acessar `http://localhost:3000`.

O PostgreSQL liga sozinho com o computador.

## Se algo der errado

| Mensagem ou sintoma | O que fazer |
| --- | --- |
| `'node' não é reconhecido` ou `'npm' não é reconhecido` | O Node não foi instalado ou o terminal estava aberto antes da instalação. Feche, abra de novo ou reinicie o PC. |
| `password authentication failed` | A senha em `DATABASE_URL` não é a que você criou no PostgreSQL. |
| `database "isala" does not exist` | Falta o passo 3. Crie o banco `isala` no pgAdmin. |
| `ECONNREFUSED` ou "Não foi possível usar o banco" | O PostgreSQL não está ligado. Abra *Serviços* do Windows, procure `postgresql` e clique em Iniciar. Confira também a porta no `.env`. |
| `EADDRINUSE` (porta em uso) | Outro programa usa a porta 3000. No `.env`, mude para `PORT=3001` e também `APP_URL=http://localhost:3001`. |
| `Defina SECRETARIA_SENHA` | A senha da secretaria no `.env` está vazia ou com menos de 8 caracteres. |
| Quer apagar tudo e recomeçar | Pare o servidor e rode `npm run db:criar -- --zerar`. **Isso apaga todos os dados.** |

## Testar pelo celular (opcional)

1. Deixe o computador e o celular na mesma rede Wi-Fi.
2. Descubra o IP do computador: no terminal, digite `ipconfig` e procure "Endereço IPv4", algo como `192.168.0.10`.
3. No celular, abra `http://192.168.0.10:3000`. Se não abrir, o Firewall do Windows pode estar bloqueando e é preciso permitir o Node.js.
4. O navegador só libera a câmera ao vivo em `localhost` ou HTTPS. Pelo IP, use o botão **Enviar arquivo** para as fotos, que abre a câmera nativa do celular. Para a transferência por QR Code, digite o código de 8 letras mostrado abaixo do QR.

Se aparecer qualquer erro que não esteja na tabela, copie a mensagem inteira do terminal e envie para quem mantém o projeto, para indicar o que ajustar.
