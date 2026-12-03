// Log estruturado mínimo (DT-07): uma linha JSON por evento, em stdout/stderr.
// Nunca registra valores de campos do CSV, senhas ou cookies: só metadados
// (rota, status, duração, perfil, contagens e códigos de erro).
// Em teste (NODE_ENV=test) fica silencioso, salvo FILAVIS_LOG=1.

function ativo() {
  return process.env.NODE_ENV !== "test" || process.env.FILAVIS_LOG === "1";
}

function registrar(nivel, evento, dados = {}) {
  if (!ativo()) return;
  const linha = JSON.stringify({ ts: new Date().toISOString(), nivel, evento, ...dados });
  (nivel === "erro" ? console.error : console.log)(linha);
}

const logger = {
  info: (evento, dados) => registrar("info", evento, dados),
  aviso: (evento, dados) => registrar("aviso", evento, dados),
  erro: (evento, dados) => registrar("erro", evento, dados)
};

// Middleware: uma linha por requisição, sem corpo nem query string.
function logRequisicoes(req, res, next) {
  const inicio = process.hrtime.bigint();
  res.on("finish", () => {
    logger.info("http", {
      metodo: req.method,
      rota: req.baseUrl + (req.route?.path || req.path),
      status: res.statusCode,
      ms: Number((Number(process.hrtime.bigint() - inicio) / 1e6).toFixed(1)),
      perfil: req.session?.usuario?.perfil || null
    });
  });
  next();
}

module.exports = { logger, logRequisicoes };
