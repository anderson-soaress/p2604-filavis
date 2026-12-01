"use client";

import { useCallback, useEffect, useState } from "react";
import { requisicao, paraQuery, formatarDataHora, formatarNumero } from "../lib/api";
import { BarrasHorizontais, Cartao, SERIES_ESPERA } from "./Graficos";

const FILTROS_VAZIOS = {
  especialidade: "", unidade: "", competenciaDe: "", competenciaAte: "",
  profissional: "", sala: "", horarioDe: "", horarioAte: ""
};

const dias = valor => (valor === null || valor === undefined ? null : `${formatarNumero(valor)} dias`);
const pct = valor => (valor === null || valor === undefined ? null : `${formatarNumero(valor)}%`);

function Selecao({ rotulo, valor, opcoes, aoMudar, todos = "Todas" }) {
  return (
    <label className="campo">
      <span>{rotulo}</span>
      <select value={valor} onChange={e => aoMudar(e.target.value)}>
        <option value="">{todos}</option>
        {opcoes.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

// RF004.1 (período, especialidade, unidade) e RF004.2 (profissional, sala e horário só
// quando os dados importados têm essas colunas, CT10).
function PainelFiltros({ opcoes, filtros, setFiltros, aplicar, limpar }) {
  const muda = campo => valor => setFiltros(f => ({ ...f, [campo]: valor }));
  const cond = opcoes?.condicionais || {};
  return (
    <form className="filtros" onSubmit={e => { e.preventDefault(); aplicar(); }}>
      <Selecao rotulo="Especialidade" valor={filtros.especialidade} opcoes={opcoes?.especialidades || []} aoMudar={muda("especialidade")} />
      <Selecao rotulo="Unidade" valor={filtros.unidade} opcoes={opcoes?.unidades || []} aoMudar={muda("unidade")} />
      <Selecao rotulo="Competência de" valor={filtros.competenciaDe} opcoes={opcoes?.competencias || []} aoMudar={muda("competenciaDe")} todos="Início" />
      <Selecao rotulo="até" valor={filtros.competenciaAte} opcoes={opcoes?.competencias || []} aoMudar={muda("competenciaAte")} todos="Fim" />
      {cond.profissional && <Selecao rotulo="Profissional" valor={filtros.profissional} opcoes={opcoes.profissionais} aoMudar={muda("profissional")} todos="Todos" />}
      {cond.sala && <Selecao rotulo="Sala" valor={filtros.sala} opcoes={opcoes.salas} aoMudar={muda("sala")} />}
      {cond.horario && (
        <>
          <label className="campo"><span>Horário de</span><input type="time" value={filtros.horarioDe} onChange={e => muda("horarioDe")(e.target.value)} /></label>
          <label className="campo"><span>até</span><input type="time" value={filtros.horarioAte} onChange={e => muda("horarioAte")(e.target.value)} /></label>
        </>
      )}
      <div className="acoes-filtro">
        <button type="submit">Aplicar filtros</button>
        <button type="button" className="secundario" onClick={limpar}>Limpar</button>
      </div>
      {opcoes && !cond.profissional && !cond.sala && !cond.horario &&
        <p className="muted nota">Filtros de profissional, sala e horário aparecem quando os dados importados têm essas colunas.</p>}
    </form>
  );
}

export default function Dashboard({ aoErro, versao }) {
  const [opcoes, setOpcoes] = useState(null);
  const [filtros, setFiltros] = useState(FILTROS_VAZIOS);
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async (aplicados) => {
    setCarregando(true);
    try {
      const [painel, opc] = await Promise.all([
        requisicao(`/api/dashboard${paraQuery(aplicados)}`),
        requisicao("/api/dashboard/filtros")
      ]);
      setDados(painel);
      setOpcoes(opc);
    } catch (erro) {
      aoErro(erro);
    } finally {
      setCarregando(false);
    }
  }, [aoErro]);

  useEffect(() => { carregar(FILTROS_VAZIOS); }, [carregar, versao]);

  if (!dados) return <section className="card"><p className="muted">{carregando ? "Carregando indicadores…" : "Sem dados."}</p></section>;

  if (!dados.dataReferencia) {
    return (
      <section className="card vazio">
        <h2>Nenhum dado importado</h2>
        <p className="muted">Os indicadores aparecem depois da primeira importação aceita. Nenhum valor fictício é exibido.</p>
      </section>
    );
  }

  const { totais, porEspecialidade, porUnidade, indicadores } = dados;
  const gargalo = porEspecialidade.find(e => e.esperaReferencia !== null);
  const linhasEsp = porEspecialidade.map(e => ({
    rotulo: e.especialidade, ...e, destaque: gargalo && e.especialidade === gargalo.especialidade ? "maior espera" : null
  }));
  const linhasUnid = porUnidade.map(u => ({ rotulo: u.unidade, ...u }));

  return (
    <>
      <section className="card">
        <div className="cabecalho-secao">
          <h2>Indicadores da fila</h2>
          <p className="referencia">
            Data de referência: <strong>{formatarDataHora(dados.dataReferencia)}</strong>
            <span className="muted"> · consulta em {formatarDataHora(dados.consultadoEm)}</span>
            {dados.origem === "registros" && <span className="selo neutro">recorte calculado sobre os agendamentos</span>}
          </p>
        </div>
        <PainelFiltros opcoes={opcoes} filtros={filtros} setFiltros={setFiltros}
          aplicar={() => carregar(filtros)}
          limpar={() => { setFiltros(FILTROS_VAZIOS); carregar(FILTROS_VAZIOS); }} />
      </section>

      <section className="cartoes" aria-label="Resumo do recorte">
        <Cartao titulo="Fila ativa" valor={totais.filaAtiva} detalhe="solicitações aguardando" />
        <Cartao titulo="Espera atual" valor={dias(totais.esperaReferencia) ?? "não calculável"}
          detalhe={totais.esperaReferencia === null ? "fila vazia" : "média na data de referência"} />
        <Cartao titulo="Espera estimada hoje" valor={dias(totais.esperaEstimada) ?? "não calculável"} detalhe="estimada: referência + dias decorridos" />
        <Cartao titulo="Espera histórica" valor={dias(totais.esperaHistorica) ?? "sem dados no período"} detalhe="solicitação → atendimento" />
        <Cartao titulo="Absenteísmo" valor={pct(totais.absenteismo) ?? "sem dados"} detalhe={`${totais.faltas} faltas em ${totais.atendidos + totais.faltas} agendamentos realizados`} />
        <Cartao titulo="Capacidade" valor={totais.capacidade} detalhe="vagas ofertadas no período" />
      </section>

      {gargalo && (
        <p className="destaque-gargalo" role="status">
          Maior espera atual: <strong>{gargalo.especialidade}</strong> ({dias(gargalo.esperaReferencia)}, {gargalo.filaAtiva} na fila).
        </p>
      )}

      <section className="card graficos">
        <BarrasHorizontais titulo="Espera por especialidade" descricao="ordenado da maior para a menor espera atual"
          linhas={linhasEsp} series={SERIES_ESPERA} unidade=" dias" vazio="não calculável" />
        <div className="graficos-par">
          <BarrasHorizontais titulo="Fila ativa por especialidade" linhas={linhasEsp}
            series={[{ chave: "filaAtiva", nome: "Fila ativa", cor: "var(--serie-1)" }]} casas={0} />
          <BarrasHorizontais titulo="Absenteísmo por especialidade" descricao="faltou ÷ (atendido + faltou)" linhas={linhasEsp}
            series={[{ chave: "absenteismo", nome: "Absenteísmo", cor: "var(--serie-1)" }]} unidade="%" />
        </div>
        {linhasUnid.length > 1 &&
          <BarrasHorizontais titulo="Espera por unidade" linhas={linhasUnid} series={SERIES_ESPERA} unidade=" dias" vazio="não calculável" />}
      </section>

      <section className="card">
        <h3>Tabela detalhada</h3>
        <div className="tabela-rolagem">
          <table>
            <thead>
              <tr><th>Especialidade</th><th>Unidade</th><th>Competência</th><th>Fila</th><th>Espera atual</th>
                <th>Espera estimada</th><th>Espera histórica</th><th>Absenteísmo</th><th>Capacidade</th></tr>
            </thead>
            <tbody>
              {indicadores.map(i => (
                <tr key={`${i.especialidade}|${i.unidade}|${i.competencia}`}>
                  <td>{i.especialidade}</td><td>{i.unidade}</td><td>{i.competencia}</td><td className="num">{i.filaAtiva}</td>
                  <td className="num">{dias(i.esperaReferencia) ?? <span className="muted">não calculável</span>}</td>
                  <td className="num">{dias(i.esperaEstimada) ?? <span className="muted">não calculável</span>}</td>
                  <td className="num">{dias(i.esperaHistorica) ?? <span className="muted">sem dados</span>}</td>
                  <td className="num">{pct(i.absenteismo) ?? <span className="muted">sem dados</span>}</td>
                  <td className="num">{i.capacidade}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {indicadores.length === 0 && <p className="muted">Nenhum dado para o recorte selecionado.</p>}
      </section>
    </>
  );
}
