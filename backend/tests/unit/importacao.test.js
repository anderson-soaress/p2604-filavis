// Testes unitários da consulta prévia de id_registro já gravado (ADR-04, RF001.4), sem banco.
const {
  buscarIdsExistentes, montarRelatorioConflito, TAMANHO_BLOCO_IDS, LIMITE_CONFLITOS, MENSAGEM_CONFLITO
} = require("../../src/services/servicoImportacao");

/** Transação falsa: registro.findMany responde com os ids de `gravados` presentes no bloco. */
function txFalsa(gravados) {
  const conjunto = new Set(gravados);
  const consultas = [];
  return {
    consultas,
    registro: {
      findMany: async ({ where, select }) => {
        consultas.push({ ids: where.idRegistro.in, select });
        return where.idRegistro.in.filter(id => conjunto.has(id)).map(idRegistro => ({ idRegistro }));
      }
    }
  };
}

const conflito = linha => ({ linha, campo: "id_registro", gravidade: "critico", mensagem: MENSAGEM_CONFLITO });

describe("ADR-04 buscarIdsExistentes — consulta em blocos", () => {
  test("constantes do serviço: blocos de 5.000 ids e relatório limitado a 200 conflitos", () => {
    expect(TAMANHO_BLOCO_IDS).toBe(5000);
    expect(LIMITE_CONFLITOS).toBe(200);
  });

  test("ids em blocos diferentes são encontrados, com a linha do CSV (cabeçalho = 1) e na ordem do lote", async () => {
    const ids = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"];
    const tx = txFalsa(["a2", "a5", "a7", "fora-do-lote"]);
    const encontrados = await buscarIdsExistentes(tx, ids, 3);
    expect(encontrados).toEqual([{ linha: 3, idRegistro: "a2" }, { linha: 6, idRegistro: "a5" }, { linha: 8, idRegistro: "a7" }]);
    // Uma consulta por bloco (não por linha), só com o campo necessário.
    expect(tx.consultas.map(c => c.ids)).toEqual([["a1", "a2", "a3"], ["a4", "a5", "a6"], ["a7"]]);
    expect(tx.consultas.every(c => c.select.idRegistro === true && Object.keys(c.select).length === 1)).toBe(true);
  });

  test("sem ids gravados: lista vazia; lote vazio não consulta o banco", async () => {
    const tx = txFalsa([]);
    expect(await buscarIdsExistentes(tx, ["b1", "b2"], 1)).toEqual([]);
    expect(tx.consultas).toHaveLength(2);
    const vazio = txFalsa(["b1"]);
    expect(await buscarIdsExistentes(vazio, [])).toEqual([]);
    expect(vazio.consultas).toHaveLength(0);
  });

  test("tamanho de bloco padrão: 12.000 ids viram 3 consultas", async () => {
    const ids = Array.from({ length: 12000 }, (_, i) => `id${i}`);
    const tx = txFalsa(["id0", "id11999"]);
    expect(await buscarIdsExistentes(tx, ids)).toEqual([{ linha: 2, idRegistro: "id0" }, { linha: 12001, idRegistro: "id11999" }]);
    expect(tx.consultas.map(c => c.ids.length)).toEqual([5000, 5000, 2000]);
  });
});

describe("RF001.4 montarRelatorioConflito — corpo do 409 no formato da rejeição 422", () => {
  const aviso = { linha: 4, campo: "horario_agendado", gravidade: "aviso", mensagem: "Horário agendado fora da faixa." };
  const informativo = { linha: 1, campo: "sala", gravidade: "informativo", mensagem: "Colunas opcionais ausentes (sala)." };

  test("conflitos como críticos de id_registro, junto com avisos e informativos do validador, ordenados por linha", () => {
    const corpo = montarRelatorioConflito([{ linha: 2, idRegistro: "x" }, { linha: 5, idRegistro: "y" }], [aviso, informativo]);
    expect(corpo).toEqual({
      erro: "Há id_registro já importado; nada foi gravado (ADR-04).",
      mensagem: "Lote rejeitado; nenhum registro foi persistido.",
      erros: [informativo, conflito(2), aviso, conflito(5)],
      resumo: { critico: 2, aviso: 1, informativo: 1 }
    });
    expect(corpo.truncado).toBeUndefined();
    // O id não vai para a mensagem nem para o corpo (só a linha).
    expect(JSON.stringify(corpo)).not.toMatch(/"x"|"y"/);
  });

  test("mais conflitos que o limite: lista cortada, truncado = true e resumo.critico com o total real", () => {
    const conflitos = Array.from({ length: 7 }, (_, i) => ({ linha: i + 2, idRegistro: `id${i}` }));
    const corpo = montarRelatorioConflito(conflitos, [aviso], 3);
    expect(corpo.erros.filter(e => e.gravidade === "critico")).toEqual([conflito(2), conflito(3), conflito(4)]);
    expect(corpo.erros).toContainEqual(aviso);
    expect(corpo.truncado).toBe(true);
    expect(corpo.resumo).toEqual({ critico: 7, aviso: 1, informativo: 0 });
  });

  test("exatamente no limite não é truncado; o limite padrão é 200", () => {
    const conflitos = n => Array.from({ length: n }, (_, i) => ({ linha: i + 2, idRegistro: `id${i}` }));
    expect(montarRelatorioConflito(conflitos(3), [], 3).truncado).toBeUndefined();
    const grande = montarRelatorioConflito(conflitos(250));
    expect(grande.erros).toHaveLength(200);
    expect(grande.truncado).toBe(true);
    expect(grande.resumo.critico).toBe(250);
  });
});
