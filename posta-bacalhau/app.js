/*
 * app.js — Interface do Posta de Bacalhau: amostragens, foto e medição de cada
 * posta, relatório estatístico com exportação, ajustes e instalação como app.
 * Os cálculos ficam em core.js, a leitura da foto em visao.js, o desenho sobre
 * a foto em medidor.js, os gráficos em graficos.js e os dados em banco.js.
 */
(function () {
  'use strict';
  const N = window.Nucleo, V = window.Visao, G = window.Graficos, B = window.Banco, P = window.Planilha, M = window.Medidor;
  const VERSAO = '1.0.0';
  const CHAVE_CFG = 'posta_cfg'; // preferências (ficam no localStorage; as amostras ficam no IndexedDB)
  const LADO_FOTO = 1600; // lado maior da foto guardada, em pixels
  const LADO_VISAO = 1024; // lado maior da cópia usada para ler a foto
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = N.fmt;
  // Número para pôr num campo de digitação: vírgula decimal, sem zeros sobrando.
  const campo = (x) => (x == null ? '' : String(+(+x).toFixed(2)).replace('.', ','));
  const borda = (x) => x.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);

  function lerCfg() { try { return JSON.parse(localStorage.getItem(CHAVE_CFG)) || {}; } catch (e) { return {}; } }
  const CFG = Object.assign({ quadroMm: N.QUADRO_PADRAO, ativa: '' }, lerCfg());
  if (!(CFG.quadroMm > 0)) CFG.quadroMm = N.QUADRO_PADRAO;
  function salvarCfg() { try { localStorage.setItem(CHAVE_CFG, JSON.stringify(CFG)); } catch (e) { /* segue sem guardar a preferência */ } }

  let D = { amostragens: [], amostras: [] };
  let aba = 'medir';
  let pronto = false; // o banco já respondeu
  let erroBanco = '';
  let pedidoInstalar = null; // evento do navegador que permite mostrar o botão "Instalar"
  let pediuPersistencia = false;
  let redesenhar = null; // redesenha os gráficos quando a largura muda
  let pendente = Promise.resolve(); // gravação em andamento (a próxima foto espera por ela)
  let medidor = null;
  let MED = null; // a medição aberta

  // ---------- dados ----------

  const recentes = () => D.amostragens.slice().sort((a, b) => (a.criada < b.criada ? 1 : -1));
  function ativa() { return D.amostragens.find((g) => g.id === CFG.ativa) || recentes()[0] || null; }
  const amostrasDe = (id) => N.porOrdem(D.amostras.filter((a) => a.amostragem === id));
  const numeroDe = (a) => amostrasDe(a.amostragem).findIndex((x) => x.id === a.id) + 1;

  function falhaAoGuardar(e) {
    console.error(e);
    alert('Não consegui guardar neste aparelho. Veja se há espaço livre e tente de novo.');
  }

  // Pede ao navegador para não apagar os dados quando faltar espaço no aparelho.
  function pedirPersistencia() {
    if (pediuPersistencia || !navigator.storage || !navigator.storage.persist) return;
    pediuPersistencia = true;
    navigator.storage.persist().catch(() => {});
  }

  let relogioAviso = 0;
  function aviso(msg) {
    const el = $('#aviso');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(relogioAviso);
    relogioAviso = setTimeout(() => { el.hidden = true; }, 3200);
  }

  const instalado = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ehIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const deToque = () => window.matchMedia('(pointer: coarse)').matches;

  // ---------- moldura ----------

  function cabecalho() {
    const g = ativa();
    $('#sub').textContent = g ? N.tituloAmostragem(g) + ' · ' + plural(amostrasDe(g.id).length, 'amostra', 'amostras') : 'Dimensões e peso pela foto no tapete milimetrado';
  }

  const TELAS = { medir: telaMedir, relatorio: telaRelatorio, amostragens: telaAmostragens, ajustes: telaAjustes };

  function render() {
    redesenhar = null;
    cabecalho();
    if (!pronto) { $('#app').innerHTML = '<p class="vazio">Abrindo…</p>'; return; }
    if (erroBanco) { $('#app').innerHTML = `<div class="card"><h2>Não consegui abrir os dados</h2><p class="nota">${esc(erroBanco)}</p></div>`; return; }
    TELAS[aba]();
  }

  function irPara(nova) {
    aba = nova;
    document.querySelectorAll('.abas button').forEach((b) => {
      const on = b.dataset.aba === aba;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    render();
    window.scrollTo(0, 0);
  }

  // Janela pequena com um formulário. `aoEnviar(dados)` devolve false para manter a janela aberta.
  function janela(html, aoEnviar) {
    const f = $('#frm'), dlg = $('#dlg');
    f.innerHTML = html;
    f.onsubmit = (ev) => { ev.preventDefault(); if (aoEnviar(new FormData(f)) !== false) dlg.close(); };
    f.querySelectorAll('[data-fechar]').forEach((b) => { b.onclick = () => dlg.close(); });
    dlg.showModal();
  }

  const ICONE = {
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.2-2h6.6l1.2 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.4"/></svg>',
    regua: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8" width="18" height="8" rx="1.5"/><path d="M7 8v3M11 8v4M15 8v3M19 8v4"/></svg>',
  };

  // ---------- amostragem (ficha) ----------

  function camposAmostragem(g) {
    const c = g || { produto: N.PRODUTO_PADRAO, lote: '', fornecedor: '', obs: '' };
    return `<label>Produto<input name="produto" value="${esc(c.produto)}" maxlength="60" required></label>
<label>Lote ou identificação<input name="lote" value="${esc(c.lote)}" maxlength="40" placeholder="Ex.: 2231-A" autocomplete="off"></label>
<label>Fornecedor<input name="fornecedor" value="${esc(c.fornecedor)}" maxlength="60" placeholder="opcional"></label>
<label>Observação<input name="obs" value="${esc(c.obs)}" maxlength="120" placeholder="opcional"></label>`;
  }

  function criarAmostragem(dados) {
    const g = N.novaAmostragem({ produto: dados.get('produto'), lote: dados.get('lote'), fornecedor: dados.get('fornecedor'), obs: dados.get('obs') });
    D.amostragens.push(g);
    CFG.ativa = g.id; salvarCfg();
    B.salvarAmostragem(g).catch(falhaAoGuardar);
    pedirPersistencia();
    irPara('medir');
  }

  function janelaAmostragem(g) {
    janela(`<h3>${g ? 'Dados da amostragem' : 'Nova amostragem'}</h3>
<p class="sub">Uma amostragem junta as postas de um mesmo lote e vira um relatório.</p>
${camposAmostragem(g)}
<div class="botoes"><button type="button" class="b l" data-fechar>Cancelar</button><button class="b">${g ? 'Salvar' : 'Começar'}</button></div>`, (dados) => {
      if (!g) { criarAmostragem(dados); return; }
      g.produto = String(dados.get('produto')).trim() || N.PRODUTO_PADRAO;
      g.lote = String(dados.get('lote')).trim();
      g.fornecedor = String(dados.get('fornecedor')).trim();
      g.obs = String(dados.get('obs')).trim();
      B.salvarAmostragem(g).catch(falhaAoGuardar);
      render();
    });
  }

  const comoFotografar = () => `<div class="card"><h3>Como fotografar</h3>
<ol class="passos">
<li>Ponha a posta no meio do tapete, com a grade aparecendo em volta dela.</li>
<li>Fotografe de cima, com o celular paralelo ao tapete, a uns 50 cm de altura.</li>
<li>Uma posta por foto, com boa luz e sem sombra forte.</li>
<li>Confira as linhas que o app desenha, digite o peso da balança e salve.</li>
</ol></div>`;

  // ---------- aba Medir ----------

  function linhaAmostra(a, numero) {
    const foto = a.mini ? `<img src="${esc(a.mini)}" alt="">` : `<span class="sem-foto">${ICONE.regua}</span>`;
    const esp = a.esp != null ? ` · esp. ${fmt(a.esp, 0)} mm` : '';
    return `<li><button type="button" class="amostra" data-acao="abrir-amostra" data-id="${esc(a.id)}">${foto}
<span class="tx"><b>${fmt(a.comp, 0)} × ${fmt(a.larg, 0)} mm</b><small>Nº ${numero} · ${N.hora(a.criada)}${esp}${a.obs ? ' · ' + esc(a.obs) : ''}</small></span>
<span class="peso">${fmt(a.peso, 0)} g</span></button></li>`;
  }

  function telaMedir() {
    const g = ativa();
    if (!g) {
      $('#app').innerHTML = `<form class="card" id="primeira"><h2>Nova amostragem</h2>
<p class="nota">Uma amostragem junta as postas de um mesmo lote. Cada posta é fotografada no tapete e pesada; no fim sai o relatório estatístico.</p>
${camposAmostragem(null)}
<div class="acoes"><button class="b">Começar</button></div></form>${comoFotografar()}`;
      $('#primeira').onsubmit = (ev) => { ev.preventDefault(); criarAmostragem(new FormData(ev.target)); };
      return;
    }
    const lista = amostrasDe(g.id);
    const detalhe = [g.lote && 'Lote ' + esc(g.lote), g.fornecedor && esc(g.fornecedor), N.dataCurta(g.criada)].filter(Boolean).join(' · ');
    const itens = lista.map((a, i) => linhaAmostra(a, i + 1)).reverse().join('');
    $('#app').innerHTML = `<div class="card ficha"><div><h2>${esc(g.produto)}</h2><p>${detalhe}</p></div>
<button type="button" class="b l" data-acao="editar-amostragem" data-id="${esc(g.id)}">Editar</button></div>
<div class="fotografar">
<button type="button" class="b grande" data-acao="fotografar">${ICONE.camera}Fotografar posta</button>
<div class="row"><button type="button" class="b l" data-acao="galeria">Escolher fotos</button><button type="button" class="b l" data-acao="sem-foto">Lançar sem foto</button></div>
</div>
${lista.length ? `<h3 class="titulo-lista">Amostras <span>${lista.length} · toque para conferir ou corrigir</span></h3><ul class="amostras">${itens}</ul>` : comoFotografar()}`;
  }

  // ---------- foto ----------

  // Abre o arquivo (ou a foto guardada) num canvas com o lado maior limitado, já na orientação certa.
  async function carregarImagem(arquivo) {
    let fonte = null;
    if (window.createImageBitmap) { try { fonte = await createImageBitmap(arquivo, { imageOrientation: 'from-image' }); } catch (e) { fonte = null; } }
    if (!fonte) {
      fonte = await new Promise((ok, falha) => {
        const im = new Image(), url = URL.createObjectURL(arquivo);
        im.onload = () => { URL.revokeObjectURL(url); ok(im); };
        im.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Não consegui abrir esta foto.')); };
        im.src = url;
      });
    }
    const w0 = fonte.naturalWidth || fonte.width, h0 = fonte.naturalHeight || fonte.height;
    if (!w0 || !h0) throw new Error('Não consegui abrir esta foto.');
    const k = Math.min(1, LADO_FOTO / Math.max(w0, h0));
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.round(w0 * k)); tela.height = Math.max(1, Math.round(h0 * k));
    const x = tela.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(fonte, 0, 0, tela.width, tela.height);
    if (fonte.close) fonte.close();
    return tela;
  }

  // Passa a foto pela leitura automática e devolve os pontos já em pixels da foto guardada.
  function lerFoto(imagem, periodoEsperado) {
    const k = Math.min(1, LADO_VISAO / Math.max(imagem.width, imagem.height));
    const w = Math.max(1, Math.round(imagem.width * k)), h = Math.max(1, Math.round(imagem.height * k));
    const tela = document.createElement('canvas');
    tela.width = w; tela.height = h;
    const x = tela.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(imagem, 0, 0, w, h);
    const r = V.analisar({ w, h, dados: x.getImageData(0, 0, w, h).data }, { periodoEsperado: periodoEsperado ? periodoEsperado * k : null });
    const pt = (p) => ({ x: p.x / k, y: p.y / k }), ln = (l) => ({ a: pt(l.a), b: pt(l.b) });
    return {
      regua: r.regua ? { a: pt(r.regua.a), b: pt(r.regua.b), celulas: r.regua.celulas } : null,
      produto: r.produto ? { comp: ln(r.produto.comp), larg: ln(r.produto.larg), caixa: r.produto.caixa.map(pt), cortada: r.produto.naBorda } : null,
      inclinada: !!(r.grade && r.grade.inclinada),
    };
  }

  // Miniatura quadrada para as listas: o recorte da foto em volta da posta.
  function miniatura(imagem, medida) {
    const pts = [medida.comp.a, medida.comp.b, medida.larg.a, medida.larg.b];
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    const lado = Math.min(imagem.width, imagem.height, Math.max(x1 - x0, y1 - y0, 40) * 1.25);
    const sx = Math.max(0, Math.min(imagem.width - lado, (x0 + x1) / 2 - lado / 2)), sy = Math.max(0, Math.min(imagem.height - lado, (y0 + y1) / 2 - lado / 2));
    const tela = document.createElement('canvas');
    tela.width = tela.height = 168;
    const x = tela.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(imagem, sx, sy, lado, lado, 0, 0, 168, 168);
    return tela.toDataURL('image/jpeg', 0.74);
  }

  const paraBlob = (tela) => new Promise((ok, falha) => tela.toBlob((b) => (b ? ok(b) : falha(new Error('Não consegui preparar a foto.'))), 'image/jpeg', 0.86));
  const proximoQuadro = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0)));

  // ---------- tela de medição ----------

  // Quantos risquinhos a régua leva: um por quadro do tapete, quando a conta fecha.
  function celulasPara(mm) {
    const q = mm / CFG.quadroMm, n = Math.round(q);
    return n >= 1 && n <= 50 && Math.abs(q - n) < 0.01 ? n : 0;
  }

  // A última foto medida nesta amostragem com o mesmo tamanho: serve de referência para a escala da próxima.
  function medidaAnterior(amostragem, w, h, menosId) {
    const lista = amostrasDe(amostragem).filter((a) => a.id !== menosId && a.medida && a.medida.w === w && a.medida.h === h);
    return lista.length ? lista[lista.length - 1].medida : null;
  }

  function mostrarMedidor(titulo) {
    $('#medir-titulo').textContent = titulo;
    $('#medir').hidden = false;
    $('#lendo').hidden = false;
    $('#medir-dica').textContent = '';
    $('#medir-dica').className = 'medir-dica';
    for (const el of [$('main'), $('.abas'), $('.topo')]) el.inert = true;
    document.body.style.overflow = 'hidden';
    if (!medidor) {
      medidor = M.criar($('#tela'), { aoMudar: aoMoverLinha });
      $('#tela').medidor = medidor; // os testes leem daqui a posição das pontas
    }
    medidor.limpar();
  }

  function fecharMedidor() {
    $('#medir').hidden = true;
    for (const el of [$('main'), $('.abas'), $('.topo')]) el.inert = false;
    document.body.style.overflow = '';
    MED = null;
    render();
  }

  function prepararCampos(a) {
    $('#c-peso').value = a ? campo(a.peso) : '';
    $('#c-esp').value = a ? campo(a.esp) : '';
    $('#c-obs').value = a ? a.obs || '' : '';
    const restam = MED.fila ? MED.fila.length - MED.indice - 1 : 0;
    $('#b-salvar').hidden = MED.modo === 'nova' && restam > 0;
    $('#b-proxima').hidden = MED.modo === 'editar' || (MED.origemFoto === 'galeria' && restam === 0);
    $('#b-proxima').textContent = restam > 0 ? 'Salvar e abrir a próxima foto' : 'Salvar e fotografar outra';
    $('[data-acao="excluir-amostra"]').hidden = MED.modo !== 'editar';
  }

  // Abre as fotos escolhidas, uma de cada vez. origemFoto: 'camera' ou 'galeria'.
  async function abrirFotos(arquivos, origemFoto) {
    const g = ativa();
    const fila = Array.from(arquivos || []).filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name));
    if (!g || !fila.length) { if (g) aviso('Escolha uma foto.'); return; }
    await pendente;
    abrirDaFila({ fila, indice: 0, amostragem: g.id, origemFoto });
  }

  async function abrirDaFila(c) {
    const numero = amostrasDe(c.amostragem).length + 1;
    mostrarMedidor('Amostra nº ' + numero + (c.fila.length > 1 ? ` · foto ${c.indice + 1} de ${c.fila.length}` : ''));
    let imagem;
    try { imagem = await carregarImagem(c.fila[c.indice]); } catch (e) {
      aviso('Não consegui abrir esta foto.');
      if (c.indice + 1 < c.fila.length) abrirDaFila(Object.assign({}, c, { indice: c.indice + 1 })); else fecharMedidor();
      return;
    }
    MED = { modo: 'nova', amostragem: c.amostragem, fila: c.fila, indice: c.indice, origemFoto: c.origemFoto, imagem, w: imagem.width, h: imagem.height, origem: {}, mm: 100, celulasAuto: 0, inclinada: false };
    prepararCampos(null);
    await proximoQuadro(); // deixa o "Lendo a foto…" aparecer antes do trabalho pesado
    if (MED && MED.imagem === imagem) lerFotoAtual();
  }

  // Leitura automática da foto aberta: propõe a régua e as linhas da posta.
  function lerFotoAtual() {
    const { imagem, w, h } = MED;
    const anterior = medidaAnterior(MED.amostragem, w, h, MED.amostra && MED.amostra.id);
    let r = { regua: null, produto: null, inclinada: false };
    try { r = lerFoto(imagem, anterior ? N.pxPorMm(anterior.escala) * CFG.quadroMm : null); } catch (e) { console.error(e); }
    const linhas = {};
    MED.origem = {}; MED.celulasAuto = 0; MED.inclinada = r.inclinada;
    if (r.regua) {
      linhas.escala = { a: r.regua.a, b: r.regua.b };
      MED.mm = r.regua.celulas * CFG.quadroMm; MED.celulasAuto = r.regua.celulas; MED.origem.escala = 'auto';
    } else if (anterior) {
      linhas.escala = { a: anterior.escala.a, b: anterior.escala.b };
      MED.mm = anterior.escala.mm; MED.origem.escala = 'anterior';
    } else {
      linhas.escala = { a: { x: w * 0.25, y: h * 0.9 }, b: { x: w * 0.75, y: h * 0.9 } };
      MED.mm = 100; MED.origem.escala = 'pendente';
    }
    if (r.produto) {
      // Posta encostada na borda da foto: pode estar cortada, então a proposta fica esperando a pessoa conferir.
      linhas.comp = r.produto.comp; linhas.larg = r.produto.larg; MED.origem.produto = r.produto.cortada ? 'cortada' : 'auto';
    } else {
      linhas.comp = { a: { x: w * 0.3, y: h * 0.5 }, b: { x: w * 0.7, y: h * 0.5 } };
      linhas.larg = { a: { x: w * 0.5, y: h * 0.35 }, b: { x: w * 0.5, y: h * 0.65 } };
      MED.origem.produto = 'pendente';
    }
    medidor.definir({ imagem, w, h, linhas, mm: MED.mm, celulas: MED.celulasAuto || celulasPara(MED.mm), caixa: r.produto ? r.produto.caixa : null });
    $('#c-mm').value = campo(MED.mm);
    $('#lendo').hidden = true;
    atualizarLeituras();
  }

  // Abre uma amostra já guardada para conferir ou corrigir.
  async function abrirAmostra(id) {
    const a = D.amostras.find((x) => x.id === id);
    if (!a) return;
    await pendente;
    let foto = null;
    if (a.foto && a.medida) { try { foto = await B.lerFoto(a.id); } catch (e) { foto = null; } }
    if (!foto) { janelaAmostra(a); return; }
    mostrarMedidor('Amostra nº ' + numeroDe(a));
    let imagem;
    try { imagem = await carregarImagem(foto); } catch (e) { $('#medir').hidden = true; fecharMedidor(); janelaAmostra(a); return; }
    const m = a.medida;
    MED = { modo: 'editar', amostra: a, amostragem: a.amostragem, imagem, w: imagem.width, h: imagem.height, origem: { escala: 'manual', produto: 'manual' }, mm: m.escala.mm, celulasAuto: 0, inclinada: false };
    prepararCampos(a);
    medidor.definir({ imagem, w: MED.w, h: MED.h, linhas: { escala: m.escala, comp: m.comp, larg: m.larg }, mm: MED.mm, celulas: celulasPara(MED.mm) });
    $('#c-mm').value = campo(MED.mm);
    $('#lendo').hidden = true;
    atualizarLeituras();
  }

  function medidaAtual() {
    const l = medidor && medidor.ler();
    if (!l || !MED) return null;
    return { w: MED.w, h: MED.h, escala: { a: l.escala.a, b: l.escala.b, mm: MED.mm }, comp: l.comp, larg: l.larg };
  }

  function atualizarLeituras() {
    const m = N.medidas(medidaAtual());
    $('#v-comp').textContent = m ? fmt(m.comp, 0) + ' mm' : '—';
    $('#v-larg').textContent = m ? fmt(m.larg, 0) + ' mm' : '—';
    const mm = campo(MED.mm) || '?', o = MED.origem, el = $('#medir-dica');
    let texto, alerta = true;
    if (o.escala === 'pendente') texto = `Não achei a grade do tapete. Arraste as pontas da régua amarela para ela cobrir ${mm} mm do tapete.`;
    else if (o.produto === 'pendente') texto = 'Não achei a posta. Arraste as pontas das linhas C (comprimento) e L (largura) até as bordas dela.';
    else if (o.produto === 'cortada') texto = 'A posta parece cortada pela borda da foto. Refaça a foto com ela inteira ou ajuste as linhas C e L.';
    else if (o.escala === 'anterior') texto = `Não achei a grade nesta foto e repeti a régua da foto anterior. Confira se ela cobre ${mm} mm do tapete.`;
    else if (o.escala === 'auto' && MED.inclinada) texto = 'A foto parece inclinada, e isso distorce as medidas. Se puder, refaça de cima, com o celular paralelo ao tapete.';
    else {
      alerta = false;
      texto = o.escala === 'auto'
        ? `Confira: a régua amarela cobre ${MED.celulasAuto} quadros do tapete (${mm} mm) e as linhas C e L vão de borda a borda da posta. Se não, arraste as pontas.`
        : `Arraste as pontas para ajustar. A régua amarela precisa cobrir exatamente ${mm} mm do tapete.`;
    }
    el.textContent = texto;
    el.className = 'medir-dica' + (alerta ? ' alerta' : '');
  }

  function aoMoverLinha(linha) {
    if (!MED) return;
    if (linha === 'escala') {
      if (MED.origem.escala !== 'manual') { MED.origem.escala = 'manual'; MED.celulasAuto = 0; medidor.regua(MED.mm, celulasPara(MED.mm)); }
    } else MED.origem.produto = 'manual';
    atualizarLeituras();
  }

  function aoDigitarRegua() {
    if (!MED) return;
    const mm = N.numero($('#c-mm').value);
    MED.mm = mm > 0 ? mm : null;
    medidor.regua(MED.mm, MED.celulasAuto || (MED.mm ? celulasPara(MED.mm) : 0));
    atualizarLeituras();
  }

  function recusar(msg, seletor) {
    aviso(msg);
    if (seletor) $(seletor).focus();
    return false;
  }

  function salvarMedicao(continuar) {
    if (!MED || !$('#lendo').hidden) return false;
    if (MED.origem.escala === 'pendente') return recusar('Antes de salvar, ajuste a régua amarela sobre o tapete.');
    if (MED.origem.produto === 'pendente' || MED.origem.produto === 'cortada') return recusar('Antes de salvar, ajuste as linhas C e L sobre a posta.');
    const medida = medidaAtual(), m = N.medidas(medida);
    if (!m) return recusar('Informe quantos milímetros a régua amarela cobre.', '#c-mm');
    const peso = N.numero($('#c-peso').value), espTexto = $('#c-esp').value.trim(), esp = espTexto ? N.numero(espTexto) : null;
    if (!(peso > 0)) return recusar('Informe o peso em gramas.', '#c-peso');
    if (espTexto && !(esp > 0)) return recusar('Confira a espessura (ou deixe em branco).', '#c-esp');
    // A régua foi achada sozinha e a pessoa corrigiu só o valor: o quadro do tapete dela tem outro tamanho.
    // O app aprende, mas pergunta antes (um número digitado no campo errado estragaria as próximas fotos).
    if (MED.origem.escala === 'auto' && MED.celulasAuto) {
      const quadro = +(MED.mm / MED.celulasAuto).toFixed(3);
      if (Math.abs(quadro - CFG.quadroMm) > 1e-6) {
        if (!confirm(`A régua amarela cobre ${MED.celulasAuto} quadros do tapete, e você informou ${campo(MED.mm)} mm. Então cada quadro do seu tapete mede ${campo(quadro)} mm?\n\nOK: o app passa a usar esse tamanho nas próximas fotos.\nCancelar: volta para corrigir o campo Régua (mm).`)) { $('#c-mm').focus(); return false; }
        CFG.quadroMm = quadro; salvarCfg();
      }
    }
    medida.origem = { escala: MED.origem.escala, produto: MED.origem.produto };

    const base = MED.modo === 'editar' ? MED.amostra : null, imagem = MED.imagem;
    const a = N.novaAmostra(MED.amostragem, { id: base && base.id, criada: base && base.criada, comp: m.comp, larg: m.larg, esp, peso,
      obs: $('#c-obs').value, medida, mini: miniatura(imagem, medida), foto: true });

    const anteriores = D.amostras;
    D.amostras = D.amostras.filter((x) => x.id !== a.id).concat(a);
    pendente = pendente.then(() => (base ? null : paraBlob(imagem))).then((foto) => B.salvarAmostra(a, foto)).catch((e) => {
      D.amostras = anteriores; // não ficou guardada: some da lista
      falhaAoGuardar(e);
      if (!MED) render();
    });
    pedirPersistencia();

    const c = MED;
    if (c.modo === 'nova' && c.fila && c.indice + 1 < c.fila.length) {
      pendente.then(() => abrirDaFila({ fila: c.fila, indice: c.indice + 1, amostragem: c.amostragem, origemFoto: c.origemFoto }));
      return true;
    }
    fecharMedidor();
    aviso(base ? 'Amostra atualizada.' : `Amostra nº ${numeroDe(a)} guardada: ${fmt(a.comp, 0)} × ${fmt(a.larg, 0)} mm, ${fmt(a.peso, 0)} g.`);
    if (continuar) $('#camera').click(); // ainda dentro do toque no botão, para o celular deixar abrir a câmera
    return true;
  }

  function pedirFechar() {
    if (!MED) { fecharMedidor(); return; }
    const restam = MED.fila ? MED.fila.length - MED.indice - 1 : 0;
    const mexeu = $('#c-peso').value.trim() || MED.origem.produto === 'manual' || MED.origem.escala === 'manual';
    if (MED.modo === 'nova' && (restam > 0 || mexeu)) {
      if (!confirm(restam > 0 ? `Descartar esta foto e as ${restam} que faltam?` : 'Descartar esta foto sem salvar?')) return;
    }
    fecharMedidor();
  }

  function excluirAmostra(a) {
    if (!confirm(`Excluir a amostra nº ${numeroDe(a)}?`)) return false;
    D.amostras = D.amostras.filter((x) => x.id !== a.id);
    pendente = pendente.then(() => B.excluirAmostra(a.id)).catch(falhaAoGuardar);
    return true;
  }

  // Amostra sem foto: as medidas são digitadas (régua ou paquímetro).
  function janelaAmostra(a) {
    const g = ativa();
    if (!g && !a) return;
    const numero = a ? numeroDe(a) : amostrasDe(g.id).length + 1;
    janela(`<h3>Amostra nº ${numero}${a ? '' : ' sem foto'}</h3>
<p class="sub">${a && a.medida ? 'A foto desta amostra não está neste aparelho; as medidas podem ser corrigidas à mão.' : 'Para quando a foto não der: digite as medidas tiradas com régua ou paquímetro.'}</p>
<div class="row"><label>Comprimento (mm)<input name="comp" inputmode="decimal" autocomplete="off" value="${a ? campo(a.comp) : ''}"></label>
<label>Largura (mm)<input name="larg" inputmode="decimal" autocomplete="off" value="${a ? campo(a.larg) : ''}"></label></div>
<div class="row"><label>Espessura (mm)<input name="esp" inputmode="decimal" autocomplete="off" placeholder="opcional" value="${a ? campo(a.esp) : ''}"></label>
<label>Peso (g)<input name="peso" inputmode="decimal" autocomplete="off" value="${a ? campo(a.peso) : ''}"></label></div>
<label>Observação<input name="obs" maxlength="120" placeholder="opcional" value="${a ? esc(a.obs || '') : ''}"></label>
<div class="botoes">${a ? '<button type="button" class="b perigo" data-excluir>Excluir</button>' : ''}<button type="button" class="b l" data-fechar>Cancelar</button><button class="b">Salvar</button></div>`, (dados) => {
      const comp = N.numero(dados.get('comp')), larg = N.numero(dados.get('larg'));
      const nova = N.novaAmostra(a ? a.amostragem : g.id, { id: a && a.id, criada: a && a.criada, comp: comp != null && larg != null ? Math.max(comp, larg) : comp,
        larg: comp != null && larg != null ? Math.min(comp, larg) : larg, esp: String(dados.get('esp')).trim() ? N.numero(dados.get('esp')) || 0 : null,
        peso: dados.get('peso'), obs: dados.get('obs') });
      // Medidas mexidas à mão deixam de corresponder às linhas da foto: a amostra passa a valer como digitada.
      if (a && a.medida && Math.abs(nova.comp - a.comp) < 0.5 && Math.abs(nova.larg - a.larg) < 0.5) { nova.medida = a.medida; if (a.foto) nova.foto = true; }
      if (a && a.mini) nova.mini = a.mini;
      const falta = N.pendencias(nova);
      if (falta.length) { aviso(falta[0]); return false; }
      D.amostras = D.amostras.filter((x) => x.id !== nova.id).concat(nova);
      pendente = pendente.then(() => B.salvarAmostra(nova, null)).catch(falhaAoGuardar);
      pedirPersistencia();
      render();
      aviso(a ? 'Amostra atualizada.' : `Amostra nº ${numeroDe(nova)} guardada.`);
    });
    const bx = $('#frm [data-excluir]');
    if (bx) bx.onclick = () => { if (excluirAmostra(a)) { $('#dlg').close(); render(); } };
  }

  // ---------- aba Relatório ----------

  const DO = { peso: 'do peso', comp: 'do comprimento', larg: 'da largura', esp: 'da espessura' };

  function telaRelatorio() {
    const g = ativa();
    if (!g) { $('#app').innerHTML = '<p class="vazio"><b>Nenhuma amostragem ainda</b>Comece uma na aba Medir.</p>'; return; }
    const rel = N.relatorio(g, amostrasDe(g.id));
    const detalhe = [esc(g.produto), g.lote && 'lote ' + esc(g.lote), g.fornecedor && esc(g.fornecedor), N.dataCurta(g.criada)].filter(Boolean).join(' · ');
    const topo = `<div class="rel-topo"><div><h2>Relatório estatístico</h2><p>${detalhe}</p>${g.obs ? `<p>${esc(g.obs)}</p>` : ''}</div>
${rel.n ? '<div class="rel-botoes nao-imprimir"><button type="button" class="b" data-acao="imprimir">PDF / Imprimir</button><button type="button" class="b l" data-acao="excel">Excel</button><button type="button" class="b l" data-acao="csv">CSV</button></div>' : ''}</div>`;
    if (!rel.n) { $('#app').innerHTML = topo + '<p class="vazio"><b>Ainda não há amostras</b>Fotografe as postas na aba Medir e o relatório aparece aqui.</p>'; return; }

    const var_ = (chave) => rel.variaveis.find((v) => v.chave === chave);
    const tile = (rotulo, valor, unidade, nota) => `<div><span>${rotulo}</span><b>${valor}${unidade ? ` <small>${unidade}</small>` : ''}</b>${nota ? `<em>${nota}</em>` : ''}</div>`;
    const faixa = (v) => (v.resumo.n > 1 ? `de ${fmt(v.resumo.min, v.casas)} a ${fmt(v.resumo.max, v.casas)} ${v.unidade}` : '');
    const peso = var_('peso'), esp = var_('esp');
    const kpis = `<div class="kpi">${tile('Amostras', rel.n, '', rel.fora.length ? plural(rel.fora.length, 'fora do padrão', 'fora do padrão') : '')}
${tile('Peso médio', fmt(peso.resumo.media, 0), 'g', faixa(peso))}
${tile('Comprimento médio', fmt(var_('comp').resumo.media, 0), 'mm', faixa(var_('comp')))}
${tile('Largura média', fmt(var_('larg').resumo.media, 0), 'mm', faixa(var_('larg')))}
${esp ? tile('Espessura média', fmt(esp.resumo.media, 0), 'mm', esp.resumo.n < rel.n ? `${esp.resumo.n} de ${rel.n} amostras` : faixa(esp)) : ''}
${tile('Peso total', rel.pesoTotal >= 1000 ? fmt(rel.pesoTotal / 1000, 2) : fmt(rel.pesoTotal, 0), rel.pesoTotal >= 1000 ? 'kg' : 'g', '')}</div>`;

    const resumo = `<div class="card"><h3>Resumo estatístico</h3><div class="rolagem"><table>
<thead><tr><th></th>${rel.variaveis.map((v) => `<th><abbr title="${v.nome}">${v.curto}</abbr><small>${v.unidade}</small></th>`).join('')}</tr></thead>
<tbody>${N.ESTATISTICAS.map((e) => `<tr><th>${e.nome}</th>${rel.variaveis.map((v) => `<td>${fmt(v.resumo[e.chave], e.casas(v.casas))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
<p class="nota">Desvio padrão e coeficiente de variação dizem o quanto as postas diferem entre si: quanto menores, mais uniforme o lote. IC 95%: a média do lote inteiro deve estar entre a média das amostras menos e mais esse valor.</p></div>`;

    const comHistograma = rel.n >= 3 ? rel.variaveis.filter((v) => v.histograma && v.resumo.n >= 3) : [];
    const ordem = ['peso', 'comp', 'larg', 'esp'];
    comHistograma.sort((a, b) => ordem.indexOf(a.chave) - ordem.indexOf(b.chave));
    const histogramas = comHistograma.map((v) => `<figure class="card"><h3>Distribuição ${DO[v.chave]}</h3>
<p class="sub">Quantas amostras em cada faixa · mediana ${fmt(v.resumo.mediana, v.casas + 1)} ${v.unidade}</p>
<div class="g-caixa" id="h-${v.chave}"></div>
<details class="numeros"><summary>Ver números</summary><table><thead><tr><th>Faixa (${v.unidade})</th><th>Amostras</th><th>%</th></tr></thead>
<tbody>${v.histograma.classes.map((c) => `<tr><td>${borda(c.de)} a ${borda(c.ate)}</td><td>${c.n}</td><td>${fmt(c.pct, 0)}</td></tr>`).join('')}</tbody></table></details></figure>`).join('');

    const comReta = rel.relacoes.filter((r) => r.reg);
    const temFora = rel.fora.length > 0;
    const relacoes = comReta.map((r) => {
      const sinal = r.reg.b >= 0 ? '+' : '−';
      return `<figure class="card"><h3>Peso × ${r.x.nome.toLowerCase()}</h3>
<p class="sub">Correlação ${N.forcaCorrelacao(r.reg.r)} (r = ${fmt(r.reg.r, 2)}) · cada mm a mais ≈ ${sinal}${fmt(Math.abs(r.reg.b), 1)} g</p>
<div class="g-caixa" id="d-${r.x.chave}"></div>
<p class="legenda"><span><i></i>amostra</span>${temFora ? '<span><i class="fora"></i>fora do padrão</span>' : ''}<span><i class="reta"></i>tendência</span></p></figure>`;
    }).join('');

    const idsFora = new Set(rel.fora.map((f) => f.amostra.id));
    let fora;
    if (rel.n < 4) fora = '<p class="nota">Com 4 ou mais amostras o relatório aponta as postas que fogem do padrão do lote.</p>';
    else if (!rel.fora.length) fora = '<p class="nota">Nenhuma amostra foge do padrão do lote.</p>';
    else {
      fora = `<ul class="fora-lista">${rel.fora.map((f) => `<li>${f.amostra.mini ? `<img src="${esc(f.amostra.mini)}" alt="">` : ''}<span><b>Nº ${f.numero}</b> · ${f.motivos.map((m) => `${m.nome.toLowerCase()} ${fmt(m.valor, 0)} ${m.unidade} (${m.lado} do padrão)`).join(', ')}</span></li>`).join('')}</ul>
<p class="nota">Critério: valor abaixo do 1º quartil ou acima do 3º por mais de ${campo(N.FATOR_CERCAS)} vezes a distância entre os dois. Vale conferir a foto e a pesagem dessas amostras.</p>`;
    }

    const temEsp = !!esp, temObs = rel.linhas.some((a) => a.obs);
    const tabela = `<div class="card"><h3>Amostras</h3><div class="rolagem"><table>
<thead><tr><th>Nº</th><th class="esq"></th><th>Comp.<small>mm</small></th><th>Larg.<small>mm</small></th>${temEsp ? '<th>Esp.<small>mm</small></th>' : ''}<th>Peso<small>g</small></th><th>Hora</th>${temObs ? '<th class="esq">Observação</th>' : ''}</tr></thead>
<tbody>${rel.linhas.map((a) => `<tr${idsFora.has(a.id) ? ' class="fora"' : ''}><td>${a.numero}</td><td class="foto">${a.mini ? `<img src="${esc(a.mini)}" alt="">` : ''}</td><td>${fmt(a.comp, 0)}</td><td>${fmt(a.larg, 0)}</td>${temEsp ? `<td>${a.esp != null ? fmt(a.esp, 0) : ''}</td>` : ''}<td>${fmt(a.peso, 0)}</td><td>${N.hora(a.criada)}</td>${temObs ? `<td class="esq">${esc(a.obs || '')}</td>` : ''}</tr>`).join('')}</tbody></table></div>
${temFora ? '<p class="nota"><span class="selo-fora">● fora do padrão</span></p>' : ''}</div>`;

    $('#app').innerHTML = topo + kpis + resumo +
      (histogramas ? `<div class="graficos">${histogramas}</div>` : '') +
      (relacoes ? `<div class="graficos">${relacoes}</div>` : '') +
      (rel.n < 3 ? '<p class="nota" style="margin:0 2px 12px">Com 3 ou mais amostras aparecem os gráficos de distribuição e a relação entre peso e medidas.</p>' : '') +
      `<div class="card"><h3>Fora do padrão</h3>${fora}</div>` + tabela +
      `<p class="rel-rodape">Medidas tiradas da foto sobre o tapete milimetrado; peso informado na pesagem. Gerado pelo app Posta de Bacalhau em ${N.dataCurta(new Date())}, ${N.hora(new Date())}.</p>`;

    redesenhar = () => {
      for (const v of comHistograma) {
        G.histograma($('#h-' + v.chave), { classes: v.histograma.classes, unidade: v.unidade, media: v.resumo.media, casas: v.casas + 1,
          descricao: `Histograma ${DO[v.chave]}: ${v.histograma.classes.map((c) => `${c.de} a ${c.ate} ${v.unidade}, ${c.n}`).join('; ')}.` });
      }
      for (const r of comReta) {
        G.dispersao($('#d-' + r.x.chave), { pontos: r.pares.map((p) => ({ x: p.x, y: p.y, numero: p.numero, fora: idsFora.has(rel.linhas[p.numero - 1].id) })), reg: r.reg, x: r.x, y: r.y,
          descricao: `Dispersão do peso contra ${r.x.nome.toLowerCase()}, ${r.reg.n} amostras, correlação ${fmt(r.reg.r, 2)}.` });
      }
    };
    redesenhar();
  }

  // Entrega um arquivo: no celular abre o compartilhar (WhatsApp, e-mail, Drive…); no computador, baixa.
  function entregar(nome, tipo, conteudo) {
    const blob = new Blob([conteudo], { type: tipo });
    const baixar = () => {
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = nome;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    };
    let arquivo = null;
    try { arquivo = new File([blob], nome, { type: tipo }); } catch (e) { arquivo = null; }
    if (arquivo && deToque() && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
      navigator.share({ files: [arquivo], title: nome }).catch((e) => { if (!e || e.name !== 'AbortError') baixar(); });
    } else baixar();
  }

  function exportar(formato) {
    const g = ativa();
    if (!g) return;
    const rel = N.relatorio(g, amostrasDe(g.id));
    if (formato === 'csv') { entregar(N.nomeArquivo(g, 'csv'), 'text/csv;charset=utf-8', N.csv(rel)); return; }
    const t = N.tabelas(rel);
    entregar(N.nomeArquivo(g, 'xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', P.gerar([t.resumo, t.amostras, t.relacoes, t.dados]));
  }

  // ---------- aba Amostragens ----------

  function telaAmostragens() {
    const atual = ativa();
    const itens = recentes().map((g) => {
      const lista = amostrasDe(g.id), pesos = lista.map((a) => a.peso);
      const resumo = [N.dataCurta(g.criada), plural(lista.length, 'amostra', 'amostras'), lista.length ? 'peso médio ' + fmt(N.media(pesos), 0) + ' g' : '', g.fornecedor && esc(g.fornecedor)].filter(Boolean).join(' · ');
      const id = esc(g.id), ehAtual = atual && atual.id === g.id;
      return `<li class="card${ehAtual ? ' ativa' : ''}"><h3>${esc(N.tituloAmostragem(g))}${ehAtual ? '<span class="selo">em uso</span>' : ''}</h3><p>${resumo}</p>
<div class="acoes"><button type="button" class="b" data-acao="ativar" data-id="${id}">Abrir</button><button type="button" class="b l" data-acao="ver-relatorio" data-id="${id}">Relatório</button>
<button type="button" class="b l" data-acao="editar-amostragem" data-id="${id}">Editar</button><button type="button" class="b perigo" data-acao="excluir-amostragem" data-id="${id}">Excluir</button></div></li>`;
    }).join('');
    $('#app').innerHTML = `<button type="button" class="b" data-acao="nova-amostragem">Nova amostragem</button>
${itens ? `<ul class="lista-g">${itens}</ul>` : '<p class="vazio"><b>Nenhuma amostragem ainda</b>Cada lote medido fica guardado aqui, com o relatório dele.</p>'}`;
  }

  // ---------- aba Ajustes ----------

  function cartaoInstalar() {
    if (instalado()) return '';
    let corpo;
    if (pedidoInstalar) corpo = '<p class="nota">Fica na tela do celular como um aplicativo e abre sem internet.</p><div class="acoes"><button type="button" class="b" data-acao="instalar">Instalar</button></div>';
    else if (ehIOS()) corpo = '<p class="nota">No Safari, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>. O app passa a abrir sem internet.</p>';
    else corpo = '<p class="nota">No menu do navegador (⋮), toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>. O app passa a abrir sem internet.</p>';
    return `<div class="card"><h3>Instalar no celular</h3>${corpo}</div>`;
  }

  function telaAjustes() {
    $('#app').innerHTML = cartaoInstalar() + `<div class="card"><h3>Tapete</h3>
<p class="nota">O app conta os quadros da grade na foto para saber o tamanho real das coisas.</p>
<label>Cada quadro da grade mede (mm)<input id="quadro" inputmode="decimal" autocomplete="off" value="${campo(CFG.quadroMm)}"></label>
<div class="acoes"><button type="button" class="b" data-acao="salvar-quadro">Salvar</button></div>
<p class="nota">Na tela de medição, se a régua amarela cobrir outra distância do seu tapete, corrija ali o campo <b>Régua (mm)</b>: o app aprende o tamanho do quadro e passa a usá-lo.</p></div>
${comoFotografar()}
<div class="card"><h3>Precisão</h3>
<p class="nota">A medida vale para o que a foto mostra vista de cima. A parte de cima de uma posta alta fica mais perto da câmera e sai um pouco maior que o real: fotografar de mais longe diminui esse efeito. Foto inclinada distorce; o app avisa quando percebe.</p></div>
<div class="card"><h3>Backup</h3>
<p class="nota">Tudo fica só neste aparelho. O backup leva as amostragens, as medidas, os pesos e as miniaturas; as fotos inteiras ficam no aparelho.</p>
<div class="acoes"><button type="button" class="b l" data-acao="backup-baixar">Baixar backup</button><button type="button" class="b l" data-acao="backup-abrir">Restaurar de arquivo</button></div></div>
<div class="card"><h3>Apagar tudo</h3>
<p class="nota">Remove deste aparelho todas as amostragens, amostras e fotos.</p>
<div class="acoes"><button type="button" class="b perigo" data-acao="apagar-tudo">Apagar tudo</button></div></div>
<p class="nota" style="margin:0 2px">Posta de Bacalhau · versão ${VERSAO}</p>`;
  }

  async function restaurar(arquivo) {
    let lido;
    try { lido = N.lerBackup(await arquivo.text()); } catch (e) { aviso(e.message); return; }
    // A ficha que já tem foto inteira neste aparelho continua com ela.
    const comFoto = new Set(D.amostras.filter((a) => a.foto).map((a) => a.id));
    for (const a of lido.amostras) if (comFoto.has(a.id) && a.medida) a.foto = true;
    try { await pendente; await B.importar(lido.amostragens, lido.amostras); D = await B.carregar(); } catch (e) { falhaAoGuardar(e); return; }
    CFG.quadroMm = lido.config.quadroMm; salvarCfg();
    render();
    aviso(`Backup restaurado: ${plural(lido.amostragens.length, 'amostragem', 'amostragens')}, ${plural(lido.amostras.length, 'amostra', 'amostras')}.`);
  }

  // ---------- ações ----------

  const porId = (el) => D.amostragens.find((g) => g.id === el.dataset.id);
  const ACOES = {
    'fotografar': () => $('#camera').click(),
    'galeria': () => $('#galeria').click(),
    'sem-foto': () => janelaAmostra(null),
    'abrir-amostra': (el) => abrirAmostra(el.dataset.id),
    'fechar-medir': pedirFechar,
    'salvar-medicao': () => salvarMedicao(false),
    'reler': () => { if (!MED) return; $('#lendo').hidden = false; proximoQuadro().then(() => { if (MED) lerFotoAtual(); }); },
    'excluir-amostra': () => { if (MED && MED.amostra && excluirAmostra(MED.amostra)) fecharMedidor(); },
    'nova-amostragem': () => janelaAmostragem(null),
    'editar-amostragem': (el) => { const g = porId(el); if (g) janelaAmostragem(g); },
    'ativar': (el) => { CFG.ativa = el.dataset.id; salvarCfg(); irPara('medir'); },
    'ver-relatorio': (el) => { CFG.ativa = el.dataset.id; salvarCfg(); irPara('relatorio'); },
    'excluir-amostragem': (el) => {
      const g = porId(el);
      if (!g) return;
      const lista = amostrasDe(g.id);
      if (!confirm(`Excluir "${N.tituloAmostragem(g)}"${lista.length ? ' e ' + plural(lista.length, 'amostra', 'amostras') + ' dela' : ''}?`)) return;
      D.amostragens = D.amostragens.filter((x) => x.id !== g.id);
      D.amostras = D.amostras.filter((a) => a.amostragem !== g.id);
      if (CFG.ativa === g.id) { CFG.ativa = ''; salvarCfg(); }
      pendente = pendente.then(() => B.excluirAmostragem(g.id, lista.map((a) => a.id))).catch(falhaAoGuardar);
      render();
    },
    'imprimir': () => window.print(),
    'excel': () => exportar('xlsx'),
    'csv': () => exportar('csv'),
    'instalar': () => {
      if (!pedidoInstalar) return;
      pedidoInstalar.prompt();
      pedidoInstalar.userChoice.finally(() => { pedidoInstalar = null; render(); });
    },
    'salvar-quadro': () => {
      const q = N.numero($('#quadro').value);
      if (!(q > 0 && q <= 100)) { aviso('Informe o tamanho do quadro em milímetros (por exemplo, 10).'); return; }
      CFG.quadroMm = q; salvarCfg();
      aviso(`Quadro do tapete: ${campo(q)} mm.`);
    },
    'backup-baixar': () => {
      const d = new Date(), dia = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      entregar(`posta-bacalhau-backup-${dia}.json`, 'application/json', JSON.stringify(N.montarBackup(D.amostragens, D.amostras, CFG)));
    },
    'backup-abrir': () => $('#arq-backup').click(),
    'apagar-tudo': () => {
      if (!confirm('Apagar todas as amostragens, amostras e fotos deste aparelho? Isso não pode ser desfeito.')) return;
      D = { amostragens: [], amostras: [] };
      CFG.ativa = ''; salvarCfg();
      pendente = pendente.then(() => B.apagarTudo()).catch(falhaAoGuardar);
      irPara('medir');
      aviso('Tudo apagado.');
    },
  };

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-acao]');
    if (el && ACOES[el.dataset.acao]) ACOES[el.dataset.acao](el, ev);
  });
  document.querySelectorAll('.abas button').forEach((b) => b.addEventListener('click', () => irPara(b.dataset.aba)));

  // O mesmo arquivo pode ser escolhido de novo: o campo é esvaziado depois de lido.
  $('#camera').addEventListener('change', (ev) => { const arquivos = Array.from(ev.target.files); ev.target.value = ''; abrirFotos(arquivos, 'camera'); });
  $('#galeria').addEventListener('change', (ev) => { const arquivos = Array.from(ev.target.files); ev.target.value = ''; abrirFotos(arquivos, 'galeria'); });
  $('#arq-backup').addEventListener('change', (ev) => { const arquivo = ev.target.files[0]; ev.target.value = ''; if (arquivo) restaurar(arquivo); });

  // O botão principal (e o Enter do teclado): salva e segue para a próxima foto. Quando ele não está na tela
  // (correção de amostra guardada, última foto da galeria), o Enter só salva.
  $('#medir-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const restam = MED && MED.fila ? MED.fila.length - MED.indice - 1 : 0;
    salvarMedicao(!$('#b-proxima').hidden && restam === 0);
  });
  $('#c-mm').addEventListener('input', aoDigitarRegua);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && MED && !$('#dlg').open) pedirFechar(); });
  $('#dlg').addEventListener('click', (ev) => { if (ev.target === ev.currentTarget) ev.currentTarget.close(); });

  let relogioLargura = 0;
  window.addEventListener('resize', () => { clearTimeout(relogioLargura); relogioLargura = setTimeout(() => { if (redesenhar) redesenhar(); }, 150); });

  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    pedidoInstalar = ev;
    if (aba === 'ajustes' && !MED) render();
  });
  window.addEventListener('appinstalled', () => { pedidoInstalar = null; if (aba === 'ajustes' && !MED) render(); aviso('App instalado!'); });

  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || local)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  render();
  B.carregar().then((dados) => { D = dados; }, (e) => {
    console.error(e);
    erroBanco = 'Este navegador não deixou guardar dados. Abra o app fora da janela anônima e confira se há espaço livre no aparelho.';
  }).then(() => { pronto = true; render(); });
})();
