// RF010/RF011, RNF009: sessão obrigatória, expiração por inatividade e perfil por rota.
const INATIVIDADE_MS = 30 * 60 * 1000;

// Relógio da sessão: os testes podem substituir app.locals.relogioSessao para
// simular 30 min de inatividade sem esperar (DT-14).
function agoraDaSessao(req) {
  const relogio = req.app?.locals?.relogioSessao;
  return typeof relogio === "function" ? relogio() : Date.now();
}

function exigirAutenticacao(req, res, next) {
  if (!req.session?.usuario) return res.status(401).json({ erro: "Autenticação necessária." });
  const agora = agoraDaSessao(req);
  if (agora - req.session.ultimaAtividade > INATIVIDADE_MS) {
    return req.session.destroy(() => res.status(401).json({ erro: "Sessão expirada." }));
  }
  req.session.ultimaAtividade = agora;
  next();
}

function exigirPerfil(...perfis) {
  return (req, res, next) => {
    if (!req.session?.usuario) return res.status(401).json({ erro: "Autenticação necessária." });
    if (!perfis.includes(req.session.usuario.perfil)) return res.status(403).json({ erro: "Perfil sem permissão." });
    next();
  };
}

module.exports = { exigirAutenticacao, exigirPerfil, agoraDaSessao, INATIVIDADE_MS };
