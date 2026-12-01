const { app, prisma, prepararBanco, limpar, entrar, importar } = require("./helpers");
const { CSV_DS_A } = require("../helpers/dsA");
const { CSV_DS_B, ORACULO_B, conferir } = require("../helpers/dsB");

beforeAll(prepararBanco);
beforeEach(limpar);
afterAll(() => prisma.$disconnect());

async function comDsB() {
  const regulacao = await entrar("REGULACAO");
  const resposta = await importar(regulacao, CSV_DS_B, "ds-b.csv");
  expect(resposta.status).toBe(201);
  return { regulacao, importacao: resposta.body };
}

describe("Dashboard e filtros (PB06, PB07)", () => {
  test("DS-B importado: 29 registros, 1 aviso (000404 às 19:00) e 6 chaves", async () => {
    const { importacao } = await comDsB();
    expect(importacao).toMatchObject({ quantidade: ORACULO_B.registros, indicadores: ORACULO_B.porChave.length });
    expect(importacao.resumo.aviso).toBe(ORACULO_B.avisos);
    expect(importacao.erros.find(e => e.gravidade === "aviso")).toMatchObject({ linha: 22, campo: "horario_agendado" });
  });

  test("RNF008 DS-B: cada chave, os totais e a comparação por especialidade conferem com o oráculo", async () => {
    const { regulacao } = await comDsB();
    const { body } = await regulacao.get("/api/dashboard");
    expect(body.origem).toBe("agregados");
    expect(new Date(body.dataReferencia).toISOString().slice(0, 10)).toBe(ORACULO_B.dataReferencia);
    for (const esperado of ORACULO_B.porChave) {
      const linha = body.indicadores.find(i => i.especialidade === esperado.especialidade &&
        i.unidade === esperado.unidade && i.competencia === esperado.competencia);
      expect(conferir(linha, esperado)).toBe(true);
    }
    expect(conferir(body.totais, ORACULO_B.totais)).toBe(true);
    // Maior espera primeiro: o gargalo aparece no topo (US03).
    expect(body.porEspecialidade.map(e => e.especialidade)).toEqual(ORACULO_B.porEspecialidade.map(e => e.especialidade));
    ORACULO_B.porEspecialidade.forEach((esperado, i) => expect(conferir(body.porEspecialidade[i], esperado)).toBe(true));
  });

  test("CT14 DS-B com filtro unidade = UBS Norte: indicadores iguais ao oráculo do recorte", async () => {
    const { regulacao } = await comDsB();
    const { body } = await regulacao.get("/api/dashboard").query({ unidade: "UBS Norte" });
    expect(body.indicadores.every(i => i.unidade === "UBS Norte")).toBe(true);
    expect(body.indicadores).toHaveLength(3);
    expect(conferir(body.totais, ORACULO_B.ct14UnidadeUbsNorte)).toBe(true);
  });

  test("RF004.1 filtro de período (competência 2026-10): o gargalo muda para Ortopedia", async () => {
    const { regulacao } = await comDsB();
    const { body } = await regulacao.get("/api/dashboard").query({ competenciaDe: "2026-10", competenciaAte: "2026-10" });
    expect(body.indicadores.every(i => i.competencia === "2026-10")).toBe(true);
    const esperado = ORACULO_B.competencia202610;
    expect(body.porEspecialidade[0].especialidade).toBe(esperado.gargalo);
    esperado.porEspecialidade.forEach((e, i) => expect(conferir(body.porEspecialidade[i], e)).toBe(true));
  });

  test("RF004.1 filtro de especialidade combinado com unidade", async () => {
    const { regulacao } = await comDsB();
    const { body } = await regulacao.get("/api/dashboard").query({ especialidade: "Ortopedia", unidade: "UBS Centro" });
    expect(body.indicadores).toHaveLength(1);
    const { especialidade: _e, unidade: _u, competencia: _c, ...numeros } = ORACULO_B.porChave[2];
    expect(conferir(body.totais, numeros)).toBe(true);
  });

  test("RF004.2 filtro condicional por profissional (PRF-021) calcula sobre os registros", async () => {
    const { regulacao } = await comDsB();
    const { body } = await regulacao.get("/api/dashboard").query({ profissional: "PRF-021" });
    expect(body.origem).toBe("registros");
    expect(body.totais.esperaReferencia).toBeNull();
    const { esperaReferencia: _naoCalculavel, ...esperado } = ORACULO_B.profissionalPRF021;
    expect(conferir(body.totais, esperado)).toBe(true);
  });

  test("RF004.2 filtros de sala e horário restringem os agendamentos", async () => {
    const { regulacao } = await comDsB();
    const porSala = (await regulacao.get("/api/dashboard").query({ sala: "N03" })).body;
    expect(porSala.indicadores.map(i => i.especialidade)).toEqual(["Dermatologia"]);
    expect(porSala.totais).toMatchObject({ atendidos: 1, faltas: 2 });
    const manha = (await regulacao.get("/api/dashboard").query({ horarioDe: "07:00", horarioAte: "09:00" })).body;
    // Entre 07:00 e 09:00: atendidos 000202, 000304, 000305, 000502 e falta 000503 (000505 é cancelado).
    expect(manha.totais.atendidos + manha.totais.faltas).toBe(5);
  });

  test("CT10/RF004.2 opções de filtro: condicionais só aparecem quando os dados os têm", async () => {
    const regulacao = await entrar("REGULACAO");
    const soObrigatorias = CSV_DS_A.split("\n").map(l => l.split(",").slice(0, 9).join(",")).join("\n");
    expect((await importar(regulacao, soObrigatorias)).status).toBe(201);
    const sem = (await regulacao.get("/api/dashboard/filtros")).body;
    expect(sem.condicionais).toEqual({ profissional: false, sala: false, horario: false });
    expect(sem.especialidades).toEqual(["Cardiologia"]);

    await limpar();
    await comDsB();
    const com = (await regulacao.get("/api/dashboard/filtros")).body;
    expect(com.condicionais).toEqual({ profissional: true, sala: true, horario: true });
    expect(com.profissionais).toEqual(["PRF-017", "PRF-018", "PRF-021", "PRF-033"]);
    expect(com.competencias).toEqual(["2026-09", "2026-10"]);
  });

  test("CT13 espera estimada no dashboard = referência + dias decorridos, rotulável como estimada", async () => {
    const { regulacao } = await comDsB();
    const original = app.locals.agora;
    app.locals.agora = () => new Date("2026-11-10T00:00:00.000Z");
    try {
      const { body } = await regulacao.get("/api/dashboard").query({ especialidade: "Cardiologia", unidade: "UBS Centro" });
      expect(body.indicadores[0].esperaReferencia).toBeCloseTo(20.0, 1);
      expect(body.indicadores[0].esperaEstimada).toBeCloseTo(30.0, 1);
    } finally {
      app.locals.agora = original;
    }
  });

  test("Gestor consulta dashboard e filtros (somente leitura)", async () => {
    await comDsB();
    const gestor = await entrar("GESTOR");
    expect((await gestor.get("/api/dashboard").query({ unidade: "UBS Norte" })).status).toBe(200);
    expect((await gestor.get("/api/dashboard/filtros")).status).toBe(200);
  });

  test("sem dados importados: dashboard vazio, sem valores fictícios", async () => {
    const gestor = await entrar("GESTOR");
    const { body } = await gestor.get("/api/dashboard");
    expect(body).toMatchObject({ dataReferencia: null, indicadores: [], porEspecialidade: [] });
    expect(body.totais).toMatchObject({ filaAtiva: 0, esperaReferencia: null, absenteismo: null });
    expect((await gestor.get("/api/dashboard").query({ sala: "S01" })).body.indicadores).toEqual([]);
  });

  test.each([
    [{ competenciaDe: "2026-13" }],
    [{ competenciaAte: "10/2026" }],
    [{ horarioDe: "9h" }],
    [{ competenciaDe: "2026-11", competenciaAte: "2026-10" }]
  ])("filtro inválido %j → 400", async query => {
    const gestor = await entrar("GESTOR");
    const resposta = await gestor.get("/api/dashboard").query(query);
    expect(resposta.status).toBe(400);
    expect(resposta.body.erro).toBeTruthy();
  });
});
