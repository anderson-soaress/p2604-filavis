const { prisma, prepararBanco, limpar, entrar, importar, contagens } = require("./helpers");
const { CSV_DS_A, ORACULO, alterar, removerColunas, adicionarColuna, acrescentar } = require("../helpers/dsA");
const { CSV_DS_B } = require("../helpers/dsB");
const { MENSAGEM_CONFLITO } = require("../../src/services/servicoImportacao");

beforeAll(prepararBanco);
beforeEach(limpar);
afterAll(() => prisma.$disconnect());

describe("POST /api/importacoes", () => {
  test("CT01 importa o DS-A: 7 registros, 0 críticos e indicadores do oráculo", async () => {
    const agente = await entrar("REGULACAO");
    const resposta = await importar(agente, CSV_DS_A);
    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({ quantidade: 7, indicadores: 1 });
    expect(resposta.body.resumo.critico).toBe(0);
    expect(await contagens()).toEqual({ registros: 7, indicadores: 1 });

    const vaga = await prisma.registro.findUnique({ where: { idRegistro: "000107" } });
    expect(vaga.horarioComprovado).toBe(true);
    const indicador = await prisma.indicador.findFirst();
    expect(indicador.filaAtiva).toBe(ORACULO.indicadores.filaAtiva);
    expect(Math.abs(indicador.esperaReferencia - ORACULO.indicadores.esperaReferencia)).toBeLessThan(ORACULO.tolerancia);
  });

  test("CT01 sem coluna opcional: aceito com 1 informativo na resposta", async () => {
    const agente = await entrar("REGULACAO");
    const resposta = await importar(agente, removerColunas(["sala"]));
    expect(resposta.status).toBe(201);
    expect(resposta.body.resumo).toEqual({ critico: 0, aviso: 0, informativo: 1 });
  });

  // Lote rejeitado: nada pode mudar no banco. Começamos com o DS-A já importado
  // para que "antes" tenha dados. Os lotes rejeitados usam ids novos (0002xx), então
  // só não chegam ao banco porque o validador os barrou.
  const loteNovo = CSV_DS_A.replace(/^0001/gm, "0002");
  const rejeitados = [
    ["CT02 sem competencia", removerColunas(["competencia"], loteNovo)],
    ["CT03 data 01/10/2026", alterar("000201", { data_solicitacao: "01/10/2026" }, loteNovo)],
    ["CT04 id duplicado", acrescentar({
      id_registro: "000202", especialidade: "Cardiologia", unidade: "UBS Centro", data_solicitacao: "2026-10-22",
      status: "aguardando", competencia: "2026-10", vagas_ofertadas_periodo: "40"
    }, loteNovo)],
    ["CT05 coluna CPF", adicionarColuna("CPF", "x", loteNovo)],
    ["CT06 status remarcado", alterar("000202", { status: "remarcado" }, loteNovo)],
    ["CT07 atendido sem data_atendimento", alterar("000203", { data_atendimento: "" }, loteNovo)],
    ["CT08 oferta 35", alterar("000204", { vagas_ofertadas_periodo: "35" }, loteNovo)]
  ];

  test("lote com ids novos (controle) seria aceito sem as alterações", async () => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, loteNovo)).status).toBe(201);
    expect((await contagens()).registros).toBe(7);
  });

  test.each(rejeitados)("%s via API: 422 e contagens inalteradas (rollback)", async (_nome, csv) => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_A)).status).toBe(201);
    const antes = await contagens();
    const indicadorAntes = await prisma.indicador.findFirst();

    const resposta = await importar(agente, csv);
    expect(resposta.status).toBe(422);
    expect(resposta.body.resumo.critico).toBeGreaterThan(0);
    expect(resposta.body.erros.every(e => e.linha && e.campo && e.gravidade)).toBe(true);

    expect(await contagens()).toEqual(antes);
    expect(await prisma.registro.count({ where: { idRegistro: { startsWith: "0002" } } })).toBe(0);
    expect((await prisma.indicador.findFirst()).atualizadoEm).toEqual(indicadorAntes.atualizadoEm);
  });

  // ADR-04 / RF001.4: id_registro já gravado → 409 com relatório por linha, nada gravado.
  const conflito = linha => ({ linha, campo: "id_registro", gravidade: "critico", mensagem: MENSAGEM_CONFLITO });
  const CORPO_CONFLITO = {
    erro: "Há id_registro já importado; nada foi gravado (ADR-04).",
    mensagem: "Lote rejeitado; nenhum registro foi persistido."
  };

  async function comDsAImportado() {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_A)).status).toBe(201);
    return { agente, antes: await contagens(), indicadorAntes: await prisma.indicador.findFirst() };
  }

  test("RF001.4 reimportar lote com 1 id já gravado: 409 com a linha e o campo, contagens inalteradas", async () => {
    const { agente, antes, indicadorAntes } = await comDsAImportado();
    const [cabecalho, , , , , linha000105] = CSV_DS_A.trim().split(/\r?\n/);
    const resposta = await importar(agente, [cabecalho, linha000105, ""].join("\n"));
    expect(resposta.status).toBe(409);
    expect(resposta.body).toEqual({ ...CORPO_CONFLITO, erros: [conflito(2)], resumo: { critico: 1, aviso: 0, informativo: 0 } });
    expect(await contagens()).toEqual(antes);
    expect((await prisma.indicador.findFirst()).atualizadoEm).toEqual(indicadorAntes.atualizadoEm);
  });

  test("RF001.4 lote com 3 ids já gravados em linhas diferentes: 3 entradas com as linhas corretas", async () => {
    const { agente, antes } = await comDsAImportado();
    // loteNovo: 000201 é a linha 2 … 000207 a linha 8.
    let lote = loteNovo;
    for (const id of ["000202", "000204", "000206"]) lote = alterar(id, { id_registro: id.replace(/^0002/, "0001") }, lote);
    const resposta = await importar(agente, lote);
    expect(resposta.status).toBe(409);
    expect(resposta.body.erros).toEqual([conflito(3), conflito(5), conflito(7)]);
    expect(resposta.body.resumo.critico).toBe(3);
    expect(resposta.body.truncado).toBeUndefined();
    expect(await contagens()).toEqual(antes);
    expect(await prisma.registro.count({ where: { idRegistro: { startsWith: "0002" } } })).toBe(0);
  });

  test("ADR-04 id já importado junto com linhas novas válidas: 409, rollback total e contagens inalteradas", async () => {
    const { agente, antes, indicadorAntes } = await comDsAImportado();
    // Lote válido para o validador: 000201–000207 são novos, mas 000101 (linha 9) já existe
    // no banco. Nenhuma das 8 linhas pode ficar gravada.
    const misto = acrescentar({
      id_registro: "000101", especialidade: "Cardiologia", unidade: "UBS Centro", data_solicitacao: "2026-10-01",
      status: "aguardando", competencia: "2026-10", vagas_ofertadas_periodo: "40"
    }, loteNovo);
    const resposta = await importar(agente, misto);
    expect(resposta.status).toBe(409);
    expect(resposta.body).toEqual({ ...CORPO_CONFLITO, erros: [conflito(9)], resumo: { critico: 1, aviso: 0, informativo: 0 } });
    expect(await contagens()).toEqual(antes);
    expect(await prisma.registro.count({ where: { idRegistro: { startsWith: "0002" } } })).toBe(0);
    expect((await prisma.indicador.findFirst()).atualizadoEm).toEqual(indicadorAntes.atualizadoEm);
  });

  test("RF001.4 reimportar o DS-B: 29 conflitos (linhas 2 a 30) e o aviso do validador na mesma resposta", async () => {
    const agente = await entrar("REGULACAO");
    expect((await importar(agente, CSV_DS_B)).status).toBe(201);
    const antes = await contagens();
    const resposta = await importar(agente, CSV_DS_B);
    expect(resposta.status).toBe(409);
    expect(resposta.body.resumo).toEqual({ critico: 29, aviso: 1, informativo: 0 });
    const criticos = resposta.body.erros.filter(e => e.gravidade === "critico");
    expect(criticos).toEqual(Array.from({ length: 29 }, (_, i) => conflito(i + 2)));
    expect(resposta.body.erros.filter(e => e.gravidade === "aviso")).toEqual([
      expect.objectContaining({ linha: 22, campo: "horario_agendado", gravidade: "aviso" })
    ]);
    expect(await contagens()).toEqual(antes);
  });

  test("ADR-04 rede de segurança: P2002 inesperado na gravação ainda responde 409 genérico e reverte tudo", async () => {
    const { agente, antes } = await comDsAImportado();
    // A consulta prévia é cegada (não acha nada), então a unicidade do banco é quem barra o lote.
    const transacaoOriginal = prisma.$transaction.bind(prisma);
    const semConsultaPrevia = tx => new Proxy(tx, {
      get(alvo, prop) {
        if (prop === "registro") {
          return new Proxy(alvo.registro, {
            get(delegado, metodo) {
              if (metodo === "findMany") return async args => (args?.where?.idRegistro ? [] : delegado.findMany(args));
              const valor = Reflect.get(delegado, metodo);
              return typeof valor === "function" ? valor.bind(delegado) : valor;
            }
          });
        }
        const valor = Reflect.get(alvo, prop);
        return typeof valor === "function" ? valor.bind(alvo) : valor;
      }
    });
    const espiao = jest.spyOn(prisma, "$transaction").mockImplementation((fn, opcoes) => transacaoOriginal(tx => fn(semConsultaPrevia(tx)), opcoes));
    try {
      const misto = acrescentar({
        id_registro: "000101", especialidade: "Cardiologia", unidade: "UBS Centro", data_solicitacao: "2026-10-01",
        status: "aguardando", competencia: "2026-10", vagas_ofertadas_periodo: "40"
      }, loteNovo);
      const resposta = await importar(agente, misto);
      expect(resposta.status).toBe(409);
      expect(resposta.body).toEqual({
        erro: "Há id_registro já importado; a transação foi revertida e nada foi gravado (ADR-04).",
        detalhe: "P2002"
      });
    } finally {
      espiao.mockRestore();
    }
    expect(await contagens()).toEqual(antes);
    expect(await prisma.registro.count({ where: { idRegistro: { startsWith: "0002" } } })).toBe(0);
  });

  test("sem arquivo: 400", async () => {
    const agente = await entrar("REGULACAO");
    expect((await agente.post("/api/importacoes")).status).toBe(400);
  });
});
