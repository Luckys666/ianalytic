/* ============================================================
   esteira.js — roda a busca INTEIRA em um comando só.

       JOOM_POOL=30 node scripts/esteira.js ["DD/MM/AAAA"]

   Encadeia, nesta ordem (a ordem importa — cada passo lê a saída do anterior):
     1. coleta.js          busca por imagem + preço na JoomPro (e, no fim, JÁ
                           dispara o refino de VISÃO Fable em BACKGROUND)
     2. calcular.js        monta a conta de custo (ignora o lixo do léxico)
     3. escolhas-da-funcao.js  escolhe fornecedores (ordem: visão > rankVisual)
     4. montar-data.js     gera o data.js → PAINEL INICIAL no ar

   O painel inicial sobe em ~40s (ordem visual crua). O refino de VISÃO (Fable,
   ~3min, disparado pela coleta) re-monta o painel sozinho quando termina, com
   os "✓ foto confere" / "⚠ foto difere". Rode as visitas/avaliações do ML em
   paralelo à parte (visitas.js + avaliacoes.js) — não dependem da JoomPro.
   ============================================================ */
var { execFileSync } = require("child_process");
var path = require("path");
var fs = require("fs");

function run(script, args) {
  console.log("\n▶ " + script + (args && args.length ? " " + args.join(" ") : ""));
  execFileSync(process.execPath, [path.join(__dirname, script)].concat(args || []), { stdio: "inherit" });
}

/* UMA BUSCA POR VEZ — trava de verdade, não só a regra escrita no manual.
   dados/fila/ e o data.js são estado único da máquina; duas esteiras ao mesmo
   tempo escrevem uma por cima da outra e o painel sai com os produtos de uma e
   os custos de outra, sem erro nenhum aparecer. */
var Trava = require("../nucleo/trava.js");
if (!Trava.tomar("esteira")) {
  console.error("\n⛔ " + Trava.mensagem());
  process.exit(1);
}

/* Qualquer saída solta a trava, inclusive a de um passo que estourou no meio.
   Sem isto, uma busca que falha bloqueia a próxima até o TTL — e falhar no
   meio é justamente quando a pessoa quer tentar de novo agora.
   `passou` desliga isto quando a posse vai para o refino de visão, que ainda
   está trabalhando quando este processo termina. */
var passou = false;
process.on("exit", function () {
  if (passou) return;
  /* O refino de visão é disparado pelo coleta.js, em background, ANTES dos
     passos seguintes. Se calcular/escolhas/montar-data estourar depois disso,
     este handler soltava a trava com o refino ainda vivo — e ele re-monta o
     painel daqui a ~3 min. A próxima esteira entrava por essa janela e as duas
     re-montagens se atropelavam: exatamente o que o bloco lá embaixo evita no
     caminho de sucesso, aberto de novo pelo caminho de erro.
     Só passamos a posse se o processo estiver mesmo vivo — apontar a trava
     para um pid morto é pior que não travar, porque parece que travou. */
  try {
    var pv = JSON.parse(fs.readFileSync(Trava.ARQ, "utf8")).pidVisao || null;
    if (pv && Trava.processoVivo(pv)) {
      Trava.passarPara(pv, "refino de visão (a esteira caiu no meio)");
      return;
    }
  } catch (e) { /* sem arquivo de trava legível: solta abaixo */ }
  Trava.soltar();
});

var d = new Date();
var dataHoje = String(d.getDate()).padStart(2, "0") + "/" +
  String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
var data = process.argv[2] || dataHoje;

/* marca a busca como RODANDO desde o inicio (arquivo separado do progresso.json)
   p/ o painel esconder cards velhos ate a pipeline concluir. */
try {
  var _ult = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "dados", "pedidos", "ULTIMO.json"), "utf8").replace(/^﻿/, ""));
  var _pp = path.join(__dirname, "..", "dados", "pedidos", _ult.id);
  if (fs.existsSync(_pp)) fs.writeFileSync(path.join(_pp, "estado.json"),
    JSON.stringify({ fase: "rodando", em: new Date().toISOString() }, null, 2), "utf8");
} catch (e) { /* cosmetico */ }

run("coleta.js");                 /* no fim, dispara refinar-visao (Fable) em background */
run("calcular.js");
run("escolhas-da-funcao.js");
/* Sem o refino de VISAO este montar-data JA e o final → --final = busca
   concluida. Com ele, o final e o re-mount do refinar-visao.js.
   A condicao tem que ser IDENTICA a do coleta.js: se as duas discordarem, ou o
   painel fica preso em "rodando" para sempre (o --final nunca vem), ou marca
   concluido antes do refino e mostra o resultado errado como definitivo.
   Por isso as duas chamam a MESMA funcao — duas copias da mesma expressao
   booleana divergem no primeiro dia em que alguem mexe numa e esquece a outra,
   e foi assim que a chave da aba Regras passou a nao ligar nada. */
var comVisao = require("../nucleo/regras.js").querVisao();
run("montar-data.js", comVisao ? [data] : [data, "--final"]);

/* Etapa 3 (relatório HTML + PDF). Só aqui quando NÃO há visão — com visão, quem
   fecha a busca é o re-mount do refinar-visao.js, e é lá que o relatório entra.
   Rodar nos dois lugares geraria o PDF duas vezes, e o primeiro estaria errado. */
if (!comVisao && process.env.JOOM_RELATORIO) run("relatorio-final.js");

/* Com visão, a busca NÃO acabou: o refinar-visao.js ainda vai re-montar o
   painel daqui a ~3 min. A trava segue com ele — soltar aqui abriria justamente
   a janela em que as duas re-montagens se atropelam.
   Sem visão, acabou aqui mesmo. */
if (comVisao) {
  var pidVisao = null;
  try {
    pidVisao = JSON.parse(fs.readFileSync(Trava.ARQ, "utf8")).pidVisao || null;
  } catch (e) { /* o coleta.js grava o pid do refino; sem ele, cai no TTL */ }
  if (pidVisao) {
    Trava.passarPara(pidVisao, "refino de visão");
    passou = true;
  }
  /* Sem o pid do refino não dá para passar a posse: apontar a trava para este
     processo, que está prestes a morrer, faria a checagem de processo vivo
     liberá-la na hora — pior que não travar, porque parece que travou. */
}

console.log("\n✅ PAINEL " + (comVisao
  ? "INICIAL pronto · o refino de VISÃO re-monta e CONCLUI sozinho em ~3min (background)"
  : "PRONTO · busca concluída (a aba Regras liga o refino de visão, ou JOOM_VISAO=1)"));
