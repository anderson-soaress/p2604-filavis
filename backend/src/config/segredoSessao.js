// Segredo da sessão (RA-08 / DT-11, P2 §7.1): SESSION_SECRET é sensível e obrigatório
// em produção. Nunca registra nem devolve o valor em mensagens de erro ou log.
const { logger } = require("../logger");

const TAMANHO_MINIMO = 32;
const VALORES_DE_EXEMPLO = new Set(["troque-por-um-valor-aleatorio-longo", "somente-desenvolvimento"]);
const SEGREDO_DESENVOLVIMENTO = "somente-desenvolvimento";
const SEGREDO_TESTE = "segredo-fixo-somente-para-testes-automatizados";
const COMO_GERAR = "Gere um com: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"";

function obterSegredoSessao(env = process.env, log = logger) {
  const bruto = env.SESSION_SECRET;
  const segredo = typeof bruto === "string" ? bruto.trim() : "";

  if (env.NODE_ENV === "production") {
    if (!segredo) {
      throw new Error(`SESSION_SECRET não definido. Em produção ele é obrigatório (mínimo de ${TAMANHO_MINIMO} caracteres aleatórios). ${COMO_GERAR}`);
    }
    if (VALORES_DE_EXEMPLO.has(segredo)) {
      throw new Error(`SESSION_SECRET está com um valor de exemplo público. Substitua por um valor aleatório de pelo menos ${TAMANHO_MINIMO} caracteres. ${COMO_GERAR}`);
    }
    if (segredo.length < TAMANHO_MINIMO) {
      throw new Error(`SESSION_SECRET curto demais: em produção ele precisa ter pelo menos ${TAMANHO_MINIMO} caracteres. ${COMO_GERAR}`);
    }
    return segredo;
  }

  if (env.NODE_ENV === "test") return segredo || SEGREDO_TESTE;

  if (segredo) return segredo;
  log.aviso("session_secret_ausente", {
    ambiente: env.NODE_ENV || "desenvolvimento",
    detalhe: "usando segredo de desenvolvimento; defina SESSION_SECRET (obrigatório em produção)"
  });
  return SEGREDO_DESENVOLVIMENTO;
}

module.exports = { obterSegredoSessao, TAMANHO_MINIMO, VALORES_DE_EXEMPLO };
