// Cálculo dos indicadores (RF002.1–RF002.5). Funções puras, testáveis sem banco.

function diasEntre(inicio, fim) {
  return Math.max(0, (new Date(fim).getTime() - new Date(inicio).getTime()) / 86400000);
}

const arredondar = valor => (valor === null ? null : Number(valor.toFixed(2)));

/**
 * Agrupa por especialidade + unidade + competência e calcula os indicadores.
 * Regras de "sem dados" (P1 RF002, exceções): fila vazia → esperaReferencia null
 * ("não calculável"); nenhum atendido → esperaHistorica null ("sem dados no período");
 * atendido + faltou = 0 → absenteismo null ("sem dados"). Zero não é usado nesses
 * casos porque seria lido como um valor medido.
 * atendidos e faltas são guardados para permitir combinar recortes (combinarIndicadores).
 */
function calcularIndicadores(registros, hoje = new Date()) {
  const grupos = new Map();
  for (const registro of registros) {
    const chave = `${registro.especialidade}|${registro.unidade}|${registro.competencia}`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(registro);
  }

  return [...grupos.entries()].map(([chave, itens]) => {
    const [especialidade, unidade, competencia] = chave.split("|");
    const aguardando = itens.filter(item => item.status === "aguardando");
    const atendidos = itens.filter(item => item.status === "atendido");
    const faltas = itens.filter(item => item.status === "faltou");
    const espera = aguardando.length
      ? aguardando.reduce((soma, item) => soma + diasEntre(item.dataSolicitacao, hoje), 0) / aguardando.length
      : null;
    const esperaHistorica = atendidos.length
      ? atendidos.reduce((soma, item) => soma + diasEntre(item.dataSolicitacao, item.dataAtendimento), 0) / atendidos.length
      : null;
    const denominador = atendidos.length + faltas.length;
    // RN12: a oferta é única por chave (o validador rejeita valores divergentes).
    const capacidade = Number(itens[0]?.vagasOfertadasPeriodo ?? 0);
    return {
      especialidade, unidade, competencia,
      filaAtiva: aguardando.length,
      esperaReferencia: arredondar(espera),
      esperaHistorica: arredondar(esperaHistorica),
      absenteismo: denominador ? arredondar(faltas.length / denominador * 100) : null,
      capacidade,
      atendidos: atendidos.length,
      faltas: faltas.length,
      totalRegistros: itens.length
    };
  });
}

/**
 * Combina indicadores de várias chaves (ex.: todas as unidades de uma especialidade)
 * sem voltar aos registros: médias ponderadas pelos tamanhos que as originaram.
 * - fila e capacidade: soma (a capacidade já é única por chave, RN12);
 * - esperaReferencia: média ponderada pela fila de cada chave;
 * - esperaHistorica: média ponderada pelo número de atendidos;
 * - absenteismo: soma das faltas ÷ soma de (atendidos + faltas).
 */
function combinarIndicadores(lista) {
  let fila = 0, somaEspera = 0, atendidos = 0, somaHistorica = 0, faltas = 0, capacidade = 0;
  for (const item of lista) {
    fila += item.filaAtiva;
    if (item.filaAtiva > 0 && item.esperaReferencia !== null) somaEspera += item.esperaReferencia * item.filaAtiva;
    atendidos += item.atendidos ?? 0;
    if ((item.atendidos ?? 0) > 0 && item.esperaHistorica !== null) somaHistorica += item.esperaHistorica * item.atendidos;
    faltas += item.faltas ?? 0;
    capacidade += item.capacidade;
  }
  const denominador = atendidos + faltas;
  return {
    filaAtiva: fila,
    esperaReferencia: fila ? arredondar(somaEspera / fila) : null,
    esperaHistorica: atendidos ? arredondar(somaHistorica / atendidos) : null,
    absenteismo: denominador ? arredondar(faltas / denominador * 100) : null,
    capacidade,
    atendidos,
    faltas
  };
}

function estimarEspera(esperaReferencia, dataReferencia, hoje = new Date()) {
  if (esperaReferencia === null || esperaReferencia === undefined) return null;
  return Number((Number(esperaReferencia) + diasEntre(dataReferencia, hoje)).toFixed(2));
}

module.exports = { calcularIndicadores, combinarIndicadores, estimarEspera, diasEntre };
