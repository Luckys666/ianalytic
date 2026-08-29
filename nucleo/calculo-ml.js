/* ============================================================
   calculo-ml.js — matemática de preço do Mercado Livre

   Porta fiel da Calculadora de Preços do Marketfacil
   (marketfacil.com.br/calculadoras/calculadora-de-precos-mercado-livre),
   do mesmo autor deste projeto. Um arquivo, dois consumidores:

     · Node — require("../calculo-ml.js") nos scripts da esteira
       (calcular-viabilidade.js e calcular-roi.js)
     · Browser — <script src="calculo-ml.js"> no painel, vira
       window.CalculoML

   Toda margem sai DAQUI. Mudou comissão, imposto ou a tabela de
   frete do ML? Atualiza este arquivo e esteira + painel mudam
   juntos — número digitado à mão diverge na certa.

   A memória de configuração (operacional %, imposto % etc.) vive
   em config/custos.json; este arquivo só carrega os padrões.
   ============================================================ */
(function (raiz) {
  "use strict";

  /* Tabela de Envios do Mercado Livre (março 2026), copiada da
     calculadora. Linha = peso do pacote, coluna = faixa de preço
     de venda. Valores em R$ pagos pelo vendedor por envio. */
  var FRETES = {
    "default": {
      "weight_0.3": { "<19": 5.65, "<49": 6.55, "<79": 7.75, "<100": 12.35, "<120": 14.35, "<150": 16.45, "<200": 18.45, "inf": 20.95 },
      "weight_0.5": { "<19": 5.95, "<49": 6.65, "<79": 7.85, "<100": 13.25, "<120": 15.45, "<150": 17.65, "<200": 19.85, "inf": 22.55 },
      "weight_1":   { "<19": 6.05, "<49": 6.75, "<79": 7.95, "<100": 13.85, "<120": 16.15, "<150": 18.45, "<200": 20.75, "inf": 23.65 },
      "weight_1.5": { "<19": 6.15, "<49": 6.85, "<79": 8.05, "<100": 14.15, "<120": 16.45, "<150": 18.85, "<200": 21.15, "inf": 24.65 },
      "weight_2":   { "<19": 6.25, "<49": 6.95, "<79": 8.15, "<100": 14.45, "<120": 16.85, "<150": 19.25, "<200": 21.65, "inf": 24.65 },
      "weight_3":   { "<19": 6.35, "<49": 7.95, "<79": 8.55, "<100": 15.75, "<120": 18.35, "<150": 21.05, "<200": 23.65, "inf": 26.25 },
      "weight_4":   { "<19": 6.45, "<49": 8.15, "<79": 8.95, "<100": 17.05, "<120": 19.85, "<150": 22.65, "<200": 25.55, "inf": 28.35 },
      "weight_5":   { "<19": 6.55, "<49": 8.35, "<79": 9.75, "<100": 18.45, "<120": 21.55, "<150": 24.65, "<200": 27.75, "inf": 30.75 },
      "weight_6":   { "<19": 6.65, "<49": 8.55, "<79": 9.95, "<100": 25.45, "<120": 28.55, "<150": 32.65, "<200": 35.75, "inf": 39.75 },
      "weight_7":   { "<19": 6.75, "<49": 8.75, "<79": 10.15, "<100": 27.05, "<120": 31.05, "<150": 36.05, "<200": 40.05, "inf": 44.05 },
      "weight_8":   { "<19": 6.85, "<49": 8.95, "<79": 10.35, "<100": 28.85, "<120": 33.65, "<150": 38.45, "<200": 43.25, "inf": 48.05 },
      "weight_9":   { "<19": 6.95, "<49": 9.15, "<79": 10.55, "<100": 29.65, "<120": 34.55, "<150": 39.55, "<200": 44.45, "inf": 49.35 },
      "weight_11":  { "<19": 7.05, "<49": 9.55, "<79": 10.95, "<100": 41.25, "<120": 48.05, "<150": 54.95, "<200": 61.75, "inf": 68.65 },
      "weight_13":  { "<19": 7.15, "<49": 9.95, "<79": 11.35, "<100": 42.15, "<120": 49.25, "<150": 56.25, "<200": 63.25, "inf": 70.25 },
      "weight_15":  { "<19": 7.25, "<49": 10.15, "<79": 11.55, "<100": 45.05, "<120": 52.45, "<150": 59.95, "<200": 67.45, "inf": 74.95 },
      "weight_17":  { "<19": 7.35, "<49": 10.35, "<79": 11.75, "<100": 48.55, "<120": 56.05, "<150": 63.55, "<200": 70.75, "inf": 78.65 },
      "weight_20":  { "<19": 7.45, "<49": 10.55, "<79": 11.95, "<100": 54.75, "<120": 63.85, "<150": 72.95, "<200": 82.05, "inf": 91.15 },
      "weight_25":  { "<19": 7.65, "<49": 10.95, "<79": 12.15, "<100": 64.05, "<120": 75.05, "<150": 84.75, "<200": 95.35, "inf": 105.95 },
      "weight_30":  { "<19": 7.75, "<49": 11.15, "<79": 12.35, "<100": 65.95, "<120": 75.45, "<150": 85.55, "<200": 96.25, "inf": 106.95 },
      "weight_40":  { "<19": 7.85, "<49": 11.35, "<79": 12.55, "<100": 67.75, "<120": 78.95, "<150": 88.95, "<200": 99.15, "inf": 107.05 },
      "weight_50":  { "<19": 7.95, "<49": 11.55, "<79": 12.75, "<100": 70.25, "<120": 81.05, "<150": 92.05, "<200": 102.55, "inf": 110.75 },
      "weight_60":  { "<19": 8.05, "<49": 11.75, "<79": 12.95, "<100": 74.95, "<120": 86.45, "<150": 98.15, "<200": 109.35, "inf": 118.15 },
      "weight_70":  { "<19": 8.15, "<49": 11.95, "<79": 13.15, "<100": 80.25, "<120": 92.95, "<150": 105.05, "<200": 117.15, "inf": 126.55 },
      "weight_80":  { "<19": 8.25, "<49": 12.15, "<79": 13.35, "<100": 83.95, "<120": 97.05, "<150": 109.85, "<200": 122.45, "inf": 132.25 },
      "weight_90":  { "<19": 8.35, "<49": 12.35, "<79": 13.55, "<100": 93.25, "<120": 107.45, "<150": 122.05, "<200": 136.05, "inf": 146.95 },
      "weight_100": { "<19": 8.45, "<49": 12.55, "<79": 13.75, "<100": 106.55, "<120": 123.95, "<150": 139.55, "<200": 155.55, "inf": 167.95 },
      "weight_125": { "<19": 8.55, "<49": 12.75, "<79": 13.95, "<100": 119.25, "<120": 138.05, "<150": 156.05, "<200": 173.95, "inf": 187.95 },
      "weight_150": { "<19": 8.65, "<49": 12.75, "<79": 14.15, "<100": 126.55, "<120": 146.15, "<150": 165.65, "<200": 184.65, "inf": 199.45 },
      "weight_inf": { "<19": 8.75, "<49": 12.95, "<79": 14.35, "<100": 166.15, "<120": 192.45, "<150": 217.55, "<200": 242.55, "inf": 261.95 }
    },
    "full_super": {
      "weight_0.3": { "<19": 1.25, "<29": 1.50, "<49": 2.00, "<79": 3.00, "<99": 4.00, "<199": 6.00, "inf": 20.95 },
      "weight_0.5": { "<19": 1.25, "<29": 1.50, "<49": 2.00, "<79": 3.00, "<99": 4.00, "<199": 6.00, "inf": 22.55 },
      "weight_1":   { "<19": 1.25, "<29": 1.50, "<49": 2.00, "<79": 3.00, "<99": 4.00, "<199": 6.00, "inf": 23.65 },
      "weight_1.5": { "<19": 1.75, "<29": 2.00, "<49": 2.50, "<79": 3.50, "<99": 4.50, "<199": 6.50, "inf": 24.65 },
      "weight_2":   { "<19": 1.75, "<29": 2.00, "<49": 2.50, "<79": 3.50, "<99": 4.50, "<199": 6.50, "inf": 24.65 },
      "weight_3":   { "<19": 2.00, "<29": 2.50, "<49": 3.00, "<79": 4.00, "<99": 5.00, "<199": 7.00, "inf": 26.25 },
      "weight_4":   { "<19": 2.00, "<29": 2.50, "<49": 3.00, "<79": 4.00, "<99": 5.00, "<199": 7.00, "inf": 28.35 },
      "weight_5":   { "<19": 2.50, "<29": 3.50, "<49": 4.00, "<79": 5.00, "<99": 6.00, "<199": 7.50, "inf": 30.75 },
      "weight_6":   { "<19": 2.50, "<29": 3.50, "<49": 4.00, "<79": 5.00, "<99": 6.00, "<199": 7.50, "inf": 39.75 },
      "weight_7":   { "<19": 4.00, "<29": 5.00, "<49": 5.50, "<79": 6.50, "<99": 7.00, "<199": 7.50, "inf": 44.05 },
      "weight_8":   { "<19": 4.00, "<29": 5.00, "<49": 5.50, "<79": 6.50, "<99": 7.00, "<199": 7.50, "inf": 48.05 },
      "weight_9":   { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 49.35 },
      "weight_11":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 68.65 },
      "weight_13":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 70.25 },
      "weight_15":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 74.95 },
      "weight_17":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 78.65 },
      "weight_20":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 91.15 },
      "weight_25":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 105.95 },
      "weight_30":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 106.95 },
      "weight_40":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 107.05 },
      "weight_50":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 110.75 },
      "weight_60":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 118.15 },
      "weight_70":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 126.55 },
      "weight_80":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 132.25 },
      "weight_90":  { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 146.95 },
      "weight_100": { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 167.95 },
      "weight_125": { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 187.95 },
      "weight_150": { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 199.45 },
      "weight_inf": { "<19": 5.00, "<29": 6.00, "<49": 6.50, "<79": 7.00, "<99": 7.50, "<199": 8.00, "inf": 261.95 }
    },
    "especiais": {
      "weight_0.3": { "<19": 5.65, "<49": 6.55, "<79": 7.75, "<100": 18.52, "<120": 21.52, "<150": 24.67, "<200": 27.67, "inf": 31.42 },
      "weight_0.5": { "<19": 5.95, "<49": 6.65, "<79": 7.85, "<100": 19.87, "<120": 23.17, "<150": 26.47, "<200": 29.77, "inf": 33.82 },
      "weight_1":   { "<19": 6.05, "<49": 6.75, "<79": 7.95, "<100": 20.77, "<120": 24.22, "<150": 27.67, "<200": 31.12, "inf": 35.47 },
      "weight_1.5": { "<19": 6.15, "<49": 6.85, "<79": 8.05, "<100": 21.22, "<120": 24.67, "<150": 28.27, "<200": 31.72, "inf": 36.97 },
      "weight_2":   { "<19": 6.25, "<49": 6.95, "<79": 8.15, "<100": 21.67, "<120": 25.27, "<150": 28.87, "<200": 32.47, "inf": 36.97 },
      "weight_3":   { "<19": 6.35, "<49": 7.95, "<79": 8.55, "<100": 23.62, "<120": 27.52, "<150": 31.57, "<200": 35.47, "inf": 39.37 },
      "weight_4":   { "<19": 6.45, "<49": 8.15, "<79": 8.95, "<100": 25.57, "<120": 29.77, "<150": 33.97, "<200": 38.32, "inf": 42.52 },
      "weight_5":   { "<19": 6.55, "<49": 8.35, "<79": 9.75, "<100": 27.67, "<120": 32.32, "<150": 36.97, "<200": 41.62, "inf": 46.12 },
      "weight_6":   { "<19": 6.65, "<49": 8.55, "<79": 9.95, "<100": 38.17, "<120": 42.82, "<150": 48.97, "<200": 53.62, "inf": 59.62 },
      "weight_7":   { "<19": 6.75, "<49": 8.75, "<79": 10.15, "<100": 40.57, "<120": 46.57, "<150": 54.07, "<200": 60.07, "inf": 66.07 },
      "weight_8":   { "<19": 6.85, "<49": 8.95, "<79": 10.35, "<100": 43.27, "<120": 50.47, "<150": 57.67, "<200": 64.87, "inf": 72.07 },
      "weight_9":   { "<19": 6.95, "<49": 9.15, "<79": 10.55, "<100": 44.47, "<120": 51.82, "<150": 59.32, "<200": 66.67, "inf": 74.02 },
      "weight_11":  { "<19": 7.05, "<49": 9.55, "<79": 10.95, "<100": 61.87, "<120": 72.07, "<150": 82.42, "<200": 92.62, "inf": 102.97 },
      "weight_13":  { "<19": 7.15, "<49": 9.95, "<79": 11.35, "<100": 63.22, "<120": 73.87, "<150": 84.37, "<200": 94.87, "inf": 105.37 },
      "weight_15":  { "<19": 7.25, "<49": 10.15, "<79": 11.55, "<100": 67.57, "<120": 78.67, "<150": 89.92, "<200": 101.17, "inf": 112.42 },
      "weight_17":  { "<19": 7.35, "<49": 10.35, "<79": 11.75, "<100": 72.82, "<120": 84.07, "<150": 95.32, "<200": 106.12, "inf": 117.97 },
      "weight_20":  { "<19": 7.45, "<49": 10.55, "<79": 11.95, "<100": 82.12, "<120": 95.77, "<150": 109.42, "<200": 123.07, "inf": 136.72 },
      "weight_25":  { "<19": 7.65, "<49": 10.95, "<79": 12.15, "<100": 96.07, "<120": 112.57, "<150": 127.12, "<200": 143.02, "inf": 158.92 },
      "weight_30":  { "<19": 7.75, "<49": 11.15, "<79": 12.35, "<100": 98.92, "<120": 113.17, "<150": 128.32, "<200": 144.37, "inf": 160.42 },
      "weight_40":  { "<19": 7.85, "<49": 11.35, "<79": 12.55, "<100": 101.62, "<120": 118.42, "<150": 133.42, "<200": 148.72, "inf": 160.57 },
      "weight_50":  { "<19": 7.95, "<49": 11.55, "<79": 12.75, "<100": 105.37, "<120": 121.57, "<150": 138.07, "<200": 153.82, "inf": 166.12 },
      "weight_60":  { "<19": 8.05, "<49": 11.75, "<79": 12.95, "<100": 112.42, "<120": 129.67, "<150": 147.22, "<200": 164.02, "inf": 177.22 },
      "weight_70":  { "<19": 8.15, "<49": 11.95, "<79": 13.15, "<100": 120.37, "<120": 139.42, "<150": 157.57, "<200": 175.72, "inf": 189.82 },
      "weight_80":  { "<19": 8.25, "<49": 12.15, "<79": 13.35, "<100": 125.92, "<120": 145.57, "<150": 164.77, "<200": 183.67, "inf": 198.37 },
      "weight_90":  { "<19": 8.35, "<49": 12.35, "<79": 13.55, "<100": 139.87, "<120": 161.17, "<150": 183.07, "<200": 204.07, "inf": 220.42 },
      "weight_100": { "<19": 8.45, "<49": 12.55, "<79": 13.75, "<100": 159.82, "<120": 185.92, "<150": 209.32, "<200": 233.32, "inf": 251.92 },
      "weight_125": { "<19": 8.55, "<49": 12.75, "<79": 13.95, "<100": 178.87, "<120": 207.07, "<150": 234.07, "<200": 260.92, "inf": 281.92 },
      "weight_150": { "<19": 8.65, "<49": 12.75, "<79": 14.15, "<100": 189.82, "<120": 219.22, "<150": 248.47, "<200": 276.97, "inf": 299.17 },
      "weight_inf": { "<19": 8.75, "<49": 12.75, "<79": 14.35, "<100": 249.22, "<120": 288.67, "<150": 326.32, "<200": 363.82, "inf": 392.92 }
    },
    "usados": {
      "weight_0.3": { "<19": 8.07, "<49": 9.36, "<79": 11.07, "inf": 41.90 },
      "weight_0.5": { "<19": 8.50, "<49": 9.50, "<79": 11.21, "inf": 45.10 },
      "weight_1":   { "<19": 8.64, "<49": 9.64, "<79": 11.36, "inf": 47.30 },
      "weight_1.5": { "<19": 8.79, "<49": 9.79, "<79": 11.50, "inf": 49.30 },
      "weight_2":   { "<19": 8.93, "<49": 9.93, "<79": 11.64, "inf": 49.30 },
      "weight_3":   { "<19": 9.07, "<49": 11.36, "<79": 12.21, "inf": 52.50 },
      "weight_4":   { "<19": 9.21, "<49": 11.64, "<79": 12.79, "inf": 56.70 },
      "weight_5":   { "<19": 9.36, "<49": 11.93, "<79": 13.93, "inf": 61.50 },
      "weight_6":   { "<19": 9.50, "<49": 12.21, "<79": 14.21, "inf": 79.50 },
      "weight_7":   { "<19": 9.64, "<49": 12.50, "<79": 14.50, "inf": 88.10 },
      "weight_8":   { "<19": 9.79, "<49": 12.79, "<79": 14.79, "inf": 96.10 },
      "weight_9":   { "<19": 9.93, "<49": 13.07, "<79": 15.07, "inf": 98.70 },
      "weight_11":  { "<19": 10.07, "<49": 13.64, "<79": 15.64, "inf": 137.30 },
      "weight_13":  { "<19": 10.21, "<49": 14.21, "<79": 16.21, "inf": 140.50 },
      "weight_15":  { "<19": 10.36, "<49": 14.50, "<79": 16.50, "inf": 149.90 },
      "weight_17":  { "<19": 10.50, "<49": 14.79, "<79": 16.79, "inf": 157.30 },
      "weight_20":  { "<19": 10.64, "<49": 15.07, "<79": 17.07, "inf": 182.30 },
      "weight_25":  { "<19": 10.93, "<49": 15.64, "<79": 17.36, "inf": 211.90 },
      "weight_30":  { "<19": 11.07, "<49": 15.93, "<79": 17.64, "inf": 213.90 },
      "weight_40":  { "<19": 11.21, "<49": 16.21, "<79": 17.93, "inf": 214.10 },
      "weight_50":  { "<19": 11.36, "<49": 16.50, "<79": 18.21, "inf": 221.50 },
      "weight_60":  { "<19": 11.50, "<49": 16.79, "<79": 18.50, "inf": 236.30 },
      "weight_70":  { "<19": 11.64, "<49": 17.07, "<79": 18.79, "inf": 253.10 },
      "weight_80":  { "<19": 11.79, "<49": 17.36, "<79": 19.07, "inf": 264.50 },
      "weight_90":  { "<19": 11.93, "<49": 17.64, "<79": 19.36, "inf": 293.90 },
      "weight_100": { "<19": 12.07, "<49": 17.93, "<79": 19.64, "inf": 335.90 },
      "weight_125": { "<19": 12.21, "<49": 18.21, "<79": 19.93, "inf": 375.90 },
      "weight_150": { "<19": 12.36, "<49": 18.21, "<79": 20.21, "inf": 398.90 },
      "weight_inf": { "<19": 12.50, "<49": 18.21, "<79": 20.50, "inf": 523.90 }
    }
  };

  /* Padrões da memória de custos — config/custos.json sobrescreve.
     Operacional 10% e imposto 7% foram os pontos de partida
     combinados; comissão 16,5% é o anúncio premium típico. */
  var PADRAO = {
    operacionalPct: 10,
    impostoPct: 7,
    comissaoMlPct: 16.5,
    tacosPct: 0,
    categoriaFrete: "default",
    pesoPadraoKg: 0.3,
    margemLucroMinimaPct: 10
  };

  /* Recomendações do Marketfacil — abaixo disso o painel acende alerta */
  var RECOMENDADO = {
    margemLucroMinPct: 10,
    margemContribuicaoMinPct: 20,
    roiMinPct: 20,
    operacionalMaxPct: 10
  };

  function num(v, padrao) {
    return (typeof v === "number" && isFinite(v)) ? v : padrao;
  }

  /* normaliza a memória de custos em frações prontas para a conta */
  function taxas(cfg) {
    cfg = cfg || {};
    return {
      ml:          num(cfg.comissaoMlPct, PADRAO.comissaoMlPct) / 100,
      imposto:     num(cfg.impostoPct, PADRAO.impostoPct) / 100,
      operacional: num(cfg.operacionalPct, PADRAO.operacionalPct) / 100,
      tacos:       num(cfg.tacosPct, PADRAO.tacosPct) / 100,
      categoria:   cfg.categoriaFrete || PADRAO.categoriaFrete,
      pesoKg:      num(cfg.pesoPadraoKg, PADRAO.pesoPadraoKg),
      margemMinimaPct: num(cfg.margemLucroMinimaPct, PADRAO.margemLucroMinimaPct)
    };
  }

  /* as mesmas faixas do seletor de peso da calculadora — o painel
     monta o dropdown a partir daqui, para nunca divergir da tabela */
  var FAIXAS_PESO = [
    { kg: 0.3, rotulo: "até 300 g" },
    { kg: 0.5, rotulo: "até 500 g" },
    { kg: 1,   rotulo: "até 1 kg" },
    { kg: 1.5, rotulo: "até 1,5 kg" },
    { kg: 2,   rotulo: "até 2 kg" },
    { kg: 3,   rotulo: "até 3 kg" },
    { kg: 4,   rotulo: "até 4 kg" },
    { kg: 5,   rotulo: "até 5 kg" },
    { kg: 6,   rotulo: "até 6 kg" },
    { kg: 7,   rotulo: "até 7 kg" },
    { kg: 8,   rotulo: "até 8 kg" },
    { kg: 9,   rotulo: "até 9 kg" },
    { kg: 11,  rotulo: "até 11 kg" },
    { kg: 13,  rotulo: "até 13 kg" },
    { kg: 15,  rotulo: "até 15 kg" },
    { kg: 17,  rotulo: "até 17 kg" },
    { kg: 20,  rotulo: "até 20 kg" },
    { kg: 25,  rotulo: "até 25 kg" },
    { kg: 30,  rotulo: "até 30 kg" },
    { kg: 40,  rotulo: "até 40 kg" },
    { kg: 50,  rotulo: "até 50 kg" },
    { kg: 60,  rotulo: "até 60 kg" },
    { kg: 70,  rotulo: "até 70 kg" },
    { kg: 80,  rotulo: "até 80 kg" },
    { kg: 90,  rotulo: "até 90 kg" },
    { kg: 100, rotulo: "até 100 kg" },
    { kg: 125, rotulo: "até 125 kg" },
    { kg: 150, rotulo: "até 150 kg" },
    { kg: 999, rotulo: "acima de 150 kg" }
  ];

  function faixaPeso(kg) {
    for (var i = 0; i < FAIXAS_PESO.length - 1; i++) {
      if (kg <= FAIXAS_PESO[i].kg) return "weight_" + FAIXAS_PESO[i].kg;
    }
    return "weight_inf";
  }

  function rotuloPeso(kg) {
    for (var i = 0; i < FAIXAS_PESO.length; i++) {
      if (kg <= FAIXAS_PESO[i].kg) return FAIXAS_PESO[i].rotulo;
    }
    return FAIXAS_PESO[FAIXAS_PESO.length - 1].rotulo;
  }

  /* rótulo da faixa de preço que o frete usou — para a conta aberta
     no painel mostrar POR QUE o frete é o que é (ex.: o salto do
     frete grátis a partir de R$ 79)

     "GRÁTIS PARA QUEM" É A PALAVRA QUE FALTAVA.
     Até 27/08/2026 o rótulo dizia "frete grátis" coladinho num valor que
     estava sendo DESCONTADO da margem — R$ 16,45 num produto de R$ 129,90.
     Um leitor atento parou nisso e tinha razão: o rótulo dizia o contrário
     do que a linha fazia. Grátis é para o COMPRADOR; é justamente por isso
     que a conta do vendedor salta de R$ 7,75 para R$ 12,35 ao cruzar os
     R$ 79 — quem passa a pagar é você. Duas palavras arrumam a frase e
     explicam o salto de uma vez. */
  function rotuloFaixaPreco(precoVenda) {
    if (precoVenda < 19)  return "abaixo de R$ 19";
    if (precoVenda < 49)  return "faixa até R$ 49";
    if (precoVenda < 79)  return "faixa até R$ 79";
    if (precoVenda < 100) return "grátis para o comprador (R$ 79+) · faixa até R$ 100";
    if (precoVenda < 120) return "grátis para o comprador · faixa até R$ 120";
    if (precoVenda < 150) return "grátis para o comprador · faixa até R$ 150";
    if (precoVenda < 200) return "grátis para o comprador · faixa até R$ 200";
    return "grátis para o comprador · acima de R$ 200";
  }

  /* frete que o vendedor paga ao ML, pela tabela oficial.
     Depende só do preço de venda, do peso e da categoria. */
  function calcularFrete(precoVenda, pesoKg, categoria) {
    if (!(precoVenda > 0)) return 0;

    var matriz = (FRETES[categoria] && Object.keys(FRETES[categoria]).length > 0)
      ? FRETES[categoria] : FRETES["default"];
    var linha = matriz[faixaPeso(num(pesoKg, PADRAO.pesoPadraoKg))] || FRETES["default"]["weight_0.3"];

    var frete;
    if      (precoVenda < 19  && linha["<19"]  != null) frete = linha["<19"];
    else if (precoVenda < 29  && linha["<29"]  != null) frete = linha["<29"];
    else if (precoVenda < 49  && linha["<49"]  != null) frete = linha["<49"];
    else if (precoVenda < 79  && linha["<79"]  != null) frete = linha["<79"];
    else if (precoVenda < 99  && linha["<99"]  != null) frete = linha["<99"];
    else if (precoVenda < 100 && linha["<100"] != null) frete = linha["<100"];
    else if (precoVenda < 120 && linha["<120"] != null) frete = linha["<120"];
    else if (precoVenda < 150 && linha["<150"] != null) frete = linha["<150"];
    /* "<199" é coluna do Full Super e não era testada em lugar nenhum: todo
       preço de R$ 99 a R$ 198,99 caía direto no "inf". Um produto de R$ 120
       com 0,3 kg pagava R$ 20,95 de frete no lugar de R$ 6,00 — ~70 pontos a
       menos de margem de contribuição, e o card sumia pelo corte do
       montar-data sem nada na tela dizendo por quê. */
    else if (precoVenda < 199 && linha["<199"] != null) frete = linha["<199"];
    else if (precoVenda < 200 && linha["<200"] != null) frete = linha["<200"];
    else frete = linha["inf"];

    /* teto: abaixo de R$ 19 o frete nunca passa de 50% do preço
       (25% no Full Super abaixo de R$ 29; usados não têm teto) */
    if (categoria !== "full_super" && categoria !== "usados" &&
        precoVenda < 19 && frete > precoVenda * 0.5) return precoVenda * 0.5;
    if (categoria === "full_super" &&
        precoVenda < 29 && frete > precoVenda * 0.25) return precoVenda * 0.25;

    return frete;
  }

  /* Quanto o produto pode custar, NO MÁXIMO, para a venda fechar com
     a margem pedida. margemPct = 0 dá o teto do "não ter prejuízo".

       margem = 1 − (custo + frete)/preço − comissão − imposto − tacos − operacional
       ⇒ custo = preço·(1 − margem − comissão − imposto − tacos − operacional) − frete
  */
  function custoMaximo(precoVenda, cfg, margemPct) {
    var t = taxas(cfg);
    var frete = calcularFrete(precoVenda, t.pesoKg, t.categoria);
    var margem = num(margemPct, 0) / 100;
    return precoVenda * (1 - margem - t.ml - t.imposto - t.tacos - t.operacional) - frete;
  }

  /* A conta completa de um par preço de venda × custo do produto.
     Mesmas fórmulas da calculadora:
       comissão ML   = preço·comissão% + frete   (o frete é pago ao ML)
       margem lucro  = 1 − (custo+frete)/preço − comissão% − imposto% − tacos% − operacional%
       lucro         = preço · margem
       contribuição  = (preço − custos variáveis) / preço,
                       variáveis = custo + comissão ML + imposto + tacos
       ROI           = lucro / custo
  */
  function avaliar(precoVenda, custoProduto, cfg) {
    var t = taxas(cfg);
    var frete = calcularFrete(precoVenda, t.pesoKg, t.categoria);

    /* O custo era o ÚNICO insumo que não passava por num() — e ele chega null
       de propósito: o banco grava `custoEfetivo: null` quando ninguém achou
       fornecedor. Sem tratamento, `null` virava zero na soma e o produto sem
       custo era avaliado como produto de graça. Medido antes desta linha
       existir: `avaliar(129.90, null)` devolvia 63,84% de contribuição e
       `saudavel: true` — o painel aprovando a importação de algo cujo custo
       ninguém descobriu. Custo em texto era pior: `avaliar(100, "12.5")` dava
       NaN, e NaN passa por `!= null`, então ia parar no arquivo append-only
       como margem "null", apagando para sempre uma margem real de 49,65%.

       A conta continua saindo em números — nada de NaN na tela —, mas o
       VEREDITO de saúde exige custo conhecido: não se aprova uma compra sem
       saber quanto ela custa. */
    var custoConhecido = typeof custoProduto === "number" &&
                         isFinite(custoProduto) && custoProduto >= 0;
    var custo = custoConhecido ? custoProduto : 0;

    var comissaoMl  = precoVenda * t.ml + frete;
    var impostos    = precoVenda * t.imposto;
    var tacos       = precoVenda * t.tacos;
    var operacional = precoVenda * t.operacional;

    var margemLucro = precoVenda > 0
      ? 1 - ((custo + frete) / precoVenda) - t.ml - t.imposto - t.tacos - t.operacional
      : 0;
    var lucro = precoVenda * margemLucro;

    var custosVariaveis = custo + comissaoMl + impostos + tacos;
    var margemContribuicao = precoVenda > 0
      ? (precoVenda - custosVariaveis) / precoVenda
      : 0;

    var roiPct = custo > 0 ? (lucro / custo) * 100 : 0;

    return {
      preco: precoVenda,
      custo: custo,
      custoConhecido: custoConhecido,
      frete: frete,
      comissaoMl: comissaoMl,
      impostos: impostos,
      tacos: tacos,
      operacional: operacional,
      lucro: lucro,
      margemLucroPct: margemLucro * 100,
      margemContribuicaoPct: margemContribuicao * 100,
      roiPct: roiPct,
      /* Sem custo não há veredito: todo mundo fica falso. Antes, a ausência de
         custo produzia o verde mais bonito do painel.

         A margem de lucro é julgada pelo mínimo que o CLIENTE configurou
         (`margemLucroMinimaPct` da memória de custos), não pela recomendação de
         fábrica. O campo existe na aba Custos, o painel grava, o servidor
         valida, o `taxas()` normaliza — e até aqui ninguém lia: quem pedisse
         30% continuava recebendo verde a partir de 10%. */
      saudavel: {
        margemLucro: custoConhecido && margemLucro * 100 >= t.margemMinimaPct - 0.01,
        margemContribuicao: custoConhecido && margemContribuicao * 100 >= RECOMENDADO.margemContribuicaoMinPct - 0.01,
        roi: custoConhecido && roiPct >= RECOMENDADO.roiMinPct - 0.01
      }
    };
  }

  var CalculoML = {
    FRETES: FRETES,
    PADRAO: PADRAO,
    RECOMENDADO: RECOMENDADO,
    FAIXAS_PESO: FAIXAS_PESO,
    taxas: taxas,
    faixaPeso: faixaPeso,
    rotuloPeso: rotuloPeso,
    rotuloFaixaPreco: rotuloFaixaPreco,
    calcularFrete: calcularFrete,
    custoMaximo: custoMaximo,
    avaliar: avaliar
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = CalculoML;
  } else {
    raiz.CalculoML = CalculoML;
  }
})(typeof window !== "undefined" ? window : this);
