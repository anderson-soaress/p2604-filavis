// Ensaio de desempenho do RNF004 (CT22 e CT23). NÃO roda na CI: o hardware dos runners varia.
// Executar no ambiente de referência, contra um banco cujo nome contenha "perf" (ele é APAGADO):
//   DATABASE_URL=postgresql://.../filavis_perf node scripts/desempenho.js
// Saída: tabela no console e relatório JSON em ../data/desempenho/resultado-desempenho.json
const path = require("path");
const fs = require("fs");
const os = require("os");
require("dotenv").config({ path: path.join(__dirname, "../../.env") });

const url = process.env.DATABASE_URL || "";
const nomeBanco = url ? new URL(url).pathname.replace(/^\//, "") : "";
if (!/perf/i.test(nomeBanco)) {
  console.error(`Recusando rodar no banco "${nomeBanco}": o nome precisa conter "perf" (os dados são apagados).`);
  process.exit(1);
}
process.env.NODE_ENV = "test"; // silencia o log por requisição durante o ensaio

const request = require("supertest");
const app = require("../src/app");
const prisma = require("../src/db");
const { semear } = require("../prisma/seed");
const { gerar } = require("./gerarDadosDesempenho");

const percentil = (valores, p) => {
  const ordenados = [...valores].sort((a, b) => a - b);
  return ordenados[Math.min(ordenados.length - 1, Math.ceil((p / 100) * ordenados.length) - 1)];
};
const ms = inicio => Number(process.hrtime.bigint() - inicio) / 1e6;

async function medirConsultas(agente, consultas) {
  const tempos = [];
  for (const query of consultas) {
    const inicio = process.hrtime.bigint();
    const resposta = await agente.get("/api/dashboard").query(query);
    tempos.push(ms(inicio));
    if (resposta.status !== 200) throw new Error(`consulta ${JSON.stringify(query)} → ${resposta.status}`);
  }
  return {
    requisicoes: tempos.length,
    p50_ms: Number(percentil(tempos, 50).toFixed(1)),
    p95_ms: Number(percentil(tempos, 95).toFixed(1)),
    max_ms: Number(Math.max(...tempos).toFixed(1))
  };
}

(async () => {
  const pasta = path.join(__dirname, "../../data/desempenho");
  const arquivos = gerar(10, 10000, pasta);
  await semear(prisma);
  await prisma.sugestaoEncaixe.deleteMany();
  await prisma.indicador.deleteMany();
  await prisma.registro.deleteMany();

  const agente = request.agent(app);
  await agente.post("/api/auth/login").send({ email: "regulacao@filavis.local", senha: "Regula123!" }).expect(200);

  const importacoes = [];
  for (const [i, arquivo] of arquivos.entries()) {
    const inicio = process.hrtime.bigint();
    const resposta = await agente.post("/api/importacoes").attach("arquivo", arquivo);
    const tempo = ms(inicio);
    if (resposta.status !== 201) throw new Error(`lote ${i + 1}: HTTP ${resposta.status} ${JSON.stringify(resposta.body).slice(0, 300)}`);
    importacoes.push({ lote: i + 1, linhas: resposta.body.quantidade, acumulado: (i + 1) * resposta.body.quantidade, segundos: Number((tempo / 1000).toFixed(2)) });
    console.log(`lote ${i + 1}: ${resposta.body.quantidade} linhas em ${(tempo / 1000).toFixed(2)} s`);
  }

  // CT23: 30 consultas consecutivas com filtros variados sobre 100.000 registros.
  const especialidades = ["Cardiologia", "Ortopedia", "Dermatologia", "Neurologia", "Oftalmologia", "Endocrinologia"];
  const unidades = ["UBS Centro", "UBS Norte", "UBS Sul", "UBS Leste", "Policlínica Oeste"];
  const basicas = Array.from({ length: 30 }, (_, i) => [
    {},
    { especialidade: especialidades[i % 6] },
    { unidade: unidades[i % 5] },
    { competenciaDe: "2026-03", competenciaAte: "2026-08" },
    { especialidade: especialidades[i % 6], unidade: unidades[i % 5], competenciaDe: "2026-01", competenciaAte: "2026-10" }
  ][i % 5]);
  const condicionais = Array.from({ length: 30 }, (_, i) => [
    { sala: "S0" + ((i % 4) + 1) },
    { horarioDe: "08:00", horarioAte: "12:00" },
    { especialidade: especialidades[i % 6], sala: "S02" }
  ][i % 3]);

  const consultaBasica = await medirConsultas(agente, basicas);
  const consultaCondicional = await medirConsultas(agente, condicionais);
  const totalRegistros = await prisma.registro.count();

  const resultado = {
    data: new Date().toISOString(),
    ambiente: {
      cpu: os.cpus()[0]?.model, nucleos: os.cpus().length, ramGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
      so: `${os.type()} ${os.release()}`, node: process.version, banco: "PostgreSQL 16 (container Docker local)"
    },
    totalRegistros,
    CT22: { meta_s: 15, segundos: importacoes[0].segundos, aprovado: importacoes[0].segundos <= 15 },
    importacaoDoDecimoLote: { acumulado: importacoes[9].acumulado, segundos: importacoes[9].segundos },
    CT23: { meta_p95_ms: 2000, ...consultaBasica, aprovado: consultaBasica.p95_ms <= 2000 },
    CT23_filtrosCondicionais: { meta_p95_ms: 2000, ...consultaCondicional, aprovado: consultaCondicional.p95_ms <= 2000 },
    importacoes
  };
  fs.writeFileSync(path.join(pasta, "resultado-desempenho.json"), JSON.stringify(resultado, null, 2));
  console.table({ CT22: resultado.CT22, CT23: resultado.CT23, CT23_condicionais: resultado.CT23_filtrosCondicionais });
  console.log(JSON.stringify(resultado.ambiente));
  await prisma.$disconnect();
})().catch(async erro => {
  console.error(erro);
  await prisma.$disconnect();
  process.exit(1);
});
