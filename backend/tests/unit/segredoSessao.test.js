// RA-08 / DT-11: SESSION_SECRET obrigatório e forte em produção (sem banco).
const { obterSegredoSessao } = require("../../src/config/segredoSessao");

const novoLog = () => ({ info: jest.fn(), aviso: jest.fn(), erro: jest.fn() });
const SEGREDO_VALIDO = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4"; // 48 caracteres

describe("RA-08/DT-11 segredo da sessão", () => {
  test("RA-08/DT-11 produção sem SESSION_SECRET lança erro", () => {
    expect(() => obterSegredoSessao({ NODE_ENV: "production" }, novoLog())).toThrow(/SESSION_SECRET não definido/);
    expect(() => obterSegredoSessao({ NODE_ENV: "production", SESSION_SECRET: "   " }, novoLog())).toThrow(/não definido/);
  });

  test("RA-08/DT-11 produção com segredo curto lança erro", () => {
    expect(() => obterSegredoSessao({ NODE_ENV: "production", SESSION_SECRET: "curto-demais-123" }, novoLog()))
      .toThrow(/pelo menos 32 caracteres/);
  });

  test("RA-08/DT-11 produção com valor de exemplo lança erro", () => {
    for (const exemplo of ["troque-por-um-valor-aleatorio-longo", "somente-desenvolvimento"]) {
      expect(() => obterSegredoSessao({ NODE_ENV: "production", SESSION_SECRET: exemplo }, novoLog()))
        .toThrow(/valor de exemplo/);
    }
  });

  test("RA-08/DT-11 produção com segredo de 32+ caracteres retorna o valor", () => {
    const log = novoLog();
    expect(obterSegredoSessao({ NODE_ENV: "production", SESSION_SECRET: SEGREDO_VALIDO }, log)).toBe(SEGREDO_VALIDO);
    expect(log.aviso).not.toHaveBeenCalled();
  });

  test("RA-08/DT-11 a mensagem de erro não contém o segredo informado", () => {
    const segredo = "meu-segredo-curto-x9";
    let mensagem = "";
    try {
      obterSegredoSessao({ NODE_ENV: "production", SESSION_SECRET: segredo }, novoLog());
    } catch (erro) {
      mensagem = erro.message;
    }
    expect(mensagem).not.toBe("");
    expect(mensagem).not.toContain(segredo);
  });

  test("RA-08/DT-11 teste sem variável retorna um segredo e não lança", () => {
    const log = novoLog();
    const segredo = obterSegredoSessao({ NODE_ENV: "test" }, log);
    expect(typeof segredo).toBe("string");
    expect(segredo.length).toBeGreaterThan(0);
    expect(log.aviso).not.toHaveBeenCalled();
  });

  test("RA-08/DT-11 desenvolvimento sem variável usa o fallback e avisa uma vez, sem o valor", () => {
    const log = novoLog();
    const segredo = obterSegredoSessao({ NODE_ENV: "development" }, log);
    expect(segredo).toBe("somente-desenvolvimento");
    expect(log.aviso).toHaveBeenCalledTimes(1);
    expect(log.aviso.mock.calls[0][0]).toBe("session_secret_ausente");
    expect(JSON.stringify(log.aviso.mock.calls[0][1])).not.toContain(segredo);
  });

  test("RA-08/DT-11 desenvolvimento com variável retorna o valor sem aviso", () => {
    const log = novoLog();
    expect(obterSegredoSessao({ SESSION_SECRET: "segredo-local" }, log)).toBe("segredo-local");
    expect(log.aviso).not.toHaveBeenCalled();
  });
});
