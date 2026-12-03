// Rotas HTTP do FilaVis. Desde o P4 (DT-10) as rotas só fazem a parte HTTP
// (sessão, perfil, status) e delegam a orquestração aos serviços:
// servicoAutenticacao, servicoImportacao, servicoDashboard e aplicacaoEncaixe.
const express = require("express");
const session = require("express-session");
const cors = require("cors");
const multer = require("multer");
const prisma = require("./db");
const { exigirAutenticacao, exigirPerfil, agoraDaSessao } = require("./middleware/autenticacao");
const { autenticar } = require("./services/servicoAutenticacao");
const { importarLote } = require("./services/servicoImportacao");
const { consultarDashboard, opcoesDeFiltro, normalizarFiltros, FiltroInvalido } = require("./services/servicoDashboard");
const { listarSugestoes, decidir, historico } = require("./services/aplicacaoEncaixe");
const { logger, logRequisicoes } = require("./logger");
const { obterSegredoSessao } = require("./config/segredoSessao");
const { criarRelogio } = require("./config/relogio");

const app = express();
// Relógio injetável: os testes fixam a data de referência (ex.: 2026-10-31 do DS-A)
// substituindo app.locals.agora; na demonstração, FILAVIS_DATA_REFERENCIA (config/relogio.js).
app.locals.agora = criarRelogio();
const LIMITE_ARQUIVO = 5 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_ARQUIVO } });

// Express 4 não encaminha rejeições de funções async ao tratador de erros.
const assincrona = rota => (req, res, next) => Promise.resolve(rota(req, res, next)).catch(next);

app.use(logRequisicoes);
app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:3000", credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(session({
  name: "filavis.sid",
  secret: obterSegredoSessao(), // falha ao iniciar em produção sem segredo válido
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: false, maxAge: 30 * 60 * 1000 }
}));

app.get("/health", (req, res) => res.json({
  status: "ok",
  sistema: "FilaVis API",
  relogioFixo: req.app.locals.agora?.dataReferenciaFixa ?? null
}));

// ---------- Autenticação (UC-04) ----------
app.post("/api/auth/login", assincrona(async (req, res) => {
  const { email, senha } = req.body || {};
  if (!email || !senha) return res.status(400).json({ erro: "Informe email e senha." });
  const usuario = await autenticar(prisma, email, senha);
  if (!usuario) {
    logger.aviso("login_recusado", {});
    return res.status(401).json({ erro: "Credenciais inválidas." });
  }
  req.session.usuario = usuario;
  req.session.ultimaAtividade = agoraDaSessao(req);
  logger.info("login", { usuarioId: usuario.id, perfil: usuario.perfil });
  return res.json({ usuario });
}));

app.post("/api/auth/logout", exigirAutenticacao, (req, res) => {
  req.session.destroy(() => res.status(204).end());
});

app.get("/api/auth/me", exigirAutenticacao, (req, res) => res.json({ usuario: req.session.usuario }));

// ---------- Importação (UC-01) ----------
function receberArquivo(req, res, next) {
  upload.single("arquivo")(req, res, erro => {
    if (erro?.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ erro: `Arquivo acima de ${LIMITE_ARQUIVO / 1024 / 1024} MB; divida o lote.` });
    }
    if (erro instanceof multer.MulterError) return res.status(400).json({ erro: "Envie um único arquivo CSV no campo arquivo." });
    return next(erro);
  });
}

app.post("/api/importacoes", exigirAutenticacao, exigirPerfil("REGULACAO"), receberArquivo, assincrona(async (req, res) => {
  if (!req.file) return res.status(400).json({ erro: "Envie um arquivo CSV no campo arquivo." });
  const { status, corpo } = await importarLote(prisma, req.file.buffer, {
    dataReferencia: req.app.locals.agora(),
    usuario: req.session.usuario
  });
  return res.status(status).json(corpo);
}));

// ---------- Dashboard (UC-02) ----------
app.get("/api/dashboard", exigirAutenticacao, assincrona(async (req, res) => {
  let filtros;
  try {
    filtros = normalizarFiltros(req.query);
  } catch (erro) {
    if (erro instanceof FiltroInvalido) return res.status(400).json({ erro: erro.message });
    throw erro;
  }
  res.json(await consultarDashboard(prisma, filtros, req.app.locals.agora()));
}));

app.get("/api/dashboard/filtros", exigirAutenticacao, assincrona(async (_req, res) => {
  res.json(await opcoesDeFiltro(prisma));
}));

// ---------- Encaixe (UC-03) ----------
app.get("/api/encaixes", exigirAutenticacao, exigirPerfil("REGULACAO"), assincrona(async (req, res) => {
  res.json({ sugestoes: await listarSugestoes(prisma, req.app.locals.agora()) });
}));

app.get("/api/encaixes/historico", exigirAutenticacao, exigirPerfil("REGULACAO"), assincrona(async (_req, res) => {
  res.json({ decisoes: await historico(prisma) });
}));

function rotaDecisao(decisao) {
  // :id = id_registro da vaga (registro cancelado). Corpo: { registroId, vagaId? }.
  return assincrona(async (req, res) => {
    const vagaId = req.params.id;
    const { registroId } = req.body || {};
    if (!registroId) return res.status(400).json({ erro: "Informe registroId." });
    if (req.body.vagaId !== undefined && req.body.vagaId !== vagaId) {
      return res.status(409).json({ erro: "A sugestão informada não corresponde à sugestão vigente.", sugestaoAtual: null });
    }
    const { status, corpo } = await decidir(prisma, {
      vagaId, registroId: String(registroId), decisao, usuario: req.session.usuario, instante: req.app.locals.agora()
    });
    return res.status(status).json(corpo);
  });
}

app.post("/api/encaixes/:id/registrar", exigirAutenticacao, exigirPerfil("REGULACAO"), rotaDecisao("REGISTRADA"));
app.post("/api/encaixes/:id/dispensar", exigirAutenticacao, exigirPerfil("REGULACAO"), rotaDecisao("DISPENSADA"));

// Deny-by-default para o restante da API (RA-08): rota desconhecida não revela nada.
app.use("/api", (_req, res) => res.status(404).json({ erro: "Rota não encontrada." }));

// Tratador final: nunca devolve stack trace nem valores ao cliente.
app.use((erro, _req, res, _next) => {
  logger.erro("erro_nao_tratado", { tipo: erro?.name, codigo: erro?.code });
  if (res.headersSent) return;
  res.status(500).json({ erro: "Erro interno. Tente novamente." });
});

module.exports = app;
