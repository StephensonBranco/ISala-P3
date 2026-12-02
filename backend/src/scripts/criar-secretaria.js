// Cria outra conta de secretaria.
// Uso: npm run secretaria -- "Nome Completo" email@ic.ufal.br senha
import { pool } from "../db.js";
import { hashSenha } from "../auth.js";

const [nome, email, senha] = process.argv.slice(2);
try {
  if (!nome || !/^[^\s@]+@ic\.ufal\.br$/i.test(email || "") || !senha || senha.length < 8)
    throw new Error('Uso: npm run secretaria -- "Nome Completo" email@ic.ufal.br senha (mínimo 8 caracteres)');
  const u = (
    await pool.query(
      `INSERT INTO conta_usuario (email, hash_senha, perfil, email_confirmado) VALUES ($1, $2, 'secretary', true) RETURNING id_usuario`,
      [email.toLowerCase(), await hashSenha(senha)],
    )
  ).rows[0];
  await pool.query(`INSERT INTO secretaria (id_usuario, nome_completo) VALUES ($1, $2)`, [u.id_usuario, nome]);
  console.log(`Conta da secretaria criada: ${email.toLowerCase()}`);
} catch (e) {
  console.error("Erro:", e.code === "23505" ? "já existe uma conta com esse e-mail." : e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
