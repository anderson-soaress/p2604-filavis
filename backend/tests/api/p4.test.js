// Testes de API acrescentados no P4: sessão (DT-14), codificação (CA-08),
// concorrência (CA-07), limites de upload e rotas novas de encaixe.
const { app, prisma, request, prepararBanco, limpar, entrar, importar, contagens } = require("./helpers");
const { CSV_DS_A } = require("../helpers/dsA");
const { CSV_DS_B, ORACULO_B } = require("../helpers/dsB");
const { CRITERIO } = require("../../src/services/servicoEncaixe");

beforeAll(prepararBanco);
beforeEach(limpar);
afterEach(() => { delete app.locals.relogioSessao; });
afterAll(() => prisma.$disconnect());

describe("DT-14 expiração da sessão por inatividade (RNF009)", () => {
  test("após 30 min sem uso a sessão expira (401) e precisa de novo login", async () => {
    const inicio = Date.now();
    app.locals.relogioSessao = () => inicio;
    const agente = await entrar("REGULACAO");
    app.locals.relogioSessao = () => inicio + 29 * 60 * 1000;
    expect((await agente.get("/api/auth/me")).status).toBe(200); // uso renova a atividade
    app.locals.relogioSessao = () => inicio + (29 + 31) * 60 * 1000;
    const expirada = await agente.get("/api/auth/me");
    expect(expirada.status).toBe(401);
    expect(expirada.body.erro).toBe("Sessão expirada.");
    app.locals.relogioSessao = () => inicio + 61 * 60 * 1000;
    expect((await agente.get("/api/auth/me")).body.erro).toBe("Autenticação necessária.");
  });

  test("com uso a cada 20 min a sessão continua válida por mais de 30 min", async () => {
    const inicio = Date.now();
    app.locals.relogioSessao = () => inicio;
    const agente = await entrar("GESTOR");
    for (const minutos of [20, 40, 60]) {
      app.locals.relogioSessao = () => inicio + minutos * 60 * 1000;
      expect((await agente.get("/api/dashboard")).status).toBe(200);
    }
  });
});

describe("CA-08 codificação e quebras de linha do CSV", () => {
  test("arquivo em ISO-8859-1 (bytes inválidos em UTF-8) → 422 com mensagem clara e nada gravado", async () => {
    const agente = await entrar("REGULACAO");
    const latin1 = Buffer.from(CSV_DS_A.replace("UBS Centro", "Unidade São José"), "latin1");
    const resposta = await agente.post("/api/importacoes").attach("arquivo", latin1, { filename: "latin1.csv", contentType: "text/csv" });
    expect(resposta.status).toBe(422);
    expect(resposta.body.erros).toEqual([expect.objectContaining({ campo: "arquivo", gravidade: "critico", mensagem: expect.stringMatching(/UTF-8/) })]);
    expect(await contagens()).toEqual({ registros: 0, indicadores: 0 });
  });

  test("UTF-8 com BOM e quebras CRLF é aceito", async () => {
    const agente = await entrar("REGULACAO");
    const comBom = "\uFEFF" + CSV_DS_A.replace(/\r?\n/g, "\r\n");
    const resposta = await importar(agente, comBom);
    expect(resposta.status).toBe(201);
    expect(resposta.body.quantidade).toBe(7);
  });
});

describe("Limites e rotas", () => {
  test("arquivo acima de 5 MB → 413 com mensagem e nada gravado", async () => {
    const agente = await entrar("REGULACAO");
    const grande = Buffer.alloc(5 * 1024 * 1024 + 10, "a");
    const resposta = await agente.post("/api/importacoes").attach("arquivo", grande, { filename: "grande.csv", contentType: "text/csv" });
    expect(resposta.status).toBe(413);
    expect(await contagens()).toEqual({ registros: 0, indicadores: 0 });
  });

  test("campo multipart com outro nome → 400", async () => {
    const agente = await entrar("REGULACAO");
    const resposta = await agente.post("/api/importacoes").attach("outro", Buffer.from(CSV_DS_A), { filename: "a.csv" });
    expect(resposta.status).toBe(400);
  });

  test("rota inexistente da API → 404 sem detalhes", async () => {
    const resposta = await request(app).get("/api/nao-existe");
    expect(resposta.status).toBe(404);
    expect(resposta.body).toEqual({ erro: "Rota não encontrada." });
  });
});

describe("T-11 falha injetada entre a gravação do lote e o recálculo (RA-01, CA-06)", () => {
  test("o banco falha ao gravar os agregados: 500, nenhum registro novo e agregados anteriores intactos", async () => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_A)).status).toBe(201);
    const antes = await contagens();
    const indicadorAntes = await prisma.indicador.findFirst();

    // Envolve a transação real: o lote é gravado de verdade (registro.createMany) e a
    // falha acontece depois, ao gravar os indicadores recalculados.
    const transacaoOriginal = prisma.$transaction.bind(prisma);
    const comFalha = tx => new Proxy(tx, {
      get(alvo, prop) {
        if (prop === "indicador") {
          return new Proxy(alvo.indicador, {
            get(delegado, metodo) {
              if (metodo === "createMany") return async () => { throw Object.assign(new Error("falha injetada"), { code: "T11" }); };
              const valor = Reflect.get(delegado, metodo);
              return typeof valor === "function" ? valor.bind(delegado) : valor;
            }
          });
        }
        const valor = Reflect.get(alvo, prop);
        return typeof valor === "function" ? valor.bind(alvo) : valor;
      }
    });
    const espiao = jest.spyOn(prisma, "$transaction").mockImplementation((fn, opcoes) => transacaoOriginal(tx => fn(comFalha(tx)), opcoes));
    try {
      const resposta = await importar(agente, CSV_DS_A.replace(/^0001/gm, "0002"));
      expect(resposta.status).toBe(500);
      expect(resposta.body).toEqual({ erro: "Falha ao persistir o lote; a transação foi revertida.", detalhe: "T11" });
    } finally {
      espiao.mockRestore();
    }
    expect(await contagens()).toEqual(antes);
    expect(await prisma.registro.count({ where: { idRegistro: { startsWith: "0002" } } })).toBe(0);
    expect((await prisma.indicador.findFirst()).atualizadoEm).toEqual(indicadorAntes.atualizadoEm);
  });
});

describe("CA-07 concorrência", () => {
  test("duas importações simultâneas de lotes disjuntos: ambas aceitas e agregados consistentes", async () => {
    const agente = await entrar("REGULACAO");
    const outroLote = CSV_DS_A.replace(/^0001/gm, "0009").replace(/UBS Centro/g, "UBS Leste");
    const [a, b] = await Promise.all([importar(agente, CSV_DS_A), importar(agente, outroLote)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(await contagens()).toEqual({ registros: 14, indicadores: 2 });
    const indicadores = await prisma.indicador.findMany();
    expect(indicadores.map(i => i.filaAtiva)).toEqual([2, 2]);
  });

  test("duas decisões simultâneas para a mesma vaga: exatamente uma é registrada", async () => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_A)).status).toBe(201);
    const pedidos = Array.from({ length: 4 }, () => agente.post("/api/encaixes/000107/registrar").send({ registroId: "000101" }));
    const status = (await Promise.all(pedidos)).map(r => r.status).sort();
    expect(status).toEqual([201, 409, 409, 409]);
    expect(await prisma.sugestaoEncaixe.count({ where: { vagaId: "000107", decisao: "REGISTRADA" } })).toBe(1);
  });
});

describe("Encaixe: tela (PB09) e trilha de auditoria", () => {
  test("RF009.2 GET /api/encaixes traz a vaga, a sugestão, o critério e a lista ordenada de candidatas (DS-B)", async () => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_B)).status).toBe(201);
    const { sugestoes } = (await agente.get("/api/encaixes")).body;
    expect(sugestoes.map(s => [s.vagaId, s.registroId])).toEqual(ORACULO_B.encaixes.map(e => [e.vagaId, e.registroId]));
    const ortopedia = sugestoes.find(s => s.vagaId === "000307");
    expect(ortopedia).toMatchObject({ unidade: "UBS Centro", horarioAgendado: "11:00", funcionario: "PRF-021", criterio: CRITERIO, totalCandidatas: 5 });
    expect(ortopedia.candidatas.map(c => c.registroId)).toEqual(["000301", "000302", "000401", "000303", "000402"]);
    expect(sugestoes.find(s => s.vagaId === "000404")).toBeUndefined(); // horário não comprovado
  });

  test("RNF010 histórico lista as decisões com usuário, critério e data/hora", async () => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_B)).status).toBe(201);
    expect((await agente.post("/api/encaixes/000307/dispensar").send({ registroId: "000301" })).status).toBe(200);
    expect((await agente.post("/api/encaixes/000307/registrar").send({ registroId: "000302" })).status).toBe(201);
    const { decisoes } = (await agente.get("/api/encaixes/historico")).body;
    expect(decisoes).toHaveLength(2);
    expect(decisoes[0]).toMatchObject({ vagaId: "000307", registroId: "000302", decisao: "REGISTRADA", criterio: CRITERIO, usuarioPerfil: "REGULACAO" });
    expect(decisoes[1]).toMatchObject({ registroId: "000301", decisao: "DISPENSADA" });
    expect(decisoes.every(d => d.usuarioNome && d.criadoEm)).toBe(true);
  });

  test("CT25 vaga futura na importação, mas vencida no instante da consulta, não é sugerida", async () => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_A)).status).toBe(201); // referência 31/10; vaga 10/11
    const original = app.locals.agora;
    app.locals.agora = () => new Date("2026-11-11T00:00:00.000Z");
    try {
      expect((await agente.get("/api/encaixes")).body.sugestoes).toEqual([]);
      expect((await agente.post("/api/encaixes/000107/registrar").send({ registroId: "000101" })).status).toBe(409);
    } finally {
      app.locals.agora = original;
    }
  });

  test("Gestor não acessa o histórico de encaixes (403)", async () => {
    const gestor = await entrar("GESTOR");
    expect((await gestor.get("/api/encaixes/historico")).status).toBe(403);
  });
});
