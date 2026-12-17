// Roda o Supabase CLI contra o banco de teste ou de produção pela connection
// string do session pooler (--remote=<url>), sem `supabase link` nem login.
// A senha vem do .env da raiz (SUPABASE_TEST_SENHA / SUPABASE_PROD_SENHA).
//
//   npm run db -- teste migration list
//   npm run db -- teste db push --dry-run
//   npm run db -- teste db push
//   npm run db -- producao db push --confirmo-producao
//
// Ver docs/guides/BANCO_DE_TESTE.md.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const BANCOS = {
  teste: { ref: 'eqzqkztgzcngnxmihdom', host: 'aws-1-us-east-2.pooler.supabase.com', varSenha: 'SUPABASE_TEST_SENHA' },
  producao: { ref: 'jqxeqmeikqclmmongclj', host: 'aws-0-sa-east-1.pooler.supabase.com', varSenha: 'SUPABASE_PROD_SENHA' },
};

const [alvo, ...resto] = process.argv.slice(2);
const banco = BANCOS[alvo];
if (!banco || !resto.length) {
  console.error('Uso: npm run db -- <teste|producao> <comando do supabase CLI...>');
  process.exit(2);
}

const senha = process.env[banco.varSenha];
if (!senha) {
  console.error(`Falta ${banco.varSenha} no .env da raiz (senha do Postgres do projeto ${banco.ref}).`);
  process.exit(2);
}

// Em produção, o que grava exige --confirmo-producao (dry-run e list não).
const confirmou = resto.includes('--confirmo-producao');
const args = resto.filter((a) => a !== '--confirmo-producao');
const grava = (args[0] === 'db' && args[1] === 'push' && !args.includes('--dry-run')) || (args[0] === 'migration' && args[1] === 'repair');
if (alvo === 'producao' && grava && !confirmou) {
  console.error('Isto grava no banco de PRODUÇÃO. Rode antes com --dry-run e repita com --confirmo-producao.');
  process.exit(2);
}

// Session pooler (5432): o transaction pooler (6543) quebra as migrations.
const url = `postgresql://postgres.${banco.ref}:${encodeURIComponent(senha)}@${banco.host}:5432/postgres`;
console.error(`→ Supabase CLI no banco de ${alvo.toUpperCase()} (${banco.ref})`);

const cli = createRequire(import.meta.url).resolve('supabase/dist/supabase.js');
const r = spawnSync(process.execPath, [cli, ...args, `--remote=${url}`], { stdio: 'inherit' });
process.exit(r.status ?? 1);
