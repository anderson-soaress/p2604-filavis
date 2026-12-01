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

module.exports = { importarLote, decodificarUTF8, recalcularIndicadores, CHAVE_BLOQUEIO_IMPORTACAO };
