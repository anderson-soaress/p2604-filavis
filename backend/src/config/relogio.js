// Relógio da aplicação (data de referência da importação, espera estimada e encaixe).
// FILAVIS_DATA_REFERENCIA fixa o relógio SOMENTE para demonstração (reproduz os oráculos
// do DS-A/DS-B, calculados em 2026-10-31). Proibido em produção. Não afeta a expiração
// da sessão, que usa o relógio real (middleware/autenticacao.js).
const { logger } = require("../logger");
const { dataValida } = require("../services/validadorCSV");

const ISO_COMPLETO = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3})?Z$/;
const FORMATO = "use AAAA-MM-DD (ex.: 2026-10-31) ou ISO 8601 completo em UTC terminado em Z (ex.: 2026-10-31T00:00:00.000Z)";

function interpretar(valor) {
  if (dataValida(valor)) return new Date(`${valor}T00:00:00.000Z`);
  const partes = ISO_COMPLETO.exec(valor);
  if (partes && dataValida(partes[1])) {
    const data = new Date(valor);
    if (!Number.isNaN(data.getTime())) return data;
  }
  throw new Error(`FILAVIS_DATA_REFERENCIA inválida: ${FORMATO}.`);
}

/**
 * @returns {() => Date} relógio; a propriedade dataReferenciaFixa traz o ISO fixado ou null.
 */
function criarRelogio(env = process.env, log = logger) {
  const valor = typeof env.FILAVIS_DATA_REFERENCIA === "string" ? env.FILAVIS_DATA_REFERENCIA.trim() : "";
  if (!valor) {
    const real = () => new Date();
    real.dataReferenciaFixa = null;
    return real;
  }
  if (env.NODE_ENV === "production") {
    throw new Error("FILAVIS_DATA_REFERENCIA é exclusiva de demonstração e não pode ser usada em produção: remova a variável do ambiente.");
  }
  const fixo = interpretar(valor).getTime();
  const iso = new Date(fixo).toISOString();
  log.aviso("relogio_fixo_ativo", { dataReferencia: iso });
  const relogio = () => new Date(fixo); // nova instância a cada chamada
  relogio.dataReferenciaFixa = iso;
  return relogio;
}

module.exports = { criarRelogio };
