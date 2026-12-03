// DT-17: relógio da aplicação fixável por FILAVIS_DATA_REFERENCIA (somente demonstração; sem banco).
const { criarRelogio } = require("../../src/config/relogio");

const novoLog = () => ({ info: jest.fn(), aviso: jest.fn(), erro: jest.fn() });

describe("DT-17 relógio da aplicação", () => {
  test("DT-17 sem variável devolve a data real e não avisa", () => {
    const log = novoLog();
    const agora = criarRelogio({}, log);
    expect(Math.abs(agora().getTime() - Date.now())).toBeLessThan(1000);
    expect(agora.dataReferenciaFixa).toBeNull();
    expect(criarRelogio({ FILAVIS_DATA_REFERENCIA: "  " }, log).dataReferenciaFixa).toBeNull();
    expect(log.aviso).not.toHaveBeenCalled();
  });

  test("DT-17 2026-10-31 fixa o relógio em 2026-10-31T00:00:00.000Z", () => {
    const agora = criarRelogio({ FILAVIS_DATA_REFERENCIA: "2026-10-31" }, novoLog());
    expect(agora().toISOString()).toBe("2026-10-31T00:00:00.000Z");
    expect(agora.dataReferenciaFixa).toBe("2026-10-31T00:00:00.000Z");
  });

  test("DT-17 ISO 8601 completo terminado em Z é aceito", () => {
    const agora = criarRelogio({ FILAVIS_DATA_REFERENCIA: "2026-10-31T12:30:00.000Z" }, novoLog());
    expect(agora().toISOString()).toBe("2026-10-31T12:30:00.000Z");
    expect(criarRelogio({ FILAVIS_DATA_REFERENCIA: "2026-10-31T12:30:00Z" }, novoLog())().toISOString())
      .toBe("2026-10-31T12:30:00.000Z");
  });

  test.each(["2026-02-31", "31/10/2026", "2026-10-31T12:30:00", "2026-10-31T12:30:00-03:00", "2026-02-31T00:00:00Z", "amanhã"])(
    "DT-17 valor inválido %s lança erro com o formato esperado",
    valor => {
      expect(() => criarRelogio({ FILAVIS_DATA_REFERENCIA: valor }, novoLog())).toThrow(/AAAA-MM-DD/);
    }
  );

  test("DT-17 variável definida em produção lança erro", () => {
    expect(() => criarRelogio({ NODE_ENV: "production", FILAVIS_DATA_REFERENCIA: "2026-10-31" }, novoLog()))
      .toThrow(/produção/);
  });

  test("DT-17 variável definida emite o aviso relogio_fixo_ativo uma vez", () => {
    const log = novoLog();
    const agora = criarRelogio({ FILAVIS_DATA_REFERENCIA: "2026-10-31" }, log);
    agora();
    agora();
    expect(log.aviso).toHaveBeenCalledTimes(1);
    expect(log.aviso).toHaveBeenCalledWith("relogio_fixo_ativo", { dataReferencia: "2026-10-31T00:00:00.000Z" });
  });

  test("DT-17 duas chamadas devolvem instâncias diferentes com o mesmo valor", () => {
    const agora = criarRelogio({ FILAVIS_DATA_REFERENCIA: "2026-10-31" }, novoLog());
    const a = agora();
    const b = agora();
    expect(a).not.toBe(b);
    expect(a.getTime()).toBe(b.getTime());
  });

  test("DT-17 mutar a data devolvida não altera a chamada seguinte", () => {
    const agora = criarRelogio({ FILAVIS_DATA_REFERENCIA: "2026-10-31" }, novoLog());
    agora().setUTCFullYear(1999);
    expect(agora().toISOString()).toBe("2026-10-31T00:00:00.000Z");
  });
});
