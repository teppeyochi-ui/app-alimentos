#!/usr/bin/env node
// Testes do núcleo, da planilha e da leitura da foto (sem navegador):  node teste-nucleo.js
'use strict';
const assert = require('assert');
const zlib = require('zlib');
const N = require('./core.js');
const P = require('./planilha.js');
const V = require('./visao.js');
const { desenhar } = require('./ferramentas/cena.js');

let n = 0;
function teste(nome, fn) { fn(); n++; console.log('ok  ' + nome); }
const perto = (a, b, tol) => assert.ok(Math.abs(a - b) <= (tol == null ? 1e-6 : tol), `${a} ≠ ${b}`);
const quando = (min) => new Date(2026, 10, 30, 9, min).toISOString();

// Amostragem de exemplo: 12 postas, uma delas bem maior que as outras.
function exemplo() {
  const g = N.novaAmostragem({ lote: '2231-A', fornecedor: 'Noruega Seafood' }, '2026-11-30T09:00:00');
  const dados = [[172, 78, 298], [165, 74, 262], [180, 81, 331], [158, 72, 241], [169, 77, 287], [175, 80, 310],
    [162, 73, 255], [171, 79, 300], [167, 75, 274], [178, 82, 322], [160, 71, 246], [236, 96, 560]];
  const amostras = dados.map(([comp, larg, peso], i) => N.novaAmostra(g.id, { comp, larg, peso, esp: i < 5 ? 30 + i : null }, quando(i)));
  return { g, amostras };
}

// ---------- números e fichas ----------

teste('número digitado: vírgula ou ponto decimal, milhar com ponto, lixo vira nulo', () => {
  assert.strictEqual(N.numero('182,5'), 182.5);
  assert.strictEqual(N.numero('182.5'), 182.5);
  assert.strictEqual(N.numero(' 1.250,5 '), 1250.5);
  assert.strictEqual(N.numero('12,'), 12);
  assert.strictEqual(N.numero(245), 245);
  for (const ruim of ['', '  ', 'abc', '12 g', '1,2,3', null, undefined, NaN]) assert.strictEqual(N.numero(ruim), null, String(ruim));
  assert.strictEqual(N.fmt(1250.456, 1), '1.250,5');
  assert.strictEqual(N.fmt(null, 1), '—');
});

teste('amostragem e amostra: valores padrão, limpeza e pendências', () => {
  const g = N.novaAmostragem({ lote: '  77 ' }, '2026-11-30T09:00:00');
  assert.strictEqual(g.produto, 'Posta de bacalhau');
  assert.strictEqual(g.lote, '77');
  assert.strictEqual(N.tituloAmostragem(g), 'Posta de bacalhau · lote 77');
  assert.strictEqual(N.tituloAmostragem(N.novaAmostragem({ produto: 'Lombo' })), 'Lombo');
  assert.notStrictEqual(N.novaAmostragem({}).id, N.novaAmostragem({}).id);

  const a = N.novaAmostra(g.id, { comp: '180,4', larg: 75, peso: '312', obs: '  com pele ' }, quando(1));
  assert.deepStrictEqual([a.comp, a.larg, a.esp, a.peso, a.obs, a.amostragem], [180.4, 75, null, 312, 'com pele', g.id]);
  assert.deepStrictEqual(N.pendencias(a), []);
  assert.ok(N.pendencias(N.novaAmostra(g.id, { comp: 180, larg: 75 }))[0].includes('peso'));
  assert.ok(N.pendencias(N.novaAmostra(g.id, { peso: 300, larg: 75 }))[0].includes('comprimento'));
  assert.ok(N.pendencias(N.novaAmostra(g.id, { comp: 180, larg: 75, peso: 300, esp: 0 }))[0].includes('espessura'));
});

teste('medidas pela foto: a régua dá a escala; comprimento é sempre a maior linha', () => {
  // Régua de 300 px valendo 100 mm → 3 px por mm.
  const medida = { escala: { a: { x: 100, y: 900 }, b: { x: 400, y: 900 }, mm: 100 },
    comp: { a: { x: 200, y: 300 }, b: { x: 740, y: 300 } }, larg: { a: { x: 470, y: 180 }, b: { x: 470, y: 420 } } };
  const m = N.medidas(medida);
  perto(m.pxPorMm, 3); perto(m.comp, 180); perto(m.larg, 80);
  // Linhas trocadas: o comprimento continua sendo a maior. Régua inclinada: vale a distância entre as pontas.
  const troca = N.medidas({ escala: { a: { x: 0, y: 0 }, b: { x: 180, y: 240 }, mm: 100 }, comp: medida.larg, larg: medida.comp });
  perto(troca.pxPorMm, 3); perto(troca.comp, 180); perto(troca.larg, 80);
  assert.strictEqual(N.medidas({ escala: { a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, mm: 0 }, comp: medida.comp, larg: medida.larg }), null);
  assert.strictEqual(N.medidas(null), null);
});

// ---------- estatística ----------

teste('resumo: média, mediana, desvio, CV, quartis (como o Excel) e IC de 95%', () => {
  const r = N.resumo([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.strictEqual(r.n, 8);
  perto(r.media, 5); perto(r.mediana, 4.5);
  perto(r.dp, 2.13809, 1e-5); // desvio padrão amostral (n − 1)
  perto(r.cv, 42.7618, 1e-4);
  perto(r.q1, 4); perto(r.q3, 5.5); // QUARTIL.INC
  assert.deepStrictEqual([r.min, r.max, r.amplitude, r.soma], [2, 9, 7, 40]);
  perto(r.ic, 2.365 * 2.13809 / Math.sqrt(8), 1e-4); // t de 7 graus de liberdade
  perto(r.icMin, 5 - r.ic); perto(r.icMax, 5 + r.ic);
  // Uma amostra só: não há desvio nem intervalo.
  const um = N.resumo([300]);
  assert.deepStrictEqual([um.n, um.media, um.dp, um.cv, um.ic], [1, 300, null, null, null]);
  assert.deepStrictEqual(N.resumo([]), { n: 0 });
  assert.strictEqual(N.resumo([1, null, NaN, 3]).n, 2);
});

teste('t de Student: tabela até 30 e aproximação acima', () => {
  perto(N.tStudent95(1), 12.706); perto(N.tStudent95(10), 2.228); perto(N.tStudent95(30), 2.042);
  perto(N.tStudent95(40), 2.021, 1e-3); perto(N.tStudent95(60), 2.0, 1e-3); perto(N.tStudent95(120), 1.98, 1e-3);
  perto(N.tStudent95(100000), 1.96, 1e-3);
  assert.strictEqual(N.tStudent95(0), null);
});

teste('regressão e correlação', () => {
  const reta = N.regressao([1, 2, 3, 4].map((x) => ({ x, y: 2 * x + 1 })));
  perto(reta.a, 1); perto(reta.b, 2); perto(reta.r, 1); perto(reta.r2, 1);
  const r = N.regressao([[1, 2], [2, 4], [3, 5], [4, 4], [5, 5]].map(([x, y]) => ({ x, y })));
  perto(r.b, 0.6); perto(r.a, 2.2); perto(r.r, 0.774597, 1e-6);
  perto(N.regressao([[1, 9], [2, 7], [3, 4]].map(([x, y]) => ({ x, y }))).r, -0.99339, 1e-4);
  assert.strictEqual(N.regressao([{ x: 1, y: 1 }, { x: 2, y: 2 }]), null); // menos de 3 pontos
  assert.strictEqual(N.regressao([{ x: 5, y: 1 }, { x: 5, y: 2 }, { x: 5, y: 3 }]), null); // todos com o mesmo x
  assert.deepStrictEqual([0.95, -0.8, 0.6, 0.4, 0.1].map(N.forcaCorrelacao), ['muito forte', 'forte', 'moderada', 'fraca', 'muito fraca']);
});

teste('histograma: classes de largura redonda que cobrem todos os valores', () => {
  const { amostras } = exemplo();
  const h = N.histograma(amostras.map((a) => a.peso));
  assert.strictEqual(h.passo, 100);
  assert.deepStrictEqual(h.classes.map((c) => [c.de, c.ate, c.n]), [[200, 300, 7], [300, 400, 4], [400, 500, 0], [500, 600, 1]]);
  assert.strictEqual(h.classes.reduce((s, c) => s + c.n, 0), 12);
  perto(h.classes.reduce((s, c) => s + c.pct, 0), 100);
  // O máximo em cima de uma borda ganha uma classe só dele, não some.
  const borda = N.histograma([10, 12, 14, 20]);
  assert.strictEqual(borda.classes.reduce((s, c) => s + c.n, 0), 4);
  assert.ok(borda.classes[borda.classes.length - 1].ate > 20 || borda.classes[borda.classes.length - 1].n >= 1);
  // Todos iguais: uma classe só.
  const iguais = N.histograma([250, 250, 250]);
  assert.strictEqual(iguais.classes.reduce((s, c) => s + c.n, 0), 3);
  assert.strictEqual(N.histograma([250]), null);
  assert.deepStrictEqual([0.7, 1.2, 2.2, 3, 7, 23].map(N.passoRedondo), [1, 2, 2.5, 5, 10, 25]);
});

teste('fora do padrão: aponta a posta que destoa, sem implicar com diferença pequena', () => {
  const { g, amostras } = exemplo();
  const rel = N.relatorio(g, amostras);
  assert.strictEqual(rel.fora.length, 1);
  assert.strictEqual(rel.fora[0].numero, 12);
  assert.deepStrictEqual(rel.fora[0].motivos.map((m) => m.chave + ' ' + m.lado), ['comp acima', 'larg acima', 'peso acima']);
  assert.strictEqual(N.cercas([1, 2, 3]), null); // com menos de 4 valores não há critério
  const c = N.cercas([10, 12, 14, 16]);
  perto(c.min, 11.5 - 2.2 * 3); perto(c.max, 14.5 + 2.2 * 3);
  // Medidas arredondadas e muito parecidas: um milímetro de diferença não vira "fora do padrão".
  assert.strictEqual(N.cercas([33, 33, 33, 33, 34]), null);
  const esp = [32, 33, 33, 32, 34, 33, 31, 33, 32, 34, 30, 33].map((x) => N.novaAmostra('g', { comp: 170, larg: 75, peso: 300, esp: x }, quando(x)));
  assert.strictEqual(N.relatorio({ id: 'g', produto: 'P', criada: quando(0) }, esp).fora.length, 0);
});

// ---------- relatório ----------

teste('relatório: variáveis, numeração por ordem de registro e relações com o peso', () => {
  const { g, amostras } = exemplo();
  const rel = N.relatorio(g, amostras.slice().reverse()); // a ordem de chegada não importa
  assert.strictEqual(rel.n, 12);
  assert.deepStrictEqual(rel.variaveis.map((v) => v.chave), ['comp', 'larg', 'esp', 'peso']);
  assert.strictEqual(rel.linhas[0].peso, 298);
  assert.deepStrictEqual(rel.linhas.map((a) => a.numero), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.strictEqual(rel.variaveis.find((v) => v.chave === 'esp').resumo.n, 5);
  assert.strictEqual(rel.pesoTotal, 3686);
  assert.deepStrictEqual(rel.relacoes.map((r) => r.x.chave), ['comp', 'larg', 'esp']);
  assert.ok(rel.relacoes[0].reg.r > 0.95); // posta mais comprida pesa mais
  // Sem nenhuma espessura informada, ela não aparece no relatório.
  const semEsp = N.relatorio(g, amostras.map((a) => Object.assign({}, a, { esp: null })));
  assert.deepStrictEqual(semEsp.variaveis.map((v) => v.chave), ['comp', 'larg', 'peso']);
  // Amostragem vazia não quebra.
  const vazio = N.relatorio(g, []);
  assert.deepStrictEqual([vazio.n, vazio.fora.length, vazio.pesoTotal], [0, 0, 0]);
});

teste('CSV para o Excel brasileiro: BOM, ponto e vírgula, vírgula decimal e aspas', () => {
  const { g, amostras } = exemplo();
  amostras[0].obs = 'com "pele"; lado B';
  const csv = N.csv(N.relatorio(g, amostras));
  assert.ok(csv.startsWith('﻿Campo;Valor\r\nProduto;Posta de bacalhau\r\nLote;2231-A\r\n'));
  assert.ok(csv.includes('Estatística;Comprimento (mm);Largura (mm);Espessura (mm);Peso (g)\r\nAmostras;12;12;5;12\r\n'));
  assert.ok(csv.includes('Média;174,417;78,167;32;307,167\r\n'));
  assert.ok(csv.includes('Nº;Data;Hora;Comprimento (mm);Largura (mm);Espessura (mm);Peso (g);Origem das medidas;Observação\r\n'));
  assert.ok(csv.includes('1;30/11/2026;09:00;172;78;30;298;digitada;"com ""pele""; lado B"\r\n'));
  assert.ok(csv.includes('Peso × comprimento;12;0,'));
  assert.strictEqual(N.nomeArquivo(g, 'csv'), 'posta-de-bacalhau-lote-2231-a-20261130.csv');
  assert.strictEqual(N.nomeArquivo(N.novaAmostragem({ produto: 'Filé / Lombo çã' }, '2026-01-05T08:00:00'), 'xlsx'), 'file-lombo-ca-20260105.xlsx');
});

// Lê um zip sem compressão (o que planilha.js escreve) e confere tamanhos e CRC de cada arquivo.
function abrirZip(bytes) {
  const b = Buffer.from(bytes), arquivos = {};
  const fim = b.length - 22;
  assert.strictEqual(b.readUInt32LE(fim), 0x06054b50, 'fim do diretório central');
  let pos = b.readUInt32LE(fim + 16);
  for (let i = 0; i < b.readUInt16LE(fim + 10); i++) {
    assert.strictEqual(b.readUInt32LE(pos), 0x02014b50);
    const crc = b.readUInt32LE(pos + 16), tam = b.readUInt32LE(pos + 24), nomeTam = b.readUInt16LE(pos + 28), local = b.readUInt32LE(pos + 42);
    const nome = b.toString('utf8', pos + 46, pos + 46 + nomeTam);
    assert.strictEqual(b.readUInt32LE(local), 0x04034b50);
    const dados = b.subarray(local + 30 + b.readUInt16LE(local + 26), local + 30 + b.readUInt16LE(local + 26) + tam);
    assert.strictEqual(zlib.crc32(dados) >>> 0, crc, 'CRC de ' + nome);
    arquivos[nome] = dados.toString('utf8');
    pos += 46 + nomeTam;
  }
  return arquivos;
}

teste('planilha .xlsx: zip válido, uma folha por tabela, números como números', () => {
  const { g, amostras } = exemplo();
  amostras[1].obs = 'A&B <ok>';
  const t = N.tabelas(N.relatorio(g, amostras));
  const arquivos = abrirZip(P.gerar([t.resumo, t.amostras, t.relacoes, t.dados]));
  assert.deepStrictEqual(Object.keys(arquivos), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml',
    'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/worksheets/sheet3.xml', 'xl/worksheets/sheet4.xml']);
  assert.ok(arquivos['xl/workbook.xml'].includes('<sheet name="Resumo estatístico" sheetId="1" r:id="rId1"/><sheet name="Amostras" sheetId="2"'));
  const resumo = arquivos['xl/worksheets/sheet1.xml'], lista = arquivos['xl/worksheets/sheet2.xml'];
  assert.ok(resumo.includes('<c r="A3" t="inlineStr"><is><t xml:space="preserve">Média</t></is></c><c r="B3"><v>174.417</v></c>'));
  assert.ok(lista.includes('<c r="A2"><v>1</v></c>') && lista.includes('<v>298</v>'));
  assert.ok(lista.includes('A&amp;B &lt;ok&gt;'));
  assert.ok(lista.includes('<c r="A1" s="1" t="inlineStr">')); // cabeçalho em negrito
  assert.deepStrictEqual([0, 25, 26, 27, 701, 702].map(P.coluna), ['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
  assert.strictEqual(P.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

teste('backup: ida e volta, sem as fotos inteiras, e arquivo estranho recusado', () => {
  const { g, amostras } = exemplo();
  amostras[0].foto = true; amostras[0].mini = 'data:image/jpeg;base64,AAAA';
  amostras[1].mini = 'javascript:alert(1)';
  const texto = JSON.stringify(N.montarBackup([g], amostras, { quadroMm: 5 }, '2026-11-30T12:00:00'));
  const lido = N.lerBackup(texto);
  assert.strictEqual(lido.amostragens.length, 1);
  assert.strictEqual(lido.amostras.length, 12);
  assert.strictEqual(lido.config.quadroMm, 5);
  assert.strictEqual(lido.amostras[0].foto, undefined);
  assert.strictEqual(lido.amostras[0].mini, 'data:image/jpeg;base64,AAAA');
  assert.strictEqual(lido.amostras[1].mini, undefined); // miniatura que não é imagem não entra
  assert.deepStrictEqual([lido.amostras[2].comp, lido.amostras[2].peso, lido.amostras[2].id], [180, 331, amostras[2].id]);
  // Amostra de amostragem que não veio, ou sem peso, fica de fora.
  const torto = JSON.parse(texto);
  torto.amostras[3].amostragem = 'outra'; torto.amostras[4].peso = null; torto.config.quadroMm = -3;
  const limpo = N.lerBackup(torto);
  assert.strictEqual(limpo.amostras.length, 10);
  assert.strictEqual(limpo.config.quadroMm, 10);
  assert.throws(() => N.lerBackup('não é json'), /não é um backup/);
  assert.throws(() => N.lerBackup('{"app":"outro","amostragens":[],"amostras":[]}'), /não é um backup/);
  assert.throws(() => N.lerBackup(Object.assign(JSON.parse(texto), { formato: 99 })), /versão mais nova/);
});

// ---------- leitura da foto ----------

// Mede a posta de uma foto de mentira como o app faz: régua achada na grade (10 mm por quadro) + retângulo da posta.
function medir(opcoes, extra) {
  const r = V.analisar(desenhar(opcoes), extra);
  const m = r.regua && r.produto ? N.medidas({ escala: { a: r.regua.a, b: r.regua.b, mm: r.regua.celulas * 10 }, comp: r.produto.comp, larg: r.produto.larg }) : null;
  return Object.assign(r, { m });
}
const erro = (medido, real) => Math.abs(medido / real - 1);

teste('foto de cima: acha a grade, encaixa a régua e mede a posta com erro menor que 1%', () => {
  const r = medir({});
  perto(r.grade.periodo, 24, 0.1); // 2,4 px por mm × 10 mm
  assert.ok(Math.abs(r.grade.angulo) < 0.005 && r.grade.confianca > 0.8 && !r.grade.inclinada);
  assert.deepStrictEqual([r.regua.celulas, r.regua.encaixada], [10, true]);
  perto(N.distancia(r.regua.a, r.regua.b), 240, 0.8);
  assert.ok(erro(r.m.comp, 170) < 0.01 && erro(r.m.larg, 75) < 0.01, `${r.m.comp} × ${r.m.larg}`);
  assert.strictEqual(r.produto.caixa.length, 4);
  assert.strictEqual(r.produto.naBorda, false);
  assert.strictEqual(r.produto.mascara, undefined); // o que é só de uso interno não sai
  assert.strictEqual(r.grade.realce, undefined);
  // A régua fica fora da posta.
  const lim = r.produto.limites;
  assert.ok(Math.min(r.regua.a.y, r.regua.b.y) > lim.y1 || Math.max(r.regua.a.y, r.regua.b.y) < lim.y0);
});

teste('tapete e posta girados, foto de perto, de longe e em pé: erro menor que 2%', () => {
  const casos = [
    [{ giro: 7, produto: { giro: 25 } }, 170, 75],
    [{ giro: -20, produto: { giro: -40, comp: 140, larg: 90 } }, 140, 90],
    [{ giro: 44, produto: { giro: 10 } }, 170, 75],
    [{ pxPorMm: 1.4, produto: { comp: 200, larg: 80 } }, 200, 80],
    [{ pxPorMm: 4.2, produto: { comp: 120, larg: 60 } }, 120, 60],
    [{ w: 768, h: 1024, produto: { giro: 80 } }, 170, 75],
    [{ desfoque: 1, ruido: 7, produto: { pele: 0.45, giro: -15 } }, 170, 75],
  ];
  for (const [opcoes, comp, larg] of casos) {
    const r = medir(opcoes);
    assert.ok(r.m && r.regua.encaixada, JSON.stringify(opcoes));
    perto(r.grade.angulo * 180 / Math.PI, opcoes.giro || 0, 0.5);
    assert.ok(erro(r.m.comp, comp) < 0.02 && erro(r.m.larg, larg) < 0.02, `${JSON.stringify(opcoes)} → ${r.m.comp.toFixed(1)} × ${r.m.larg.toFixed(1)}`);
  }
});

teste('outras cores de tapete, linhas fracas e mesa aparecendo em volta', () => {
  const casos = [
    { tapete: { cor: [40, 80, 150], linha: [240, 240, 240] } },
    { tapete: { cor: [30, 30, 32], linha: [220, 220, 220] } },
    { tapete: { linha: [70, 140, 112] }, ruido: 6 },
    { tapete: { forteACada: 0 } },
    { tapete: { largura: 330, altura: 240 }, pxPorMm: 2.2 },
  ];
  for (const opcoes of casos) {
    const r = medir(opcoes);
    assert.ok(r.m, JSON.stringify(opcoes));
    assert.ok(erro(r.m.comp, 170) < 0.02 && erro(r.m.larg, 75) < 0.02, `${JSON.stringify(opcoes)} → ${r.m.comp.toFixed(1)} × ${r.m.larg.toFixed(1)}`);
  }
});

teste('câmera inclinada: mede mesmo assim e avisa', () => {
  assert.strictEqual(medir({ inclinacao: 4 }).grade.inclinada, false); // um pouco torta, como toda foto na mão
  const r = medir({ inclinacao: 10, giro: 3 });
  assert.strictEqual(r.grade.inclinada, true);
  assert.ok(erro(r.m.comp, 170) < 0.05 && erro(r.m.larg, 75) < 0.05);
});

teste('sem grade não inventa régua; sem posta não inventa posta', () => {
  const semLinhas = { tapete: { linha: [38, 110, 84] } };
  const a = V.analisar(desenhar(semLinhas));
  assert.deepStrictEqual([a.grade, a.regua], [null, null]);
  assert.ok(a.produto); // a posta continua sendo achada
  const b = V.analisar(desenhar(Object.assign({ produto: null, ruido: 14 }, semLinhas)));
  assert.deepStrictEqual([b.grade, b.regua, b.produto], [null, null, null]);
  const c = V.analisar(desenhar({ produto: null }));
  assert.strictEqual(c.produto, null);
  assert.ok(c.regua.encaixada); // tapete vazio: a régua sai, a posta não
  assert.strictEqual(V.analisar({ w: 40, h: 30, dados: new Uint8ClampedArray(40 * 30 * 4) }).grade, null); // foto minúscula
});

teste('posta que enche a foto é medida; posta cortada pela borda é apontada', () => {
  const grande = medir({ produto: { comp: 300, larg: 180 } });
  assert.ok(erro(grande.m.comp, 300) < 0.02 && erro(grande.m.larg, 180) < 0.02);
  assert.strictEqual(medir({ produto: { x: 150 } }).produto.naBorda, true);
});

teste('tapete com linhas no meio do quadro: vale o menor espaçamento visível; o da foto anterior desempata', () => {
  // Linhas fracas a cada 5 mm: o quadro continua sendo o de 10 mm.
  perto(medir({ tapete: { meio: 0.1 } }).grade.periodo, 24, 0.1);
  // Linhas fortes a cada 5 mm: a grade que se vê é a de 5 mm (o app aprende o tamanho do quadro quando a pessoa corrige a régua).
  perto(medir({ tapete: { meio: 0.6 } }).grade.periodo, 12, 0.1);
  // O período esperado não força um valor que a foto não mostra.
  perto(medir({}, { periodoEsperado: 12 }).grade.periodo, 24, 0.1);
});

teste('peças da leitura: envoltória, menor retângulo e limiar', () => {
  const env = V.envoltoria([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 1 }, { x: 1, y: 1 }]);
  assert.strictEqual(env.length, 4);
  // Retângulo 4 × 2 girado 30°: o menor retângulo devolve os mesmos lados.
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const ret = V.menorRetangulo(V.envoltoria([[0, 0], [4, 0], [4, 2], [0, 2]].map(([x, y]) => ({ x: x * c - y * s, y: x * s + y * c }))));
  perto(Math.max(ret.s1 - ret.s0, ret.t1 - ret.t0), 4, 1e-9); perto(Math.min(ret.s1 - ret.s0, ret.t1 - ret.t0), 2, 1e-9);
  const hist = new Int32Array(256); hist[10] = 900; hist[12] = 100; hist[200] = 150; hist[210] = 50;
  const corte = V.otsu(hist);
  assert.ok(corte >= 12 && corte < 200);
  const menor = V.reduzir({ w: 4, h: 2, dados: Uint8ClampedArray.from([10, 10, 10, 255, 30, 30, 30, 255, 100, 0, 0, 255, 100, 0, 0, 255, 20, 20, 20, 255, 20, 20, 20, 255, 100, 0, 0, 255, 100, 0, 0, 255]) }, 2);
  assert.deepStrictEqual(Array.from(menor.dados), [20, 20, 20, 255, 100, 0, 0, 255]);
});

console.log(`\n${n} testes passaram.`);
