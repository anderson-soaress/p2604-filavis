"use client";

import { useState } from "react";
import { formatarNumero } from "../lib/api";

// Barras horizontais com um eixo único, rótulo direto do valor e tooltip ao passar o mouse.
// Séries: cores fixas por papel (nunca pela posição), legenda sempre visível com >= 2 séries.
export const SERIES_ESPERA = [
  { chave: "esperaReferencia", nome: "Espera atual (na referência)", cor: "var(--serie-1)" },
  { chave: "esperaEstimada", nome: "Espera estimada hoje", cor: "var(--serie-2)" },
  { chave: "esperaHistorica", nome: "Espera histórica (atendidos)", cor: "var(--serie-3)" }
];

function Legenda({ series }) {
  if (series.length < 2) return null;
  return (
    <ul className="legenda" aria-label="Legenda">
      {series.map(s => <li key={s.chave}><span className="amostra" style={{ background: s.cor }} />{s.nome}</li>)}
    </ul>
  );
}

/**
 * @param linhas [{ rotulo, ...valores }]
 * @param series [{ chave, nome, cor }]
 * @param unidade sufixo do valor (" dias", "%")
 * @param vazio texto para valor null ("não calculável", "sem dados")
 */
export function BarrasHorizontais({ titulo, descricao, linhas, series, unidade = "", casas = 1, vazio = "sem dados" }) {
  const [foco, setFoco] = useState(null);
  const maximo = Math.max(1, ...linhas.flatMap(l => series.map(s => l[s.chave] ?? 0)));
  return (
    <figure className="grafico">
      <figcaption>
        <strong>{titulo}</strong>
        {descricao && <span className="muted"> — {descricao}</span>}
      </figcaption>
      <Legenda series={series} />
      <div className="barras" role="list">
        {linhas.map(linha => (
          <div className="grupo" role="listitem" key={linha.rotulo}>
            <div className="rotulo-grupo">{linha.rotulo}{linha.destaque && <span className="selo">{linha.destaque}</span>}</div>
            {series.map(s => {
              const valor = linha[s.chave];
              const id = `${linha.rotulo}|${s.chave}`;
              const texto = valor === null || valor === undefined ? vazio : `${formatarNumero(valor, casas)}${unidade}`;
              return (
                <div className="linha-barra" key={s.chave}
                  onMouseEnter={() => setFoco(id)} onMouseLeave={() => setFoco(null)}
                  onFocus={() => setFoco(id)} onBlur={() => setFoco(null)} tabIndex={0}
                  aria-label={`${linha.rotulo}, ${s.nome}: ${texto}`}>
                  <div className="trilho">
                    {valor !== null && valor !== undefined &&
                      <div className="barra" style={{ width: `${Math.max(0.5, (valor / maximo) * 100)}%`, background: s.cor }} />}
                    <span className={valor === null || valor === undefined ? "valor vazio" : "valor"}>{texto}</span>
                  </div>
                  {foco === id && <div className="tooltip" role="tooltip"><strong>{linha.rotulo}</strong><br />{s.nome}: {texto}</div>}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </figure>
  );
}

export function Cartao({ titulo, valor, detalhe, alerta }) {
  return (
    <div className={`cartao${alerta ? " alerta" : ""}`}>
      <span className="cartao-titulo">{titulo}</span>
      <span className="cartao-valor">{valor}</span>
      {detalhe && <span className="cartao-detalhe">{detalhe}</span>}
    </div>
  );
}
