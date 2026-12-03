-- P4: "sem dados" passa a ser NULL (P1 RF002, exceções) e os indicadores guardam
-- atendidos/faltas para combinar recortes (filtros) sem voltar aos registros.
ALTER TABLE "Indicador" ALTER COLUMN "esperaHistorica" DROP NOT NULL;
ALTER TABLE "Indicador" ALTER COLUMN "absenteismo" DROP NOT NULL;
ALTER TABLE "Indicador" ADD COLUMN "atendidos" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Indicador" ADD COLUMN "faltas" INTEGER NOT NULL DEFAULT 0;

-- Consulta das decisões de encaixe por vaga (sugestão vigente e histórico).
CREATE INDEX "SugestaoEncaixe_vagaId_decisao_idx" ON "SugestaoEncaixe"("vagaId", "decisao");
