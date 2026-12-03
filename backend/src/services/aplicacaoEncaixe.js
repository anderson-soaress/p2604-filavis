// UC-03: orquestra a sugestão de encaixe sobre o banco (extraída de app.js, DT-10).
// As regras (RN07/RN08) ficam nas funções puras de servicoEncaixe.js; aqui só se
// carrega o estado e se gravam as decisões. O servidor é a fonte da verdade: a
// sugestão é recalculada em toda leitura e de novo, dentro da transação, antes de gravar.
const { sugerirEncaixes, MENSAGEM_SEM_ENCAIXE } = require("./servicoEncaixe");
const { logger } = require("../logger");

// Serializa decisões de encaixe (CA-07): duas equipes não registram a mesma vaga.
const CHAVE_BLOQUEIO_ENCAIXE = 2604002;

const CAMPOS_REGISTRO = {
  idRegistro: true, especialidade: true, unidade: true, status: true, dataSolicitacao: true,
  dataAgendada: true, horarioAgendado: true, funcionario: true, horarioComprovado: true
};

async function carregarSugestoes(cliente, instante) {
  const [registros, decisoes] = await Promise.all([
    cliente.registro.findMany({ where: { status: { in: ["aguardando", "cancelado"] } }, select: CAMPOS_REGISTRO }),
    cliente.sugestaoEncaixe.findMany({ select: { vagaId: true, registroId: true, decisao: true } })
  ]);
  return sugerirEncaixes(registros, instante, decisoes);
}

async function listarSugestoes(prisma, instante) {
  return carregarSugestoes(prisma, instante);
}

/**
 * Grava a decisão (REGISTRADA ou DISPENSADA) se a dupla vaga/candidata for a sugestão vigente.
 * @returns {{ status, corpo }} 201/200 em sucesso; 409 se a sugestão mudou ou não existe.
 */
async function decidir(prisma, { vagaId, registroId, decisao, usuario, instante }) {
  const resultado = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CHAVE_BLOQUEIO_ENCAIXE})`;
    const sugestoes = await carregarSugestoes(tx, instante);
    const atual = sugestoes.find(s => s.vagaId === vagaId);
    if (!atual || !atual.registroId || atual.registroId !== registroId) {
      return { conflito: true, atual: atual || null };
    }
    // RNF010: vaga, id_registro, critério, usuário e data/hora (criadoEm).
    const gravada = await tx.sugestaoEncaixe.create({
      data: { vagaId, registroId, criterio: atual.criterio, decisao, usuarioId: usuario.id }
    });
    const proxima = decisao === "DISPENSADA"
      ? (await carregarSugestoes(tx, instante)).find(s => s.vagaId === vagaId) ||
        { vagaId, registroId: null, mensagem: MENSAGEM_SEM_ENCAIXE }
      : null;
    return { gravada, proxima };
  });

  if (resultado.conflito) {
    return {
      status: 409,
      corpo: { erro: "A sugestão informada não corresponde à sugestão vigente.", sugestaoAtual: resultado.atual }
    };
  }
  logger.info("encaixe_decisao", { decisao, usuarioId: usuario.id });
  if (decisao === "REGISTRADA") {
    return { status: 201, corpo: { ...resultado.gravada, observacao: "Decisão registrada; a agenda oficial não foi alterada." } };
  }
  return {
    status: 200,
    corpo: { decisao: "DISPENSADA", proxima: resultado.proxima, observacao: "Sugestão dispensada; agenda oficial não foi alterada." }
  };
}

/** Trilha de auditoria (RNF010): decisões mais recentes primeiro, com o nome do usuário. */
async function historico(prisma, limite = 50) {
  const decisoes = await prisma.sugestaoEncaixe.findMany({
    orderBy: { criadoEm: "desc" },
    take: limite,
    include: { usuario: { select: { nome: true, perfil: true } } }
  });
  return decisoes.map(({ usuario, ...d }) => ({ ...d, usuarioNome: usuario.nome, usuarioPerfil: usuario.perfil }));
}

module.exports = { listarSugestoes, decidir, historico, CHAVE_BLOQUEIO_ENCAIXE };
