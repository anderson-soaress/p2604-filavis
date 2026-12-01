// Gera lotes sintéticos determinísticos para o RNF004 (DT-13):
//   DS-P10k  = 1 lote de 10.000 linhas (CT22)
//   DS-P100k = 10 lotes de 10.000 linhas, ids disjuntos (100.000 registros acumulados, CT23)
// Uso: node scripts/gerarDadosDesempenho.js [lotes=10] [linhas=10000] [pasta=../data/desempenho]
// Os arquivos gerados não são versionados (.gitignore); o gerador é.
const fs = require("fs");
const path = require("path");

const ESPECIALIDADES = ["Cardiologia", "Ortopedia", "Dermatologia", "Neurologia", "Oftalmologia", "Endocrinologia"];
const UNIDADES = ["UBS Centro", "UBS Norte", "UBS Sul", "UBS Leste", "Policlínica Oeste"];
const COMPETENCIAS = Array.from({ length: 10 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
const SALAS = ["S01", "S02", "S03", "S04"];
const CABECALHO = "id_registro,especialidade,unidade,data_solicitacao,status,competencia,vagas_ofertadas_periodo,data_agendada,data_atendimento,funcionario,sala,horario_agendado";

// PRNG determinístico (mulberry32): mesma semente, mesmo arquivo.
function prng(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const iso = data => data.toISOString().slice(0, 10);
const somarDias = (data, dias) => new Date(data.getTime() + dias * 86400000);

// RN12: oferta única por especialidade + unidade + competência (igual em todos os lotes).
function oferta(esp, uni, comp) {
  const chave = `${esp}|${uni}|${comp}`;
  let h = 0;
  for (const c of chave) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 20 + (h % 41);
}

function gerarLote(numeroLote, linhas) {
  const aleatorio = prng(2604 + numeroLote);
  const escolher = lista => lista[Math.floor(aleatorio() * lista.length)];
  const saida = [CABECALHO];
  for (let i = 0; i < linhas; i++) {
    const id = String(numeroLote * 1000000 + i + 1).padStart(8, "0");
    const esp = escolher(ESPECIALIDADES);
    const uni = escolher(UNIDADES);
    const comp = escolher(COMPETENCIAS);
    const inicioMes = new Date(`${comp}-01T00:00:00.000Z`);
    const solicitacao = somarDias(inicioMes, -Math.floor(aleatorio() * 60));
    const sorte = aleatorio();
    const status = sorte < 0.3 ? "aguardando" : sorte < 0.45 ? "agendado" : sorte < 0.8 ? "atendido" : sorte < 0.9 ? "faltou" : "cancelado";
    let agendada = "", atendimento = "", sala = "", horario = "";
    if (status !== "aguardando") {
      const data = somarDias(solicitacao, 5 + Math.floor(aleatorio() * 50));
      agendada = iso(data);
      sala = escolher(SALAS);
      horario = `${String(7 + Math.floor(aleatorio() * 11)).padStart(2, "0")}:${aleatorio() < 0.5 ? "00" : "30"}`;
      if (status === "atendido") atendimento = agendada;
    }
    saida.push([id, esp, uni, iso(solicitacao), status, comp, oferta(esp, uni, comp), agendada, atendimento, "", sala, horario].join(","));
  }
  return saida.join("\n") + "\n";
}

function gerar(lotes = 10, linhas = 10000, pasta = path.join(__dirname, "../../data/desempenho")) {
  fs.mkdirSync(pasta, { recursive: true });
  const arquivos = [];
  for (let k = 1; k <= lotes; k++) {
    const arquivo = path.join(pasta, `ds-p-lote-${String(k).padStart(2, "0")}.csv`);
    fs.writeFileSync(arquivo, gerarLote(k, linhas));
    arquivos.push(arquivo);
  }
  return arquivos;
}

if (require.main === module) {
  const [lotes = 10, linhas = 10000, pasta] = process.argv.slice(2);
  const arquivos = gerar(Number(lotes), Number(linhas), pasta && path.resolve(pasta));
  console.log(`${arquivos.length} lotes gerados:`, arquivos.map(a => path.basename(a)).join(", "));
}

module.exports = { gerar, gerarLote, CABECALHO };
