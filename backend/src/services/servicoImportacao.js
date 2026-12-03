// UC-01: importação de um lote (extraída de app.js, DT-10).
// Ordem: decodificar (UTF-8 estrito) → validar (ADR-01) → numa única transação,
// gravar o lote e recalcular os agregados (ADR-02(b), RN10).
const { validarCSV } = require("./validadorCSV");
const { calcularIndicadores } = require("./calculadoraIndicadores");
const { paraRegistro } = require("./mapeadorRegistro");
const { logger } = require("../logger");

// Chave do bloqueio consultivo do PostgreSQL que serializa importações simultâneas (CA-07).
const CHAVE_BLOQUEIO_IMPORTACAO = 2604001;
// RA-01: limite de tempo da transação acima da meta de 15 s do RNF004(a).
const OPCOES_TRANSACAO = { maxWait: 15000, timeout: 60000 };
// ADR-04: ids já gravados são procurados em blocos (o PostgreSQL limita os parâmetros
// por consulta e o upload de 5 MB admite lotes grandes) e o relatório é limitado.
const TAMANHO_BLOCO_IDS = 5000;
const LIMITE_CONFLITOS = 200;
const MENSAGEM_CONFLITO = "id_registro já importado anteriormente; remova ou altere esta linha.";

/** Sinaliza, dentro da transação, que o lote tem id_registro já gravado (força o rollback). */
class ConflitoIds extends Error {
  constructor(conflitos) {
    super("ConflitoIds");
    this.name = "ConflitoIds";
    this.conflitos = conflitos;
  }
}

/**
 * CA-08: o contrato de entrada é UTF-8. Bytes inválidos (ex.: arquivo salvo em
 * ISO-8859-1 por uma planilha) rejeitam o lote com mensagem clara, em vez de
 * corromper nomes de coluna. O BOM é aceito (o validador o remove).
 */
function decodificarUTF8(buffer) {
  try {
    return { texto: new TextDecoder("utf-8", { fatal: true }).decode(buffer) };
  } catch {
    return { erro: "Arquivo não está em UTF-8. Salve o CSV como UTF-8 e envie novamente." };
  }
}

function resumoDe(erros) {
  const resumo = { critico: 0, aviso: 0, informativo: 0 };
  erros.forEach(erro => { resumo[erro.gravidade] += 1; });
  return resumo;
}

/**
 * Devolve, na ordem do lote, os ids que já existem em Registro, com a linha do CSV
 * (cabeçalho = 1, primeiro registro = 2, como no validador). Uma consulta por bloco.
 * @param {{ registro: { findMany: Function } }} tx cliente Prisma (ou transação)
 * @param {string[]} ids id_registro na ordem do arquivo
 * @returns {Promise<Array<{ linha: number, idRegistro: string }>>}
 */
async function buscarIdsExistentes(tx, ids, tamanhoBloco = TAMANHO_BLOCO_IDS) {
  const existentes = new Set();
  for (let inicio = 0; inicio < ids.length; inicio += tamanhoBloco) {
    const bloco = ids.slice(inicio, inicio + tamanhoBloco);
    const achados = await tx.registro.findMany({ where: { idRegistro: { in: bloco } }, select: { idRegistro: true } });
    achados.forEach(({ idRegistro }) => existentes.add(idRegistro));
  }
  if (existentes.size === 0) return [];
  return ids.flatMap((idRegistro, indice) => (existentes.has(idRegistro) ? [{ linha: indice + 2, idRegistro }] : []));
}

/**
 * Corpo do 409 no mesmo formato da rejeição 422 (RF001.4): conflitos como críticos
 * (até `limite`) mais os avisos e informativos do validador; resumo com os totais reais.
 */
function montarRelatorioConflito(conflitos, errosValidador = [], limite = LIMITE_CONFLITOS) {
  const naoCriticos = errosValidador.filter(e => e.gravidade !== "critico");
  const detalhados = conflitos.slice(0, limite).map(({ linha }) => ({
    linha, campo: "id_registro", gravidade: "critico", mensagem: MENSAGEM_CONFLITO
  }));
  const resumo = resumoDe(naoCriticos);
  resumo.critico = conflitos.length;
  const corpo = {
    erro: "Há id_registro já importado; nada foi gravado (ADR-04).",
    mensagem: "Lote rejeitado; nenhum registro foi persistido.",
    erros: [...detalhados, ...naoCriticos].sort((a, b) => a.linha - b.linha),
    resumo
  };
  if (conflitos.length > limite) corpo.truncado = true;
  return corpo;
}

/** Recalcula todos os agregados a partir dos registros gravados (dentro da transação). */
async function recalcularIndicadores(tx, dataReferencia) {
  const todos = await tx.registro.findMany({
    select: {
      especialidade: true, unidade: true, competencia: true, status: true,
      dataSolicitacao: true, dataAtendimento: true, vagasOfertadasPeriodo: true
    }
  });
  const indicadores = calcularIndicadores(todos, dataReferencia);
  await tx.indicador.deleteMany();
  await tx.indicador.createMany({
    data: indicadores.map(({ totalRegistros: _total, ...campos }) => ({ ...campos, dataReferencia }))
  });
  return indicadores.length;
}

/**
 * @returns {Promise<{ status: number, corpo: object }>}
 *   201 aceito; 422 rejeitado pela validação; 409 id_registro já gravado (ADR-04);
 *   500 falha inesperada do banco (transação revertida).
 */
async function importarLote(prisma, buffer, { dataReferencia, usuario } = {}) {
  const inicio = Date.now();
  const { texto, erro } = decodificarUTF8(buffer);
  if (erro) {
    const erros = [{ linha: 1, campo: "arquivo", gravidade: "critico", mensagem: erro }];
    logger.aviso("importacao_rejeitada", { motivo: "codificacao", usuarioId: usuario?.id });
    return { status: 422, corpo: { mensagem: "Lote rejeitado; nenhum registro foi persistido.", erros, resumo: resumoDe(erros) } };
  }

  const cadastro = await prisma.disponibilidadeProfissional.findMany();
  const resultado = validarCSV(texto, { cadastro });
  if (!resultado.valido) {
    logger.aviso("importacao_rejeitada", { motivo: "validacao", resumo: resultado.resumo, usuarioId: usuario?.id });
    return {
      status: 422,
      corpo: { mensagem: "Lote rejeitado; nenhum registro foi persistido.", erros: resultado.erros, resumo: resultado.resumo }
    };
  }

  try {
    const gravado = await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHAVE_BLOQUEIO_IMPORTACAO})`;
      const dados = resultado.registros.map(paraRegistro);
      // Depois do bloqueio: uma importação simultânea já terminou de gravar (CA-07).
      const conflitos = await buscarIdsExistentes(tx, dados.map(d => d.idRegistro));
      if (conflitos.length > 0) throw new ConflitoIds(conflitos);
      await tx.registro.createMany({ data: dados });
      const indicadores = await recalcularIndicadores(tx, dataReferencia);
      return { quantidade: dados.length, indicadores };
    }, OPCOES_TRANSACAO);
    const ms = Date.now() - inicio;
    logger.info("importacao_aceita", { ...gravado, resumo: resultado.resumo, ms, usuarioId: usuario?.id });
    return {
      status: 201,
      corpo: { mensagem: "Importação aceita.", ...gravado, dataReferencia, erros: resultado.erros, resumo: resultado.resumo }
    };
  } catch (error) {
    if (error instanceof ConflitoIds) {
      // Só metadados: os ids do lote não vão para o log.
      logger.aviso("importacao_conflito", { conflitos: error.conflitos.length, usuarioId: usuario?.id });
      return { status: 409, corpo: montarRelatorioConflito(error.conflitos, resultado.erros) };
    }
    // Rede de segurança: unicidade violada apesar da consulta prévia.
    if (error.code === "P2002") {
      logger.aviso("importacao_conflito", { codigo: error.code, usuarioId: usuario?.id });
      return {
        status: 409,
        corpo: {
          erro: "Há id_registro já importado; a transação foi revertida e nada foi gravado (ADR-04).",
          detalhe: error.code
        }
      };
    }
    // Só o código: a mensagem do driver pode conter valores do lote.
    logger.erro("importacao_falhou", { codigo: error.code || "DATABASE_ERROR", tipo: error.name, usuarioId: usuario?.id });
    return { status: 500, corpo: { erro: "Falha ao persistir o lote; a transação foi revertida.", detalhe: error.code || "DATABASE_ERROR" } };
  }
}

module.exports = {
  importarLote, decodificarUTF8, recalcularIndicadores, buscarIdsExistentes, montarRelatorioConflito,
  CHAVE_BLOQUEIO_IMPORTACAO, TAMANHO_BLOCO_IDS, LIMITE_CONFLITOS, MENSAGEM_CONFLITO
};
