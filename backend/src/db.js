// Acesso ao PostgreSQL
import pg from "pg";
import { config } from "./config.js";

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
pool.on("error", (e) => console.error("[db] erro na conexão ociosa:", e.message));

// Executa várias consultas como uma única transação. "c" é o cliente da transação.
export async function transacao(fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// Atalhos: todas as linhas / primeira linha
export const linhas = async (c, sql, p) => (await c.query(sql, p)).rows;
export const linha = async (c, sql, p) => (await c.query(sql, p)).rows[0];

// Converte data ("AAAA-MM-DD") + hora ("HH:MM") locais em timestamptz, no fuso do app
export const SQL_TS = (d, h) => `((${d})::date + (${h})::time) AT TIME ZONE '${config.fuso.replace(/'/g, "")}'`;
// Data, hora e instante (ms) de um timestamptz para o front-end
export const SQL_DATA = (c) => `to_char(${c} AT TIME ZONE '${config.fuso.replace(/'/g, "")}', 'YYYY-MM-DD')`;
export const SQL_HORA = (c) => `to_char(${c} AT TIME ZONE '${config.fuso.replace(/'/g, "")}', 'HH24:MI')`;
export const SQL_MS = (c) => `(floor(extract(epoch from ${c}) * 1000))::float8`;
