#!/usr/bin/env node
// Teste da interface no Chromium (Playwright), com fotos de mentira de tamanho conhecido:
//   node teste-interface.js            roda os testes
//   node teste-interface.js --capturas roda e regrava as imagens de capturas/
'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
let playwright;
try { playwright = require('playwright'); } catch (e) { playwright = require('/opt/node22/lib/node_modules/playwright'); }
const N = require('./core.js');
const { desenhar, png } = require('./ferramentas/cena.js');

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const servidor = http.createServer((req, res) => {
  const arq = path.join(__dirname, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!arq.startsWith(__dirname) || !fs.existsSync(arq)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(arq)] || 'application/octet-stream' });
  fs.createReadStream(arq).pipe(res);
});

// Fotos de mentira (1024 × 768, 2,4 px por mm, quadros de 10 mm). As medidas da posta são conhecidas.
const arquivo = (nome, opcoes) => ({ name: nome, mimeType: 'image/png', buffer: png(desenhar(opcoes)) });
const FOTO_A = arquivo('posta-a.png', { giro: 4, produto: { comp: 170, larg: 75, giro: 18 } });
const FOTO_B = arquivo('posta-b.png', { giro: -3, produto: { comp: 150, larg: 88, giro: -30, x: 10, y: -6 } });
const SEM_GRADE = arquivo('sem-grade.png', { tapete: { linha: [38, 110, 84] } }); // tapete liso, com posta
const SEM_NADA = arquivo('sem-nada.png', { tapete: { linha: [38, 110, 84] }, produto: null }); // tapete liso e vazio

// Amostragem de exemplo (sempre a mesma): postas parecidas, com a espessura informada em parte delas e uma posta que destoa.
function exemplo(quantas, comMiniatura) {
  let x = 6;
  const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const normal = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.732;
  const g = N.novaAmostragem({ lote: '2231-A', fornecedor: 'Noruega Seafood' }, '2026-11-30T08:40:00');
  const amostras = [];
  for (let i = 0; i < quantas; i++) {
    const destoa = i === quantas - 4;
    const comp = Math.round(destoa ? 232 : 172 + normal() * 8), larg = Math.round(destoa ? 97 : 77 + normal() * 3.5), esp = Math.round(33 + normal() * 1.6);
    const peso = Math.round(comp * larg * esp * 0.00072 + normal() * 6);
    const a = N.novaAmostra(g.id, { comp, larg, peso, esp: i % 3 === 2 ? null : esp, obs: i === 5 ? 'com pele' : '' }, new Date(2026, 10, 30, 8, 42 + i * 2).toISOString());
    // Marca de que a medida veio de foto (a foto inteira não acompanha o exemplo).
    a.medida = { w: 1024, h: 768, escala: { a: { x: 392, y: 600 }, b: { x: 632, y: 600 }, mm: 100 }, comp: { a: { x: 512 - comp * 1.2, y: 384 }, b: { x: 512 + comp * 1.2, y: 384 } }, larg: { a: { x: 512, y: 384 - larg * 1.2 }, b: { x: 512, y: 384 + larg * 1.2 } } };
    // A miniatura não mexe nos sorteios das medidas: com ou sem ela, os números do exemplo são os mesmos.
    if (comMiniatura) a.mini = 'data:image/png;base64,' + png(desenhar({ w: 168, h: 168, pxPorMm: 168 / (comp * 1.3), ruido: 3, semente: i + 3, giro: (i * 7) % 5 - 2, produto: { comp, larg, giro: (i * 37) % 31 - 15 } })).toString('base64');
    amostras.push(a);
  }
  return { g, amostras };
}

(async () => {
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const url = 'http://127.0.0.1:' + servidor.address().port + '/';
  const nav = await playwright.chromium.launch();
  const capturas = process.argv.includes('--capturas');
  let n = 0;

  // dados: { g, amostras } gravados no banco antes de o app abrir; cfg: preferências; dialogo: como responder aos confirm().
  async function abrir({ dados, cfg, opcoes, dialogo } = {}) {
    const ctx = await nav.newContext(Object.assign({ viewport: { width: 412, height: 860 }, deviceScaleFactor: capturas ? 2 : 1, locale: 'pt-BR', acceptDownloads: true }, opcoes));
    const pag = await ctx.newPage();
    await pag.clock.setFixedTime(new Date('2026-11-30T09:00:00'));
    const erros = [], perguntas = [];
    pag.on('pageerror', (e) => erros.push(e.message));
    pag.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
    pag.on('dialog', (d) => { perguntas.push(d.message()); if (dialogo && dialogo(d.message()) === false) d.dismiss(); else d.accept(); });
    await pag.goto(url);
    await pag.waitForSelector('#app > *:not(.vazio)');
    if (dados || cfg) {
      if (dados) await pag.evaluate(([g, a]) => window.Banco.importar(g, a), [[].concat(dados.g), dados.amostras]);
      if (cfg) await pag.evaluate((c) => localStorage.setItem('posta_cfg', JSON.stringify(c)), cfg);
      await pag.reload();
      await pag.waitForSelector(dados ? '.ficha' : '#primeira');
    }
    return { ctx, pag, erros, perguntas };
  }
  const aba = (pag, nome) => pag.click(`.abas [data-aba="${nome}"]`);
  const hora = (pag, minuto) => pag.clock.setFixedTime(new Date(2026, 10, 30, 9, minuto)); // cada amostra num minuto diferente
  const cfg = (pag) => pag.evaluate(() => JSON.parse(localStorage.getItem('posta_cfg')));
  const banco = (pag) => pag.evaluate(() => window.Banco.carregar());
  const captura = (pag, nome) => (capturas ? pag.screenshot({ path: path.join(__dirname, 'capturas', nome) }) : null);
  const mm = async (pag, id) => parseFloat((await pag.textContent(id)).replace(/\./g, '').replace(',', '.'));
  const esconderAviso = (pag) => pag.evaluate(() => { document.getElementById('aviso').hidden = true; });
  async function teste(nome, fn) { await fn(); n++; console.log('ok  ' + nome); }

  async function comecar(pag, lote) {
    await pag.fill('#primeira [name=lote]', lote || '2231-A');
    await pag.click('#primeira button');
    await pag.waitForSelector('[data-acao="fotografar"]');
  }
  // Envia uma foto pelo campo da câmera (ou da galeria) e espera a leitura terminar.
  async function fotografar(pag, arquivos, campo) {
    await pag.setInputFiles(campo || '#camera', arquivos);
    await pag.waitForSelector('#medir:not([hidden])');
    await pag.waitForSelector('#lendo', { state: 'hidden' });
  }
  // Toca numa amostra da lista e espera a foto guardada abrir na tela de medição.
  async function reabrir(pag) {
    await pag.click('.amostra');
    await pag.waitForSelector('#medir:not([hidden])');
    await pag.waitForSelector('#lendo', { state: 'hidden' });
  }
  const pontos = (pag) => pag.evaluate(() => document.getElementById('tela').medidor.pontosNaTela());
  const linhas = (pag) => pag.evaluate(() => document.getElementById('tela').medidor.ler());
  async function arrastar(pag, de, dx, dy) {
    await pag.mouse.move(de.x, de.y);
    await pag.mouse.down();
    await pag.mouse.move(de.x + dx / 2, de.y + dy / 2, { steps: 3 });
    await pag.mouse.move(de.x + dx, de.y + dy, { steps: 3 });
    await pag.mouse.up();
  }

  await teste('primeira abertura: pede a amostragem, explica a foto e guarda no aparelho', async () => {
    const { ctx, pag, erros } = await abrir();
    assert.strictEqual(await pag.textContent('#sub'), 'Dimensões e peso pela foto no tapete milimetrado');
    assert.strictEqual(await pag.inputValue('#primeira [name=produto]'), 'Posta de bacalhau');
    assert.strictEqual(await pag.locator('.passos li').count(), 4);
    await pag.fill('#primeira [name=fornecedor]', 'Noruega Seafood');
    await comecar(pag);
    assert.strictEqual(await pag.textContent('#sub'), 'Posta de bacalhau · lote 2231-A · 0 amostras');
    assert.ok((await pag.textContent('.ficha')).includes('Lote 2231-A · Noruega Seafood · 30/11/2026'));
    assert.strictEqual(await pag.locator('.amostra').count(), 0);
    await aba(pag, 'relatorio');
    assert.ok((await pag.textContent('#app')).includes('Ainda não há amostras'));
    await pag.reload();
    await pag.waitForSelector('.ficha');
    assert.strictEqual(await pag.textContent('.ficha h2'), 'Posta de bacalhau');
    assert.strictEqual((await banco(pag)).amostragens.length, 1);
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('foto: lê a grade e a posta, propõe as medidas e guarda com o peso', async () => {
    const { ctx, pag, erros } = await abrir();
    await comecar(pag);
    await fotografar(pag, FOTO_A);
    assert.strictEqual(await pag.textContent('#medir-titulo'), 'Amostra nº 1');
    assert.ok(Math.abs(await mm(pag, '#v-comp') - 170) <= 3 && Math.abs(await mm(pag, '#v-larg') - 75) <= 2, await pag.textContent('#v-comp'));
    assert.strictEqual(await pag.inputValue('#c-mm'), '100');
    assert.ok((await pag.textContent('#medir-dica')).startsWith('Confira: a régua amarela cobre 10 quadros do tapete (100 mm)'));
    assert.strictEqual(await pag.getAttribute('#medir-dica', 'class'), 'medir-dica');
    assert.ok(await pag.isHidden('[data-acao="excluir-amostra"]'));
    assert.strictEqual(await pag.evaluate(() => document.querySelector('main').inert), true); // o fundo não recebe toque nem foco
    // Sem peso não salva.
    await pag.click('#b-salvar');
    assert.strictEqual(await pag.textContent('#aviso'), 'Informe o peso em gramas.');
    assert.ok(await pag.isVisible('#medir'));
    await pag.fill('#c-peso', '298');
    await pag.fill('#c-esp', 'abc');
    await pag.click('#b-salvar');
    assert.strictEqual(await pag.textContent('#aviso'), 'Confira a espessura (ou deixe em branco).');
    await pag.fill('#c-esp', '32,5');
    await pag.fill('#c-obs', 'com pele');
    await esconderAviso(pag);
    await captura(pag, '2-medicao.png');
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.ok((await pag.textContent('#aviso')).startsWith('Amostra nº 1 guardada: 1'));
    assert.strictEqual(await pag.locator('.amostra').count(), 1);
    const texto = await pag.textContent('.amostra');
    assert.ok(/1[67]\d × 7\d mm/.test(texto) && texto.includes('298 g') && texto.includes('esp. 33 mm') && texto.includes('com pele'), texto);
    assert.strictEqual(await pag.textContent('#sub'), 'Posta de bacalhau · lote 2231-A · 1 amostra');
    await pag.waitForFunction(() => window.Banco.carregar().then((d) => d.amostras.length === 1));
    const a = (await banco(pag)).amostras[0];
    assert.ok(Math.abs(a.comp - 170) < 3.4 && Math.abs(a.larg - 75) < 1.5 && a.peso === 298 && a.esp === 32.5 && a.foto === true);
    assert.deepStrictEqual([a.medida.w, a.medida.h, a.medida.escala.mm, a.medida.origem], [1024, 768, 100, { escala: 'auto', produto: 'auto' }]);
    assert.ok(a.mini.startsWith('data:image/jpeg;base64,'));
    const foto = await pag.evaluate((id) => window.Banco.lerFoto(id).then((b) => ({ tipo: b.type, tamanho: b.size })), a.id);
    assert.ok(foto.tipo === 'image/jpeg' && foto.tamanho > 20000, JSON.stringify(foto));
    // Fechou e abriu de novo: a amostra continua lá, com a miniatura.
    await pag.reload();
    await pag.waitForSelector('.amostra img');
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('salvar e fotografar outra: abre a câmera de novo e numera a amostra seguinte', async () => {
    const { ctx, pag, erros } = await abrir();
    await comecar(pag);
    await fotografar(pag, FOTO_A);
    assert.strictEqual(await pag.textContent('#b-proxima'), 'Salvar e fotografar outra');
    await pag.fill('#c-peso', '298');
    const [escolha] = await Promise.all([pag.waitForEvent('filechooser'), pag.click('#b-proxima')]);
    await hora(pag, 2);
    await escolha.setFiles(FOTO_B);
    await pag.waitForSelector('#lendo', { state: 'hidden' });
    assert.strictEqual(await pag.textContent('#medir-titulo'), 'Amostra nº 2');
    assert.strictEqual(await pag.inputValue('#c-peso'), ''); // os campos voltam vazios
    assert.ok(Math.abs(await mm(pag, '#v-comp') - 150) <= 3 && Math.abs(await mm(pag, '#v-larg') - 88) <= 2);
    // Enter no campo do peso vale como o botão principal; cancelar a câmera deixa na lista.
    await pag.fill('#c-peso', '305');
    const [outra] = await Promise.all([pag.waitForEvent('filechooser'), pag.press('#c-peso', 'Enter')]);
    await outra.setFiles([]);
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(await pag.locator('.amostra').count(), 2);
    assert.ok((await pag.textContent('.amostra >> nth=0')).includes('Nº 2')); // a mais nova fica em cima
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('régua: corrigir o valor ensina o tamanho do quadro do tapete, com confirmação', async () => {
    let aceitar = false;
    const { ctx, pag, erros, perguntas } = await abrir({ dialogo: () => aceitar });
    await comecar(pag);
    await fotografar(pag, FOTO_A);
    const antes = await mm(pag, '#v-comp');
    await pag.fill('#c-mm', '50'); // neste tapete, dez quadros dão 50 mm
    assert.ok(Math.abs(await mm(pag, '#v-comp') - antes / 2) <= 1);
    assert.ok((await pag.textContent('#medir-dica')).includes('10 quadros do tapete (50 mm)'));
    await pag.fill('#c-peso', '120');
    await pag.click('#b-salvar'); // responde "cancelar": nada muda
    assert.ok(perguntas[0].includes('cada quadro do seu tapete mede 5 mm?'));
    assert.ok(await pag.isVisible('#medir'));
    assert.strictEqual((await cfg(pag)).quadroMm, 10);
    aceitar = true;
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual((await cfg(pag)).quadroMm, 5);
    // A foto seguinte já sai com o quadro de 5 mm, sem perguntar de novo.
    await hora(pag, 3);
    await fotografar(pag, FOTO_B);
    assert.strictEqual(await pag.inputValue('#c-mm'), '50');
    assert.ok(Math.abs(await mm(pag, '#v-comp') - 75) <= 2);
    await pag.fill('#c-peso', '110');
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(perguntas.length, 2);
    // Régua sem valor não salva.
    await hora(pag, 4);
    await fotografar(pag, FOTO_A);
    await pag.fill('#c-mm', '');
    assert.strictEqual(await pag.textContent('#v-comp'), '—');
    await pag.fill('#c-peso', '100');
    await pag.click('#b-salvar');
    assert.strictEqual(await pag.textContent('#aviso'), 'Informe quantos milímetros a régua amarela cobre.');
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('arrastar as pontas: a medida acompanha, a ponta não sai da foto e o meio leva a linha inteira', async () => {
    const { ctx, pag, erros } = await abrir();
    await comecar(pag);
    await fotografar(pag, FOTO_A);
    const escala = async () => { const l = await linhas(pag); return N.distancia(l.escala.a, l.escala.b) / 100; };
    const comp0 = await mm(pag, '#v-comp'), p0 = await pontos(pag), l0 = await linhas(pag);
    // Estica o comprimento 40 px de tela para a direita (ponta b, a da direita).
    await arrastar(pag, p0.comp.b, 40, 0);
    const l1 = await linhas(pag), k = (p0.comp.b.x - p0.comp.a.x) / (l0.comp.b.x - l0.comp.a.x); // px de tela por px da foto
    assert.ok(Math.abs(l1.comp.b.x - l0.comp.b.x - 40 / k) < 1.5 && Math.abs(l1.comp.b.y - l0.comp.b.y) < 1.5);
    assert.deepStrictEqual(l1.comp.a, l0.comp.a); // a outra ponta não se mexe
    const esperado = N.distancia(l1.comp.a, l1.comp.b) / await escala();
    assert.ok(await mm(pag, '#v-comp') > comp0 + 20 && Math.abs(await mm(pag, '#v-comp') - esperado) <= 0.6);
    // Arrastar para fora da foto para na borda.
    await arrastar(pag, (await pontos(pag)).larg.a, 0, -900);
    assert.strictEqual((await linhas(pag)).larg.a.y, 0);
    // Pegar a régua pelo meio leva as duas pontas juntas; o tamanho não muda, mas ela deixa de ser a automática.
    const pr = (await pontos(pag)).escala, r0 = (await linhas(pag)).escala;
    await arrastar(pag, { x: (pr.a.x + pr.b.x) / 2, y: (pr.a.y + pr.b.y) / 2 }, 12, -20);
    const r1 = (await linhas(pag)).escala;
    assert.ok(Math.abs(N.distancia(r1.a, r1.b) - N.distancia(r0.a, r0.b)) < 1e-6 && Math.abs((r1.a.y - r0.a.y) - (r1.b.y - r0.b.y)) < 1e-6 && r1.a.y < r0.a.y - 10);
    assert.ok((await pag.textContent('#medir-dica')).startsWith('Arraste as pontas para ajustar. A régua amarela precisa cobrir exatamente 100 mm'));
    // Dobrar o tamanho da régua na foto reduz as medidas à metade.
    const larg1 = await mm(pag, '#v-larg'), pe = (await pontos(pag)).escala;
    await arrastar(pag, pe.b, pe.b.x - pe.a.x, pe.b.y - pe.a.y);
    assert.ok(Math.abs(await mm(pag, '#v-larg') - larg1 / 2) <= 1.5);
    // "Ler de novo" volta à proposta automática.
    await pag.click('[data-acao="reler"]');
    await pag.waitForFunction((v) => document.getElementById('v-comp').textContent === v, String(comp0) + ' mm');
    assert.ok((await pag.textContent('#medir-dica')).startsWith('Confira:'));
    // Fechar depois de mexer pergunta antes de descartar.
    await arrastar(pag, (await pontos(pag)).comp.a, -10, 0);
    await pag.click('[data-acao="fechar-medir"]');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(await pag.locator('.amostra').count(), 0);
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('foto sem grade e sem posta: pede o ajuste à mão e não salva antes dele', async () => {
    const { ctx, pag, erros, perguntas } = await abrir();
    await comecar(pag);
    await fotografar(pag, SEM_NADA);
    assert.ok((await pag.textContent('#medir-dica')).startsWith('Não achei a grade do tapete.'));
    assert.strictEqual(await pag.getAttribute('#medir-dica', 'class'), 'medir-dica alerta');
    await pag.fill('#c-peso', '250');
    await pag.click('#b-salvar');
    assert.strictEqual(await pag.textContent('#aviso'), 'Antes de salvar, ajuste a régua amarela sobre o tapete.');
    await arrastar(pag, (await pontos(pag)).escala.b, -30, 0);
    assert.ok((await pag.textContent('#medir-dica')).startsWith('Não achei a posta.'));
    await pag.click('#b-salvar');
    assert.strictEqual(await pag.textContent('#aviso'), 'Antes de salvar, ajuste as linhas C e L sobre a posta.');
    await arrastar(pag, (await pontos(pag)).comp.b, 20, 0);
    assert.strictEqual(await pag.getAttribute('#medir-dica', 'class'), 'medir-dica');
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(await pag.locator('.amostra').count(), 1);
    await pag.waitForFunction(() => window.Banco.carregar().then((d) => d.amostras.length === 1));
    assert.deepStrictEqual((await banco(pag)).amostras[0].medida.origem, { escala: 'manual', produto: 'manual' });
    // Na foto seguinte sem grade, a régua da anterior é repetida (e a posta, que aparece, é achada).
    await hora(pag, 5);
    await fotografar(pag, SEM_GRADE);
    assert.ok((await pag.textContent('#medir-dica')).startsWith('Não achei a grade nesta foto e repeti a régua da foto anterior.'));
    const anterior = (await banco(pag)).amostras[0].medida.escala, agora = (await linhas(pag)).escala;
    assert.deepStrictEqual([agora.a, agora.b], [anterior.a, anterior.b]);
    await pag.fill('#c-peso', '260');
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(await pag.locator('.amostra').count(), 2);
    // Fechar uma foto em que nada foi mexido não pergunta nada.
    await hora(pag, 6);
    await fotografar(pag, FOTO_A);
    await pag.keyboard.press('Escape');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.deepStrictEqual(perguntas, []);
    // Arquivo que não é imagem é recusado com aviso.
    await pag.setInputFiles('#galeria', { name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') });
    assert.strictEqual(await pag.textContent('#aviso'), 'Escolha uma foto.');
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('várias fotos da galeria: uma depois da outra, cada uma com o seu peso', async () => {
    let aceitar = true;
    const { ctx, pag, erros, perguntas } = await abrir({ dialogo: () => aceitar });
    await comecar(pag);
    await fotografar(pag, [FOTO_A, FOTO_B, FOTO_A], '#galeria');
    assert.strictEqual(await pag.textContent('#medir-titulo'), 'Amostra nº 1 · foto 1 de 3');
    assert.ok(await pag.isHidden('#b-salvar'));
    assert.strictEqual(await pag.textContent('#b-proxima'), 'Salvar e abrir a próxima foto');
    await pag.fill('#c-peso', '298');
    await hora(pag, 1);
    await pag.click('#b-proxima');
    await pag.waitForFunction(() => document.getElementById('medir-titulo').textContent === 'Amostra nº 2 · foto 2 de 3' && document.getElementById('lendo').hidden);
    assert.ok(Math.abs(await mm(pag, '#v-comp') - 150) <= 3);
    // Fechar no meio da fila pergunta; "cancelar" continua na foto.
    aceitar = false;
    await pag.click('[data-acao="fechar-medir"]');
    assert.strictEqual(perguntas[0], 'Descartar esta foto e as 1 que faltam?');
    assert.ok(await pag.isVisible('#medir'));
    aceitar = true;
    await pag.fill('#c-peso', '305');
    await hora(pag, 2);
    await pag.click('#b-proxima');
    await pag.waitForFunction(() => document.getElementById('medir-titulo').textContent === 'Amostra nº 3 · foto 3 de 3' && document.getElementById('lendo').hidden);
    // Na última foto da galeria só há "Salvar".
    assert.ok(await pag.isVisible('#b-salvar') && await pag.isHidden('#b-proxima'));
    await pag.fill('#c-peso', '301');
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(await pag.locator('.amostra').count(), 3);
    assert.deepStrictEqual(await pag.locator('.amostra .peso').allTextContents(), ['301 g', '305 g', '298 g']);
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('sem foto: medidas digitadas, com conferência, correção e exclusão', async () => {
    const { ctx, pag, erros, perguntas } = await abrir();
    await comecar(pag);
    await pag.click('[data-acao="sem-foto"]');
    assert.strictEqual(await pag.textContent('#frm h3'), 'Amostra nº 1 sem foto');
    await pag.fill('#frm [name=comp]', '75'); // trocados de propósito: o comprimento é sempre a maior medida
    await pag.fill('#frm [name=larg]', '172,5');
    await pag.click('#frm .botoes .b:not(.l)');
    assert.strictEqual(await pag.textContent('#aviso'), 'Informe o peso em gramas.');
    assert.ok(await pag.evaluate(() => document.getElementById('dlg').open));
    await pag.fill('#frm [name=peso]', '290');
    await pag.fill('#frm [name=esp]', '0');
    await pag.click('#frm .botoes .b:not(.l)');
    assert.ok((await pag.textContent('#aviso')).startsWith('A espessura precisa ser maior que zero'));
    await pag.fill('#frm [name=esp]', '');
    await pag.click('#frm .botoes .b:not(.l)');
    assert.strictEqual(await pag.evaluate(() => document.getElementById('dlg').open), false);
    const texto = await pag.textContent('.amostra');
    assert.ok(texto.includes('173 × 75 mm') && texto.includes('290 g') && !texto.includes('esp.'), texto);
    assert.strictEqual(await pag.locator('.amostra .sem-foto').count(), 1);
    // Abre de novo pelo toque na lista, corrige e salva.
    await pag.click('.amostra');
    assert.strictEqual(await pag.textContent('#frm h3'), 'Amostra nº 1');
    assert.strictEqual(await pag.inputValue('#frm [name=comp]'), '172,5');
    await pag.fill('#frm [name=peso]', '295');
    await pag.fill('#frm [name=obs]', 'pesada de novo');
    await pag.click('#frm .botoes .b:not(.l):not(.perigo)');
    assert.ok((await pag.textContent('.amostra')).includes('295 g') && (await pag.textContent('.amostra')).includes('pesada de novo'));
    await pag.click('.amostra');
    await pag.click('#frm [data-excluir]');
    assert.strictEqual(perguntas[0], 'Excluir a amostra nº 1?');
    assert.strictEqual(await pag.locator('.amostra').count(), 0);
    await pag.waitForFunction(() => window.Banco.carregar().then((d) => d.amostras.length === 0));
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('conferir amostra guardada: reabre a foto com as linhas, corrige e exclui', async () => {
    const { ctx, pag, erros } = await abrir();
    await comecar(pag);
    await fotografar(pag, FOTO_A);
    await pag.fill('#c-peso', '298');
    await pag.fill('#c-esp', '32');
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    await pag.waitForFunction(() => window.Banco.carregar().then((d) => d.amostras.length === 1));
    const antes = (await banco(pag)).amostras[0];
    await reabrir(pag);
    assert.strictEqual(await pag.textContent('#medir-titulo'), 'Amostra nº 1');
    assert.deepStrictEqual([await pag.inputValue('#c-peso'), await pag.inputValue('#c-esp'), await pag.inputValue('#c-mm')], ['298', '32', '100']);
    assert.ok(await pag.isVisible('[data-acao="excluir-amostra"]') && await pag.isHidden('#b-proxima'));
    const l = await linhas(pag);
    assert.ok(Math.abs(l.comp.a.x - antes.medida.comp.a.x) < 1e-6 && Math.abs(l.escala.b.y - antes.medida.escala.b.y) < 1e-6);
    await arrastar(pag, (await pontos(pag)).comp.b, 25, 0);
    await pag.fill('#c-peso', '301');
    await pag.click('#b-salvar');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(await pag.textContent('#aviso'), 'Amostra atualizada.');
    await pag.waitForFunction(() => window.Banco.carregar().then((d) => d.amostras[0].peso === 301));
    const depois = (await banco(pag)).amostras[0];
    assert.ok(depois.id === antes.id && depois.criada === antes.criada && depois.comp > antes.comp + 10 && depois.foto === true);
    assert.strictEqual(await pag.locator('.amostra').count(), 1);
    // A foto inteira continua guardada depois da correção; excluir leva a foto junto.
    assert.ok(await pag.evaluate((id) => window.Banco.lerFoto(id).then((b) => b.size > 20000), antes.id));
    await reabrir(pag);
    await pag.click('[data-acao="excluir-amostra"]');
    await pag.waitForSelector('#medir', { state: 'hidden' });
    assert.strictEqual(await pag.locator('.amostra').count(), 0);
    await pag.waitForFunction((id) => window.Banco.lerFoto(id).then((b) => b === null), antes.id);
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('relatório: indicadores, resumo, gráficos, fora do padrão e tabela batem com o núcleo', async () => {
    const dados = exemplo(24);
    const rel = N.relatorio(dados.g, dados.amostras);
    const { ctx, pag, erros } = await abrir({ dados });
    await aba(pag, 'relatorio');
    assert.ok((await pag.textContent('.rel-topo')).includes('Posta de bacalhau · lote 2231-A · Noruega Seafood · 30/11/2026'));
    const v = (chave) => rel.variaveis.find((x) => x.chave === chave);
    const tiles = await pag.locator('.kpi > div').allTextContents();
    assert.strictEqual(tiles.length, 6);
    assert.strictEqual(tiles[0].replace(/\s+/g, ' ').trim(), 'Amostras241 fora do padrão');
    assert.ok(tiles[1].includes('Peso médio') && tiles[1].includes(N.fmt(v('peso').resumo.media, 0)) && tiles[1].includes(`de ${v('peso').resumo.min} a ${v('peso').resumo.max} g`), tiles[1]);
    assert.ok(tiles[4].includes('Espessura média') && tiles[4].includes('16 de 24 amostras'));
    assert.ok(tiles[5].includes(N.fmt(rel.pesoTotal / 1000, 2)) && tiles[5].includes('kg'));
    // Resumo estatístico: uma linha por estatística, uma coluna por grandeza.
    const tabela = pag.locator('.card:has(> h3:text-is("Resumo estatístico")) tbody tr');
    assert.strictEqual(await tabela.count(), N.ESTATISTICAS.length);
    assert.deepStrictEqual(await tabela.nth(1).locator('td').allTextContents(), ['comp', 'larg', 'esp', 'peso'].map((c) => N.fmt(v(c).resumo.media, 1)));
    assert.deepStrictEqual(await tabela.nth(3).locator('td').allTextContents(), ['comp', 'larg', 'esp', 'peso'].map((c) => N.fmt(v(c).resumo.dp, 1)));
    // Um histograma por grandeza (o peso primeiro) e uma dispersão por dimensão.
    assert.deepStrictEqual(await pag.locator('.graficos figure h3').allTextContents(),
      ['Distribuição do peso', 'Distribuição do comprimento', 'Distribuição da largura', 'Distribuição da espessura', 'Peso × comprimento', 'Peso × largura', 'Peso × espessura']);
    const classes = v('peso').histograma.classes;
    assert.strictEqual(await pag.locator('#h-peso .g-coluna').count(), classes.filter((c) => c.n).length);
    assert.strictEqual(await pag.locator('#h-peso .g-alvo').count(), classes.length);
    assert.ok((await pag.textContent('#h-peso')).includes('média ' + N.fmt(v('peso').resumo.media, 1)));
    assert.strictEqual(await pag.locator('#d-comp .g-ponto').count(), 24);
    assert.strictEqual(await pag.locator('#d-comp .g-ponto.fora').count(), 1);
    assert.strictEqual(await pag.locator('#d-esp .g-ponto').count(), 16);
    assert.ok((await pag.textContent('.graficos figure:has(#d-comp) .sub')).includes(`r = ${N.fmt(rel.relacoes[0].reg.r, 2)}`));
    // Passar o dedo numa coluna mostra a faixa e a contagem; no gráfico de pontos, a amostra mais próxima.
    await pag.locator('#h-peso .g-alvo').first().hover();
    assert.strictEqual(await pag.textContent('#h-peso .g-dica'), `${classes[0].de} a ${classes[0].ate} g${classes[0].n} ${classes[0].n === 1 ? 'amostra' : 'amostras'} · ${N.fmt(classes[0].pct, 0)}%`);
    await pag.locator('#d-comp').scrollIntoViewIfNeeded();
    const ponto = await pag.locator('#d-comp .g-ponto.fora').boundingBox();
    await pag.mouse.move(ponto.x + ponto.width / 2 + 6, ponto.y + ponto.height / 2 + 5);
    assert.ok((await pag.textContent('#d-comp .g-dica')).startsWith('Amostra nº 21232 mm · '), await pag.textContent('#d-comp .g-dica'));
    assert.ok((await pag.textContent('#d-comp .g-dica')).endsWith('fora do padrão'));
    // "Ver números" traz a mesma distribuição em tabela.
    await pag.click('figure:has(#h-peso) summary');
    assert.strictEqual(await pag.locator('figure:has(#h-peso) details tbody tr').count(), classes.length);
    // Fora do padrão e tabela das amostras.
    assert.strictEqual(rel.fora.length, 1);
    const fora = await pag.textContent('.fora-lista');
    assert.ok(fora.includes('Nº 21') && fora.includes('comprimento 232 mm (acima do padrão)') && fora.includes('largura 97 mm (acima do padrão)'), fora);
    assert.strictEqual(await pag.locator('.card:has(> h3:text-is("Amostras")) tbody tr').count(), 24);
    assert.strictEqual(await pag.locator('.card:has(> h3:text-is("Amostras")) tbody tr.fora').count(), 1);
    assert.ok((await pag.textContent('.card:has(> h3:text-is("Amostras")) tbody tr >> nth=5')).includes('com pele'));
    // Nada estoura a largura do celular.
    assert.ok(await pag.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('relatório: exporta CSV e Excel e manda imprimir', async () => {
    const dados = exemplo(24);
    const rel = N.relatorio(dados.g, dados.amostras);
    const { ctx, pag, erros } = await abrir({ dados });
    await aba(pag, 'relatorio');
    const baixar = async (acao) => {
      const [d] = await Promise.all([pag.waitForEvent('download'), pag.click(`[data-acao="${acao}"]`)]);
      return { nome: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) };
    };
    const csv = await baixar('csv');
    assert.strictEqual(csv.nome, 'posta-de-bacalhau-lote-2231-a-20261130.csv');
    assert.strictEqual(csv.bytes.toString('utf8'), N.csv(rel));
    const xlsx = await baixar('excel');
    assert.strictEqual(xlsx.nome, 'posta-de-bacalhau-lote-2231-a-20261130.xlsx');
    assert.ok(xlsx.bytes.subarray(0, 2).toString() === 'PK' && xlsx.bytes.includes('xl/worksheets/sheet4.xml') && xlsx.bytes.includes('Noruega Seafood'));
    await pag.evaluate(() => { window.print = () => { window.imprimiu = true; }; });
    await pag.click('[data-acao="imprimir"]');
    assert.strictEqual(await pag.evaluate(() => window.imprimiu), true);
    // No papel saem só o relatório e os gráficos: menus, botões e abas ficam de fora.
    await pag.emulateMedia({ media: 'print' });
    assert.ok(await pag.isHidden('.abas') && await pag.isHidden('.rel-botoes') && await pag.isHidden('.topo') && await pag.isVisible('#h-peso svg'));
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('relatório com poucas amostras: mostra o que dá e explica o que falta', async () => {
    const dados = exemplo(24);
    dados.amostras = dados.amostras.slice(0, 2).map((a) => Object.assign(a, { esp: null }));
    const { ctx, pag, erros } = await abrir({ dados });
    await aba(pag, 'relatorio');
    assert.strictEqual(await pag.locator('.kpi > div').count(), 5); // sem espessura
    assert.strictEqual(await pag.locator('.graficos').count(), 0);
    const texto = await pag.textContent('#app');
    assert.ok(texto.includes('Com 3 ou mais amostras aparecem os gráficos') && texto.includes('Com 4 ou mais amostras o relatório aponta'));
    assert.strictEqual(await pag.locator('.card:has(> h3:text-is("Amostras")) tbody tr').count(), 2);
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('amostragens: nova, trocar a que está em uso, editar e excluir com as amostras', async () => {
    const dados = exemplo(6);
    const outra = N.novaAmostragem({ produto: 'Lombo de bacalhau', lote: '9' }, '2026-11-29T10:00:00');
    const { ctx, pag, erros, perguntas } = await abrir({ dados: { g: [dados.g, outra], amostras: dados.amostras } });
    assert.strictEqual(await pag.textContent('#sub'), 'Posta de bacalhau · lote 2231-A · 6 amostras'); // abre na mais recente
    await aba(pag, 'amostragens');
    assert.deepStrictEqual(await pag.locator('.lista-g h3').allTextContents(), ['Posta de bacalhau · lote 2231-Aem uso', 'Lombo de bacalhau · lote 9']);
    assert.ok((await pag.textContent('.lista-g li >> nth=0')).includes('30/11/2026 · 6 amostras · peso médio'));
    await pag.click('.lista-g li >> nth=1 >> [data-acao="ativar"]');
    assert.strictEqual(await pag.textContent('#sub'), 'Lombo de bacalhau · lote 9 · 0 amostras');
    assert.strictEqual((await cfg(pag)).ativa, outra.id);
    await pag.click('[data-acao="editar-amostragem"]');
    await pag.fill('#frm [name=lote]', '9-B');
    await pag.fill('#frm [name=obs]', 'recebido congelado');
    await pag.click('#frm .botoes .b:not(.l)');
    assert.strictEqual(await pag.textContent('#sub'), 'Lombo de bacalhau · lote 9-B · 0 amostras');
    await aba(pag, 'amostragens');
    await pag.click('[data-acao="nova-amostragem"]');
    await pag.fill('#frm [name=lote]', '10');
    await pag.click('#frm .botoes .b:not(.l)');
    assert.strictEqual(await pag.textContent('#sub'), 'Posta de bacalhau · lote 10 · 0 amostras');
    await aba(pag, 'amostragens');
    assert.strictEqual(await pag.locator('.lista-g li').count(), 3);
    await pag.click('.lista-g li:has-text("lote 2231-A") [data-acao="ver-relatorio"]');
    assert.ok((await pag.textContent('.rel-topo')).includes('lote 2231-A'));
    await aba(pag, 'amostragens');
    await pag.click('.lista-g li:has-text("lote 2231-A") [data-acao="excluir-amostragem"]');
    assert.strictEqual(perguntas[0], 'Excluir "Posta de bacalhau · lote 2231-A" e 6 amostras dela?');
    assert.strictEqual(await pag.locator('.lista-g li').count(), 2);
    await pag.waitForFunction(() => window.Banco.carregar().then((d) => d.amostragens.length === 2 && d.amostras.length === 0));
    assert.deepStrictEqual((await banco(pag)).amostragens.map((g) => g.lote).sort(), ['10', '9-B']);
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('ajustes: tamanho do quadro, backup, apagar tudo e restaurar', async () => {
    const dados = exemplo(8, true);
    const { ctx, pag, erros } = await abrir({ dados });
    await aba(pag, 'ajustes');
    assert.strictEqual(await pag.inputValue('#quadro'), '10');
    await pag.fill('#quadro', 'grande');
    await pag.click('[data-acao="salvar-quadro"]');
    assert.ok((await pag.textContent('#aviso')).startsWith('Informe o tamanho do quadro'));
    await pag.fill('#quadro', '12,7');
    await pag.click('[data-acao="salvar-quadro"]');
    assert.strictEqual((await cfg(pag)).quadroMm, 12.7);
    const [baixado] = await Promise.all([pag.waitForEvent('download'), pag.click('[data-acao="backup-baixar"]')]);
    assert.strictEqual(baixado.suggestedFilename(), 'posta-bacalhau-backup-20261130.json');
    const texto = fs.readFileSync(await baixado.path(), 'utf8'), backup = JSON.parse(texto);
    assert.deepStrictEqual([backup.app, backup.amostragens.length, backup.amostras.length, backup.config.quadroMm], ['posta-bacalhau', 1, 8, 12.7]);
    await pag.click('[data-acao="apagar-tudo"]');
    assert.strictEqual(await pag.textContent('#aviso'), 'Tudo apagado.');
    await pag.waitForSelector('#primeira');
    await pag.waitForFunction(() => window.Banco.carregar().then((d) => d.amostragens.length === 0 && d.amostras.length === 0));
    await aba(pag, 'ajustes');
    await pag.fill('#quadro', '10');
    await pag.click('[data-acao="salvar-quadro"]');
    await pag.setInputFiles('#arq-backup', { name: 'outro.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"outro"}') });
    await pag.waitForFunction(() => document.getElementById('aviso').textContent === 'Este arquivo não é um backup do Posta de Bacalhau.');
    await pag.setInputFiles('#arq-backup', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(texto) });
    await pag.waitForFunction(() => document.getElementById('aviso').textContent === 'Backup restaurado: 1 amostragem, 8 amostras.');
    assert.strictEqual((await cfg(pag)).quadroMm, 12.7);
    await aba(pag, 'medir');
    assert.strictEqual(await pag.locator('.amostra').count(), 8);
    assert.strictEqual(await pag.locator('.amostra img').count(), 8); // as miniaturas voltam com o backup
    // A foto inteira não vem no backup: a amostra abre para correção à mão.
    await pag.click('.amostra >> nth=0');
    assert.ok((await pag.textContent('#frm .sub')).startsWith('A foto desta amostra não está neste aparelho'));
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('tela larga e tema escuro: foto ao lado dos campos, gráficos em duas colunas', async () => {
    const { ctx, pag, erros } = await abrir({ dados: exemplo(24), opcoes: { viewport: { width: 1200, height: 800 }, colorScheme: 'dark' } });
    await fotografar(pag, FOTO_A);
    const foto = await pag.locator('.medir-foto').boundingBox(), painel = await pag.locator('.medir-painel').boundingBox();
    assert.ok(foto.width > 780 && painel.x >= foto.x + foto.width - 1 && foto.height > 700);
    assert.ok(Math.abs(await mm(pag, '#v-comp') - 170) <= 3);
    await pag.keyboard.press('Escape');
    await aba(pag, 'relatorio');
    const a = await pag.locator('figure:has(#h-peso)').boundingBox(), b = await pag.locator('figure:has(#h-comp)').boundingBox();
    assert.ok(Math.abs(a.y - b.y) < 2 && b.x > a.x + a.width);
    assert.strictEqual(await pag.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(14, 19, 21)');
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  await teste('arquivos do app: a página, o cache e o workflow listam os mesmos; abre sem internet', async () => {
    const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
    const lista = sw.slice(sw.indexOf('APP_SHELL = ['), sw.indexOf('];')).match(/'\.\/[^']*'/g).map((s) => s.slice(3, -1));
    const daPagina = (html.match(/(?:src|href)="[^"#:]+"/g) || []).map((s) => s.split('"')[1]);
    for (const arq of daPagina) assert.ok(lista.includes(arq), arq + ' não está no cache do sw.js');
    for (const arq of lista.filter(Boolean)) assert.ok(fs.existsSync(path.join(__dirname, arq)), arq + ' não existe');
    assert.ok(sw.includes(`VERSION = '${fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8').match(/VERSAO = '([^']+)'/)[1]}'`), 'versão do sw.js diferente da do app.js');
    // E o workflow do Pages publica cada um deles (a cópia é arquivo por arquivo).
    const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'pages-classificador.yml'), 'utf8');
    const copia = workflow.split('\n').find((l) => /^\s*cp index\.html .*_site\/posta-bacalhau\/\s*$/.test(l));
    assert.ok(copia, 'linha de cópia do posta-bacalhau no workflow');
    for (const arq of lista.filter((a) => a && !a.startsWith('icones/'))) assert.ok(copia.split(/\s+/).includes(arq), arq + ' não é publicado pelo workflow');
    assert.ok(workflow.includes("- 'posta-bacalhau/**'") && /working-directory: posta-bacalhau\n\s+run: node teste-nucleo\.js/.test(workflow));

    const { ctx, pag, erros } = await abrir({ dados: exemplo(5) });
    await pag.evaluate(() => navigator.serviceWorker.ready);
    await pag.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await ctx.setOffline(true);
    await pag.reload();
    await pag.waitForSelector('.amostra');
    assert.strictEqual(await pag.locator('.amostra').count(), 5);
    await aba(pag, 'relatorio');
    assert.strictEqual(await pag.locator('#h-peso .g-coluna').count() > 0, true);
    assert.deepStrictEqual(erros, []);
    await ctx.close();
  });

  if (capturas) {
    const dados = exemplo(24, true);
    let { ctx, pag } = await abrir({ dados });
    await captura(pag, '1-medir.png');
    await aba(pag, 'relatorio');
    await captura(pag, '3-relatorio.png');
    await pag.locator('figure:has(#h-peso)').scrollIntoViewIfNeeded();
    await pag.evaluate(() => window.scrollBy(0, -70));
    await captura(pag, '4-distribuicao.png');
    await pag.locator('figure:has(#d-comp)').scrollIntoViewIfNeeded();
    await pag.evaluate(() => window.scrollBy(0, 330));
    await captura(pag, '5-peso-x-comprimento.png');
    await pag.locator('.card:has(> h3:text-is("Fora do padrão"))').scrollIntoViewIfNeeded();
    await pag.evaluate(() => window.scrollBy(0, 560));
    await captura(pag, '6-fora-do-padrao.png');
    await aba(pag, 'amostragens');
    await captura(pag, '7-amostragens.png');
    await aba(pag, 'ajustes');
    await captura(pag, '8-ajustes.png');
    await ctx.close();
    ({ ctx, pag } = await abrir({ dados, opcoes: { viewport: { width: 1100, height: 1500 }, colorScheme: 'dark' } }));
    await aba(pag, 'relatorio');
    await pag.screenshot({ path: path.join(__dirname, 'capturas', '9-relatorio-escuro.png'), fullPage: true });
    await ctx.close();
    console.log('capturas regravadas em capturas/');
  }

  await nav.close();
  servidor.close();
  console.log(`\n${n} testes passaram.`);
})().catch((e) => { console.error(e); process.exit(1); });
