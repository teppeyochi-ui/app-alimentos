/*
 * graficos.js — Gráficos do relatório, desenhados em SVG no tamanho real da tela
 * (as letras não encolhem no celular): histograma de uma grandeza e dispersão
 * do peso contra uma dimensão, com a reta de tendência.
 *
 * Uma cor só para os dados (--g-serie); grade, eixos e textos usam os tons
 * neutros do app. Tocar, passar o mouse ou focar com o teclado mostra os valores;
 * os mesmos números estão nas tabelas do relatório.
 */
(function (raiz) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';

  function svg(nome, attrs, pai) {
    const e = document.createElementNS(NS, nome);
    if (attrs) for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (pai) pai.appendChild(e);
    return e;
  }
  function tag(nome, classe, texto, pai) {
    const e = document.createElement(nome);
    if (classe) e.className = classe;
    if (texto != null) e.textContent = texto;
    if (pai) pai.appendChild(e);
    return e;
  }
  const n1 = (x) => Math.round(x * 10) / 10;
  const br = (x, casas) => x.toLocaleString('pt-BR', { minimumFractionDigits: casas || 0, maximumFractionDigits: casas == null ? 2 : casas });

  // Escala com marcas "redondas" (1, 2, 2,5 ou 5 × 10ⁿ), com folga para os pontos não encostarem na moldura.
  function escala(vmin, vmax, alvo, inteira) {
    if (vmin === vmax) { vmin -= 1; vmax += 1; }
    const bruto = (vmax - vmin) / (alvo || 4), pot = Math.pow(10, Math.floor(Math.log10(bruto))), f = bruto / pot;
    let passo = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pot;
    if (inteira) passo = Math.max(1, Math.round(passo));
    const min = Math.floor(vmin / passo + 1e-9) * passo, max = Math.ceil(vmax / passo - 1e-9) * passo;
    const marcas = [];
    for (let v = min; v <= max + passo / 1e6; v += passo) marcas.push(+v.toFixed(6));
    return { min, max, marcas };
  }

  // Coluna com o topo arredondado e a base reta.
  function caminhoColuna(x, y, w, h) {
    const r = Math.min(4, w / 2, h);
    return `M${n1(x)},${n1(y + h)}V${n1(y + r)}Q${n1(x)},${n1(y)} ${n1(x + r)},${n1(y)}H${n1(x + w - r)}Q${n1(x + w)},${n1(y)} ${n1(x + w)},${n1(y + r)}V${n1(y + h)}Z`;
  }

  // Caixinha de valores que acompanha o toque. Fica dentro da moldura do gráfico.
  function criarDica(caixa) {
    const dica = tag('div', 'g-dica', null, caixa);
    dica.hidden = true;
    return {
      mostrar(titulo, linha, x, y) {
        dica.textContent = '';
        tag('strong', null, titulo, dica);
        tag('span', null, linha, dica);
        dica.hidden = false;
        const larg = dica.offsetWidth, total = caixa.clientWidth;
        dica.style.left = Math.max(0, Math.min(total - larg, x - larg / 2)) + 'px';
        dica.style.top = Math.max(0, y - dica.offsetHeight - 10) + 'px';
      },
      esconder() { dica.hidden = true; },
    };
  }

  /*
   * histograma(caixa, o)
   *   o.classes   [{ de, ate, n, pct }] na ordem
   *   o.unidade   'g' ou 'mm'
   *   o.media     valor da média (linha de referência) ou null
   *   o.casas     casas decimais da média
   *   o.descricao texto alternativo
   */
  function histograma(caixa, o) {
    caixa.textContent = '';
    const W = Math.max(240, Math.floor(caixa.clientWidth || 320)), H = 212;
    const ML = 30, MR = 10, MT = 38, MB = 38, pw = W - ML - MR, ph = H - MT - MB, y0 = MT + ph; // o topo tem duas faixas: rótulo da média e valor da coluna mais alta
    const k = o.classes.length, bw = pw / k, de = o.classes[0].de, ate = o.classes[k - 1].ate;
    const maior = Math.max.apply(null, o.classes.map((c) => c.n));
    const ey = escala(0, Math.max(1, maior), 3, true);
    const X = (v) => ML + (v - de) / (ate - de) * pw, Y = (v) => y0 - (v - ey.min) / (ey.max - ey.min) * ph;
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'g-svg', role: 'img', 'aria-label': o.descricao }, caixa);

    for (const m of ey.marcas) {
      svg('line', { x1: ML, x2: W - MR, y1: n1(Y(m)), y2: n1(Y(m)), class: m === 0 ? 'g-base' : 'g-grade' }, s);
      svg('text', { x: ML - 6, y: n1(Y(m) + 4), class: 'g-eixo', 'text-anchor': 'end' }, s).textContent = br(m);
    }
    // Bordas das classes no eixo X: pula rótulos quando não cabem lado a lado.
    const largRotulo = Math.max(String(br(de)).length, String(br(ate)).length) * 7 + 10, pulo = Math.max(1, Math.ceil(largRotulo / bw));
    for (let i = 0; i <= k; i++) {
      const v = i < k ? o.classes[i].de : ate, x = n1(X(v));
      svg('line', { x1: x, x2: x, y1: y0, y2: y0 + 4, class: 'g-base' }, s);
      if (i % pulo === 0) svg('text', { x, y: y0 + 17, class: 'g-eixo', 'text-anchor': 'middle' }, s).textContent = br(v);
    }
    svg('text', { x: ML + pw / 2, y: H - 4, class: 'g-eixo', 'text-anchor': 'middle' }, s).textContent = o.unidade;

    const dica = criarDica(caixa);
    o.classes.forEach((c, i) => {
      const x = ML + i * bw + 1, w = bw - 2; // 2 px de respiro entre colunas vizinhas
      const coluna = c.n ? svg('path', { d: caminhoColuna(x, Y(c.n), w, y0 - Y(c.n)), class: 'g-coluna' }, s) : null;
      if (c.n === maior && maior > 0) svg('text', { x: n1(x + w / 2), y: n1(Y(c.n) - 5), class: 'g-valor', 'text-anchor': 'middle' }, s).textContent = c.n;
      const ultimo = i === k - 1, titulo = `${br(c.de)} a ${br(c.ate)} ${o.unidade}`;
      const linha = `${c.n} ${c.n === 1 ? 'amostra' : 'amostras'} · ${br(c.pct, 0)}%`;
      // Área de toque: a faixa inteira da classe, não só a coluna.
      const alvo = svg('rect', { x: n1(ML + i * bw), y: MT, width: n1(bw), height: ph, class: 'g-alvo', tabindex: 0, role: 'img',
        'aria-label': `${titulo}${ultimo ? '' : ' (sem incluir o último)'}: ${linha}` }, s);
      const entrar = () => { if (coluna) coluna.classList.add('on'); dica.mostrar(titulo, linha, ML + (i + 0.5) * bw, Y(c.n)); };
      const sair = () => { if (coluna) coluna.classList.remove('on'); dica.esconder(); };
      alvo.addEventListener('pointerenter', entrar); alvo.addEventListener('pointerleave', sair);
      alvo.addEventListener('focus', entrar); alvo.addEventListener('blur', sair);
    });

    if (o.media != null && o.media >= de && o.media <= ate) {
      const x = n1(X(o.media)), texto = 'média ' + br(o.media, o.casas), larg = texto.length * 6.4;
      svg('line', { x1: x, x2: x, y1: 6, y2: y0, class: 'g-ref' }, s);
      const direita = x + 5 + larg <= W - MR;
      svg('text', { x: direita ? x + 5 : x - 5, y: 14, class: 'g-rotulo', 'text-anchor': direita ? 'start' : 'end' }, s).textContent = texto;
    }
  }

  /*
   * dispersao(caixa, o)
   *   o.pontos   [{ x, y, numero, fora }]
   *   o.reg      { a, b } da reta y = a + b·x, ou null
   *   o.x, o.y   { nome, unidade, casas }
   *   o.descricao texto alternativo
   */
  function dispersao(caixa, o) {
    caixa.textContent = '';
    const W = Math.max(240, Math.floor(caixa.clientWidth || 320)), H = 236;
    const ML = 44, MR = 14, MT = 24, MB = 40, pw = W - ML - MR, ph = H - MT - MB, y0 = MT + ph;
    const xs = o.pontos.map((p) => p.x), ys = o.pontos.map((p) => p.y);
    const folga = (v) => { const a = Math.min.apply(null, v), b = Math.max.apply(null, v), f = (b - a) * 0.06 || Math.abs(a) * 0.05 || 1; return [a - f, b + f]; };
    const ex = escala(folga(xs)[0], folga(xs)[1], Math.max(2, Math.floor(pw / 70))), ey = escala(folga(ys)[0], folga(ys)[1], 4);
    const X = (v) => ML + (v - ex.min) / (ex.max - ex.min) * pw, Y = (v) => y0 - (v - ey.min) / (ey.max - ey.min) * ph;
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'g-svg', role: 'img', 'aria-label': o.descricao }, caixa);

    for (const m of ey.marcas) {
      svg('line', { x1: ML, x2: W - MR, y1: n1(Y(m)), y2: n1(Y(m)), class: 'g-grade' }, s);
      svg('text', { x: ML - 6, y: n1(Y(m) + 4), class: 'g-eixo', 'text-anchor': 'end' }, s).textContent = br(m);
    }
    svg('line', { x1: ML, x2: W - MR, y1: y0, y2: y0, class: 'g-base' }, s);
    for (const m of ex.marcas) {
      svg('line', { x1: n1(X(m)), x2: n1(X(m)), y1: y0, y2: y0 + 4, class: 'g-base' }, s);
      svg('text', { x: n1(X(m)), y: y0 + 17, class: 'g-eixo', 'text-anchor': 'middle' }, s).textContent = br(m);
    }
    svg('text', { x: ML + pw / 2, y: H - 5, class: 'g-eixo', 'text-anchor': 'middle' }, s).textContent = `${o.x.nome} (${o.x.unidade})`;
    svg('text', { x: 4, y: 12, class: 'g-eixo' }, s).textContent = `${o.y.nome} (${o.y.unidade})`;

    if (o.reg) {
      // Reta de tendência só no trecho onde há amostras, cortada na moldura.
      let xa = Math.min.apply(null, xs), xb = Math.max.apply(null, xs);
      const corta = (x) => { const y = o.reg.a + o.reg.b * x; return y < ey.min || y > ey.max ? (((y < ey.min ? ey.min : ey.max) - o.reg.a) / o.reg.b) : x; };
      if (o.reg.b) { xa = corta(xa); xb = corta(xb); }
      svg('line', { x1: n1(X(xa)), y1: n1(Y(o.reg.a + o.reg.b * xa)), x2: n1(X(xb)), y2: n1(Y(o.reg.a + o.reg.b * xb)), class: 'g-tendencia' }, s);
    }
    const marcas = o.pontos.map((p) => svg('circle', { cx: n1(X(p.x)), cy: n1(Y(p.y)), r: 4.5, class: p.fora ? 'g-ponto fora' : 'g-ponto' }, s));

    // Vale o ponto mais próximo do dedo: ninguém acerta um pontinho em cheio.
    const dica = criarDica(caixa);
    let ativo = -1;
    const focar = (i) => {
      if (ativo >= 0) marcas[ativo].classList.remove('on');
      ativo = i;
      if (i < 0) { dica.esconder(); return; }
      const p = o.pontos[i];
      marcas[i].classList.add('on');
      dica.mostrar(`Amostra nº ${p.numero}`, `${br(p.x, o.x.casas)} ${o.x.unidade} · ${br(p.y, o.y.casas)} ${o.y.unidade}${p.fora ? ' · fora do padrão' : ''}`, X(p.x), Y(p.y) - 4);
    };
    const maisPerto = (ev) => {
      const r = s.getBoundingClientRect(), fx = W / r.width, px = (ev.clientX - r.left) * fx, py = (ev.clientY - r.top) * fx;
      let melhor = -1, dist = 30 * 30;
      o.pontos.forEach((p, i) => { const d = (X(p.x) - px) ** 2 + (Y(p.y) - py) ** 2; if (d < dist) { dist = d; melhor = i; } });
      return melhor;
    };
    s.addEventListener('pointermove', (ev) => focar(maisPerto(ev)));
    s.addEventListener('pointerdown', (ev) => focar(maisPerto(ev)));
    s.addEventListener('pointerleave', () => focar(-1));
    // Teclado: as setas andam pelos pontos na ordem das amostras.
    s.setAttribute('tabindex', 0);
    s.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      ev.preventDefault();
      const n = o.pontos.length;
      focar(((ativo < 0 ? (ev.key === 'ArrowRight' ? 0 : n - 1) : ativo + (ev.key === 'ArrowRight' ? 1 : -1)) + n) % n);
    });
    s.addEventListener('blur', () => focar(-1));
  }

  raiz.Graficos = { histograma, dispersao, escala };
})(window);
