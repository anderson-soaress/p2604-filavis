// UC-02 / RF003–RF004: consulta do dashboard (extraída de app.js, DT-10).
//
// Dois caminhos, ambos sem recalcular nada no banco:
//  - filtros básicos (especialidade, unidade, período por competência): lê os
//    agregados gravados na importação (ADR-02(b)) e os combina por média ponderada;
//  - filtros condicionais (profissional, sala, horário — RF004.2): esses campos
//    só existem nos registros, então o recorte é calculado em memória sobre os
//    registros filtrados, com a mesma calculadora e a mesma data de referência.
const { calcularIndicadores, combinarIndicadores, estimarEspera } = require("./calculadoraIndicadores");
const { competenciaValida, horarioValido } = require("./validadorCSV");

class FiltroInvalido extends Error {}

const texto = valor => (valor === undefined || valor === null || String(valor).trim() === "" ? undefined : String(valor).trim());

/** Valida e normaliza a query string. Lança FiltroInvalido (→ HTTP 400). */
function normalizarFiltros(query = {}) {
  const filtros = {
    especialidade: texto(query.especialidade),
    unidade: texto(query.unidade),
    competenciaDe: texto(query.competenciaDe ?? query.competencia),
    competenciaAte: texto(query.competenciaAte ?? query.competencia),
    profissional: texto(query.profissional),
    sala: texto(query.sala),
    horarioDe: texto(query.horarioDe),
    horarioAte: texto(query.horarioAte)
  };
  for (const campo of ["competenciaDe", "competenciaAte"]) {
    if (filtros[campo] && !competenciaValida(filtros[campo])) throw new FiltroInvalido(`${campo} deve usar AAAA-MM.`);
  }
  for (const campo of ["horarioDe", "horarioAte"]) {
    if (filtros[campo] && !horarioValido(filtros[campo])) throw new FiltroInvalido(`${campo} deve usar HH:MM.`);
  }
  if (filtros.competenciaDe && filtros.competenciaAte && filtros.competenciaDe > filtros.competenciaAte) {
    throw new FiltroInvalido("competenciaDe deve ser anterior ou igual a competenciaAte.");
  }
  return filtros;
}

const usaFiltroCondicional = f => Boolean(f.profissional || f.sala || f.horarioDe || f.horarioAte);

function intervaloCompetencia(f) {
  if (!f.competenciaDe && !f.competenciaAte) return undefined;
  return { ...(f.competenciaDe && { gte: f.competenciaDe }), ...(f.competenciaAte && { lte: f.competenciaAte }) };
}

function whereBasico(f) {
  return {
    ...(f.especialidade && { especialidade: f.especialidade }),
    ...(f.unidade && { unidade: f.unidade }),
    ...(intervaloCompetencia(f) && { competencia: intervaloCompetencia(f) })
  };
}

function whereRegistros(f) {
  // HH:MM com zero à esquerda: a ordem do texto é a ordem do horário.
  const horario = f.horarioDe || f.horarioAte
    ? { horarioAgendado: { ...(f.horarioDe && { gte: f.horarioDe }), ...(f.horarioAte && { lte: f.horarioAte }) } }
    : {};
  return {
    ...whereBasico(f),
    ...(f.profissional && { funcionario: f.profissional }),
    ...(f.sala && { sala: f.sala }),
    ...horario
  };
}

function comEstimativa(item, dataReferencia, hoje) {
  return { ...item, esperaEstimada: dataReferencia ? estimarEspera(item.esperaReferencia, dataReferencia, hoje) : null };
}

function agruparPor(linhas, campo, dataReferencia, hoje) {
  const grupos = new Map();
  linhas.forEach(linha => {
    if (!grupos.has(linha[campo])) grupos.set(linha[campo], []);
    grupos.get(linha[campo]).push(linha);
  });
  return [...grupos.entries()]
    .map(([chave, itens]) => comEstimativa({ [campo]: chave, ...combinarIndicadores(itens) }, dataReferencia, hoje))
    // Maior espera primeiro: o gargalo aparece no topo (OBJ01). "Não calculável" vai ao fim.
    .sort((a, b) => (b.esperaReferencia ?? -1) - (a.esperaReferencia ?? -1) || String(a[campo]).localeCompare(String(b[campo])));
}

async function dataReferenciaAtual(prisma) {
  const ultimo = await prisma.indicador.findFirst({ orderBy: { dataReferencia: "desc" }, select: { dataReferencia: true } });
  return ultimo?.dataReferencia ?? null;
}

/**
 * @returns { dataReferencia, consultadoEm, origem, filtros, totais, porEspecialidade, porUnidade, indicadores }
 */
async function consultarDashboard(prisma, filtros, hoje = new Date()) {
  const dataReferencia = await dataReferenciaAtual(prisma);
  let linhas;
  let origem;
  if (usaFiltroCondicional(filtros)) {
    origem = "registros";
    const registros = dataReferencia
      ? await prisma.registro.findMany({
        where: whereRegistros(filtros),
        select: {
          especialidade: true, unidade: true, competencia: true, status: true,
          dataSolicitacao: true, dataAtendimento: true, vagasOfertadasPeriodo: true
        }
      })
      : [];
    linhas = calcularIndicadores(registros, dataReferencia).map(({ totalRegistros: _t, ...l }) => ({ ...l, dataReferencia }));
  } else {
    origem = "agregados";
    linhas = await prisma.indicador.findMany({
      where: whereBasico(filtros),
      orderBy: [{ especialidade: "asc" }, { unidade: "asc" }, { competencia: "asc" }]
    });
  }
  linhas.sort((a, b) => a.especialidade.localeCompare(b.especialidade) || a.unidade.localeCompare(b.unidade) || a.competencia.localeCompare(b.competencia));

  return {
    dataReferencia,
    consultadoEm: hoje,
    origem,
    filtros,
    totais: comEstimativa(combinarIndicadores(linhas), dataReferencia, hoje),
    porEspecialidade: agruparPor(linhas, "especialidade", dataReferencia, hoje),
    porUnidade: agruparPor(linhas, "unidade", dataReferencia, hoje),
    indicadores: linhas.map(item => comEstimativa(item, dataReferencia, hoje))
  };
}

const CAMPOS_OPCIONAIS = new Set(["funcionario", "sala", "horarioAgendado"]);

async function distintos(prisma, campo) {
  const linhas = await prisma.registro.findMany({
    ...(CAMPOS_OPCIONAIS.has(campo) && { where: { [campo]: { not: null } } }),
    distinct: [campo], select: { [campo]: true }, orderBy: { [campo]: "asc" }
  });
  return linhas.map(l => l[campo]);
}

/**
 * Opções dos filtros. RF004.2: profissional, sala e horário só são oferecidos
 * quando os dados importados têm esses campos preenchidos (CT10).
 */
async function opcoesDeFiltro(prisma) {
  const [especialidades, unidades, competencias, profissionais, salas, horarios] = await Promise.all([
    distintos(prisma, "especialidade"), distintos(prisma, "unidade"), distintos(prisma, "competencia"),
    distintos(prisma, "funcionario"), distintos(prisma, "sala"), distintos(prisma, "horarioAgendado")
  ]);
  return {
    especialidades, unidades, competencias, profissionais, salas,
    condicionais: { profissional: profissionais.length > 0, sala: salas.length > 0, horario: horarios.length > 0 }
  };
}

module.exports = { consultarDashboard, opcoesDeFiltro, normalizarFiltros, FiltroInvalido, usaFiltroCondicional };
