// DS-B (data/ds-b.csv) e seu oráculo: DS-A + Ortopedia e Dermatologia em UBS Centro e UBS Norte.
const fs = require("fs");
const path = require("path");

const DIR_DADOS = path.join(__dirname, "../../../data");
const CSV_DS_B = fs.readFileSync(path.join(DIR_DADOS, "ds-b.csv"), "utf8");
const ORACULO_B = JSON.parse(fs.readFileSync(path.join(DIR_DADOS, "ds-b.oraculo.json"), "utf8"));

/** Compara os campos numéricos de `obtido` com `esperado` dentro da tolerância do oráculo. */
function conferir(obtido, esperado, tolerancia = ORACULO_B.tolerancia) {
  for (const [campo, valor] of Object.entries(esperado)) {
    if (typeof valor === "number") {
      if (obtido[campo] === null || Math.abs(obtido[campo] - valor) >= tolerancia) {
        throw new Error(`${campo}: esperado ${valor}, obtido ${obtido[campo]}`);
      }
    } else if (obtido[campo] !== valor) {
      throw new Error(`${campo}: esperado ${valor}, obtido ${obtido[campo]}`);
    }
  }
  return true;
}

module.exports = { CSV_DS_B, ORACULO_B, conferir };
