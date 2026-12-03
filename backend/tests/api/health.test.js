// GET /health: sem autenticação, só status e relogioFixo (DT-17); nenhum outro dado de configuração.
const { app, prisma, request } = require("./helpers");
const { criarRelogio } = require("../../src/config/relogio");

const relogioDosTestes = app.locals.agora;
afterEach(() => { app.locals.agora = relogioDosTestes; });
afterAll(() => prisma.$disconnect());

describe("DT-17 GET /health", () => {
  test("DT-17 sem FILAVIS_DATA_REFERENCIA relogioFixo é null", async () => {
    app.locals.agora = criarRelogio({});
    const resposta = await request(app).get("/health");
    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual({ status: "ok", sistema: "FilaVis API", relogioFixo: null });
  });

  test("DT-17 com relógio fixo relogioFixo mostra a data ISO", async () => {
    app.locals.agora = criarRelogio({ FILAVIS_DATA_REFERENCIA: "2026-10-31" }, { aviso: () => {} });
    const resposta = await request(app).get("/health");
    expect(resposta.status).toBe(200);
    expect(resposta.body.relogioFixo).toBe("2026-10-31T00:00:00.000Z");
  });
});
