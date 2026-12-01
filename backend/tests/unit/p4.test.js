// Testes unitários acrescentados no P4 (sem banco).
const { calcularIndicadores, combinarIndicadores } = require("../../src/services/calculadoraIndicadores");
const { validarCSV } = require("../../src/services/validadorCSV");
const { paraRegistro } = require("../../src/services/mapeadorRegistro");
const { sugerirEncaixes } = require("../../src/services/servicoEncaixe");
const { decodificarUTF8 } = require("../../src/services/servicoImportacao");
const { normalizarFiltros, FiltroInvalido, usaFiltroCondicional } = require("../../src/services/servicoDashboard");
const { exigirAutenticacao, INATIVIDADE_MS } = require("../../src/middleware/autenticacao");
const { logger, logRequisicoes } = require("../../src/logger");
const { CSV_DS_A, DATA_REFERENCIA, CADASTRO } = require("../helpers/dsA");
const { CSV_DS_B, ORACULO_B, conferir } = require("../helpers/dsB");

const registrosDe = csv => validarCSV(csv, { cadastro: CADASTRO }).registros.map(paraRegistro);

describe("CalculadoraIndicadores — DS-B e combinação de recortes", () => {
  const porChave = calcularIndicadores(registrosDe(CSV_DS_B), DATA_REFERENCIA);

  test("RNF008 DS-B: as 6 chaves conferem com o oráculo", () => {
    expect(porChave).toHaveLength(6);
    for (const esperado of ORACULO_B.porChave) {
      const obtido = porChave.find(i => i.especialidade === esperado.especialidade &&
        i.unidade === esperado.unidade && i.competencia === esperado.competencia);
      expect(conferir(obtido, esperado)).toBe(true);
    }
  });

  test("combinarIndicadores reproduz o total calculado direto dos registros", () => {
    const combinado = combinarIndicadores(porChave);
    expect(conferir(combinado, ORACULO_B.totais)).toBe(true);
    expect(combinado).toMatchObject({ atendidos: 10, faltas: 5 });
  });

  test("CT14 (unitário) recorte UBS Norte combinado = oráculo", () => {
    const norte = combinarIndicadores(porChave.filter(i => i.unidade === "UBS Norte"));
    expect(conferir(norte, ORACULO_B.ct14UnidadeUbsNorte)).toBe(true);
  });

  test("combinar lista vazia: zeros e 'sem dados' (null)", () => {
    expect(combinarIndicadores([])).toEqual({
      filaAtiva: 0, esperaReferencia: null, esperaHistorica: null, absenteismo: null, capacidade: 0, atendidos: 0, faltas: 0
    });
  });

  test("combinar ignora espera de chaves sem fila (null) sem distorcer a média", () => {
    const resultado = combinarIndicadores([
      { filaAtiva: 0, esperaReferencia: null, esperaHistorica: null, atendidos: 0, faltas: 0, capacidade: 5 },
      { filaAtiva: 2, esperaReferencia: 10, esperaHistorica: 20, atendidos: 1, faltas: 1, capacidade: 5 }
    ]);
    expect(resultado).toMatchObject({ filaAtiva: 2, esperaReferencia: 10, esperaHistorica: 20, absenteismo: 50, capacidade: 10 });
  });
});

describe("Validador — robustez da entrada (CA-08)", () => {
  test("quebras de linha mistas (CRLF + LF) são aceitas", () => {
    const linhas = CSV_DS_A.trim().split(/\r?\n/);
    const misto = linhas.slice(0, 4).join("\r\n") + "\r\n" + linhas.slice(4).join("\n") + "\n";
    const resultado = validarCSV(misto, { cadastro: CADASTRO });
    expect(resultado.valido).toBe(true);
    expect(resultado.registros).toHaveLength(7);
  });

  test("DS-B: válido, 29 registros e exatamente 1 aviso (000404 às 19:00)", () => {
    const resultado = validarCSV(CSV_DS_B, { cadastro: CADASTRO });
    expect(resultado.valido).toBe(true);
    expect(resultado.registros).toHaveLength(29);
    expect(resultado.erros.filter(e => e.gravidade === "aviso")).toEqual([expect.objectContaining({ linha: 22, campo: "horario_agendado" })]);
    expect(resultado.registros.filter(r => r.horarioComprovado).map(r => r.id_registro)).not.toContain("000404");
  });

  test("decodificarUTF8: UTF-8 válido passa; bytes ISO-8859-1 são recusados", () => {
    expect(decodificarUTF8(Buffer.from("unidade,São José", "utf8")).texto).toBe("unidade,São José");
    expect(decodificarUTF8(Buffer.from("unidade,São José", "latin1")).erro).toMatch(/UTF-8/);
  });
});

describe("Encaixe — lista de candidatas e vaga vencida", () => {
  const registros = registrosDe(CSV_DS_B);

  test("RF009.2 cada sugestão traz as candidatas na ordem do critério (DS-B)", () => {
    const sugestoes = sugerirEncaixes(registros, DATA_REFERENCIA);
    expect(sugestoes.map(s => [s.vagaId, s.registroId])).toEqual(ORACULO_B.encaixes.map(e => [e.vagaId, e.registroId]));
    expect(sugestoes[0].candidatas.map(c => c.registroId)).toEqual(["000201", "000101", "000102"]);
    expect(sugestoes[1].totalCandidatas).toBe(5);
    expect(sugestoes[1].candidatas).toHaveLength(5);
  });

  test("CT25 a vaga deixa de ser elegível quando o instante da consulta passa da data agendada", () => {
    const depoisDaVaga = new Date("2026-11-11T00:00:00.000Z");
    expect(sugerirEncaixes(registros, depoisDaVaga).map(s => s.vagaId)).toEqual(["000307", "000505"]);
  });
});

describe("Filtros do dashboard", () => {
  test("normalizarFiltros aceita competência única como período de um mês", () => {
    expect(normalizarFiltros({ competencia: "2026-10" })).toMatchObject({ competenciaDe: "2026-10", competenciaAte: "2026-10" });
  });

  test("valores vazios são ignorados", () => {
    const filtros = normalizarFiltros({ especialidade: " ", unidade: "" });
    expect(filtros.especialidade).toBeUndefined();
    expect(usaFiltroCondicional(filtros)).toBe(false);
  });

  test.each([
    [{ competenciaDe: "2026-1" }], [{ horarioAte: "25:00" }], [{ competenciaDe: "2026-12", competenciaAte: "2026-01" }]
  ])("filtro inválido %j lança FiltroInvalido", query => {
    expect(() => normalizarFiltros(query)).toThrow(FiltroInvalido);
  });

  test("profissional, sala ou horário ativam o cálculo sobre registros", () => {
    expect(usaFiltroCondicional(normalizarFiltros({ sala: "C03" }))).toBe(true);
    expect(usaFiltroCondicional(normalizarFiltros({ horarioDe: "08:00" }))).toBe(true);
  });
});

describe("Middleware de sessão (DT-14)", () => {
  function requisicao(ultimaAtividade, agora) {
    return {
      app: { locals: { relogioSessao: () => agora } },
      session: { usuario: { id: 1 }, ultimaAtividade, destroy: callback => callback() }
    };
  }
  const resposta = () => {
    const res = { status: jest.fn(() => res), json: jest.fn(() => res) };
    return res;
  };

  test("exatamente 30 min de inatividade ainda vale; 30 min + 1 ms expira", () => {
    const next = jest.fn();
    exigirAutenticacao(requisicao(0, INATIVIDADE_MS), resposta(), next);
    expect(next).toHaveBeenCalledTimes(1);

    const res = resposta();
    exigirAutenticacao(requisicao(0, INATIVIDADE_MS + 1), res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ erro: "Sessão expirada." });
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("sem relógio injetado usa Date.now()", () => {
    const next = jest.fn();
    const req = { session: { usuario: { id: 1 }, ultimaAtividade: Date.now() } };
    exigirAutenticacao(req, resposta(), next);
    expect(next).toHaveBeenCalled();
  });
});

describe("Logger estruturado (DT-07)", () => {
  afterEach(() => { delete process.env.FILAVIS_LOG; jest.restoreAllMocks(); });

  test("silencioso em teste; com FILAVIS_LOG=1 emite JSON sem valores de campos", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const erro = jest.spyOn(console, "error").mockImplementation(() => {});
    logger.info("evento", { a: 1 });
    expect(log).not.toHaveBeenCalled();

    process.env.FILAVIS_LOG = "1";
    logger.info("importacao_aceita", { quantidade: 7 });
    logger.aviso("login_recusado");
    logger.erro("falha", { codigo: "P2002" });
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ nivel: "info", evento: "importacao_aceita", quantidade: 7 });
    expect(JSON.parse(log.mock.calls[1][0])).toMatchObject({ nivel: "aviso", evento: "login_recusado" });
    expect(JSON.parse(erro.mock.calls[0][0])).toMatchObject({ nivel: "erro", codigo: "P2002" });
  });

  test("logRequisicoes registra método, rota, status e perfil ao terminar", () => {
    process.env.FILAVIS_LOG = "1";
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    const ouvintes = {};
    const res = { statusCode: 201, on: (evento, fn) => { ouvintes[evento] = fn; } };
    const req = { method: "POST", baseUrl: "", path: "/api/importacoes", route: { path: "/api/importacoes" }, session: { usuario: { perfil: "REGULACAO" } } };
    const next = jest.fn();
    logRequisicoes(req, res, next);
    expect(next).toHaveBeenCalled();
    ouvintes.finish();
    expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ evento: "http", metodo: "POST", rota: "/api/importacoes", status: 201, perfil: "REGULACAO" });
  });
});

describe("Gerador do DS-P10k/DS-P100k (DT-13)", () => {
  const { gerarLote } = require("../../scripts/gerarDadosDesempenho");

  test("lote gerado é válido (0 críticos), determinístico e com ids disjuntos entre lotes", () => {
    const lote1 = gerarLote(1, 500);
    expect(gerarLote(1, 500)).toBe(lote1);
    const resultado = validarCSV(lote1, { cadastro: CADASTRO });
    expect(resultado.resumo.critico).toBe(0);
    expect(resultado.registros).toHaveLength(500);
    const ids2 = new Set(validarCSV(gerarLote(2, 500), { cadastro: CADASTRO }).registros.map(r => r.id_registro));
    expect(resultado.registros.some(r => ids2.has(r.id_registro))).toBe(false);
  });
});
