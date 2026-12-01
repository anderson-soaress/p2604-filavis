// Cadastro de referência sintético (RF007/RN05), usado pelo seed e pelos testes.
// diaSemana: 0 = domingo ... 6 = sábado. Faixa [horaInicio, horaFim), HH:MM.
// P3: só PRF-017. P4 (DT-15): mais profissionais, unidades e dias, para o DS-B e a demo.
const DISPONIBILIDADES = [
  { codigoProfissional: "PRF-017", unidade: "UBS Centro", diaSemana: 2, horaInicio: "13:00", horaFim: "17:00" },
  { codigoProfissional: "PRF-017", unidade: "UBS Centro", diaSemana: 4, horaInicio: "08:00", horaFim: "12:00" },
  { codigoProfissional: "PRF-018", unidade: "UBS Norte", diaSemana: 4, horaInicio: "08:00", horaFim: "12:00" },
  { codigoProfissional: "PRF-021", unidade: "UBS Centro", diaSemana: 1, horaInicio: "08:00", horaFim: "12:00" },
  { codigoProfissional: "PRF-021", unidade: "UBS Norte", diaSemana: 3, horaInicio: "13:00", horaFim: "18:00" },
  { codigoProfissional: "PRF-033", unidade: "UBS Norte", diaSemana: 5, horaInicio: "07:00", horaFim: "11:00" },
  { codigoProfissional: "PRF-033", unidade: "UBS Centro", diaSemana: 5, horaInicio: "13:00", horaFim: "17:00" }
];

module.exports = { DISPONIBILIDADES };
