// Cria as tabelas (database/schema.sql) e a conta inicial da secretaria.
// Uso: npm run db:criar            -> cria o que ainda não existe
//      npm run db:criar -- --zerar -> APAGA todos os dados e recria do zero
import fs from "node:fs";
import path from "node:path";
import { pool } from "../db.js";
import { config, RAIZ } from "../config.js";
import { hashSenha } from "../auth.js";

const zerar = process.argv.includes("--zerar");
try {
  if (zerar) {
    console.log("Apagando todos os dados (--zerar)...");
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
    fs.rmSync(config.pastaUploads, { recursive: true, force: true });
  }
  const existe = (await pool.query(`SELECT to_regclass('public.conta_usuario') AS t`)).rows[0].t;
  if (!existe) {
    const sql = fs.readFileSync(path.resolve(RAIZ, "../database/schema.sql"), "utf8");
    await pool.query(sql);
    console.log("Tabelas criadas.");
  } else console.log("As tabelas já existem (use --zerar para recriar).");

  const { email, nome, senha } = config.secretaria;
  const ja = (await pool.query(`SELECT 1 FROM conta_usuario WHERE email = $1`, [email])).rows[0];
  if (!ja) {
    if (!senha || senha.length < 8) throw new Error("Defina SECRETARIA_SENHA (mínimo 8 caracteres) no arquivo .env");
    const u = (
      await pool.query(
        `INSERT INTO conta_usuario (email, hash_senha, perfil, email_confirmado) VALUES ($1, $2, 'secretary', true) RETURNING id_usuario`,
        [email, await hashSenha(senha)],
      )
    ).rows[0];
    await pool.query(`INSERT INTO secretaria (id_usuario, nome_completo) VALUES ($1, $2)`, [u.id_usuario, nome]);
    console.log(`Conta da secretaria criada: ${email}`);
  } else console.log(`Conta da secretaria já existe: ${email}`);
} catch (e) {
  console.error("Erro:", e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
