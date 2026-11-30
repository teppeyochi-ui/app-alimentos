/*
 * visao.js — Leitura da foto (sem DOM): acha a posta sobre o tapete e a grade
 * do tapete, para o app já propor as medidas. Nada aqui é definitivo: a tela
 * de medição mostra o resultado e a pessoa corrige arrastando as pontas.
 * Funciona no navegador (window.Visao) e no Node (testes).
 *
 * Entrada: imagem { w, h, dados } com os pixels em RGBA (como o ImageData do
 * canvas), de preferência com o lado maior perto de 1000 px. Todos os pontos
 * devolvidos estão em pixels dessa mesma imagem.
 *
 *   detectarProduto  separa o que não tem a cor do tapete, fica com a maior
 *                    mancha e devolve o menor retângulo que a contém.
 *   detectarGrade    acha a direção das linhas do tapete e a distância entre
 *                    elas (em pixels).
 *   colocarRegua     deita uma régua sobre uma linha do tapete, com as duas
 *                    pontas em cruzamentos da grade.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Visao = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LADO_PRODUTO = 512; // lado maior da imagem reduzida usada para achar a posta
  const BLOCO = 192; // lado dos blocos em que a grade é medida (tolera linhas que não ficam paralelas na foto)
  const ATRASO_MAX = 128; // maior distância entre linhas procurada, em pixels
  const CONFIANCA_MINIMA = 0.1;
  const FORCA_MINIMA = 1.2; // altura mínima dos picos das linhas, em níveis de cinza
  const INCLINACAO = 0.12; // diferença de tamanho dos quadros entre os cantos da foto a partir da qual ela conta como inclinada
  const CELULAS = [10, 5, 2, 1]; // tamanhos de régua, em quadros do tapete

  // ---------- peças básicas ----------

  function luminancia(img) {
    const n = img.w * img.h, d = img.dados, g = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return g;
  }

  // Reduz a imagem por um fator inteiro, tirando a média de cada bloco de pixels.
  function reduzir(img, f) {
    if (f <= 1) return img;
    const w = Math.floor(img.w / f), h = Math.floor(img.h / f), d = img.dados;
    const saida = new Uint8ClampedArray(w * h * 4), area = f * f;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0;
        for (let yy = 0; yy < f; yy++) {
          let j = ((y * f + yy) * img.w + x * f) * 4;
          for (let xx = 0; xx < f; xx++, j += 4) { r += d[j]; g += d[j + 1]; b += d[j + 2]; }
        }
        const k = (y * w + x) * 4;
        saida[k] = r / area; saida[k + 1] = g / area; saida[k + 2] = b / area; saida[k + 3] = 255;
      }
    }
    return { w, h, dados: saida };
  }

  // Média numa janela quadrada de lado 2r+1 (bordas repetidas).
  function caixa(src, w, h, r) {
    const tmp = new Float32Array(w * h), dst = new Float32Array(w * h), lado = 2 * r + 1;
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[o + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s / lado;
        s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = s / lado;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
    return dst;
  }

  // Valor da imagem num ponto qualquer (interpolação entre os 4 pixels vizinhos; fora da imagem = 0).
  function amostrar(a, w, h, x, y) {
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) return 0;
    const x0 = Math.min(w - 2, Math.floor(x)), y0 = Math.min(h - 2, Math.floor(y));
    const fx = x - x0, fy = y - y0, i = y0 * w + x0;
    return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + w] * (1 - fx) + a[i + w + 1] * fx) * fy;
  }

  // sRGB → OKLab (claridade L e os dois eixos de cor a, b), em três vetores.
  const LINEAR = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const c = i / 255; LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function oklab(img) {
    const n = img.w * img.h, d = img.dados;
    const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const r = LINEAR[d[j]], g = LINEAR[d[j + 1]], b = LINEAR[d[j + 2]];
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
      const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      L[i] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
      A[i] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
      B[i] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    }
    return { L, A, B };
  }

  // ---------- a posta ----------

  // Cor mais comum (a do tapete) entre os pixels escolhidos: moda de um histograma grosso, depois a média em volta dela.
  const QL = 12, QC = 20;
  function corMaisComum(lab, w, h, dentro) {
    const { L, A, B } = lab, cont = new Int32Array(QL * QC * QC);
    const indice = (i) => {
      const l = Math.min(QL - 1, Math.max(0, Math.floor(L[i] * QL)));
      const a = Math.min(QC - 1, Math.max(0, Math.floor((A[i] + 0.4) / 0.8 * QC)));
      const b = Math.min(QC - 1, Math.max(0, Math.floor((B[i] + 0.4) / 0.8 * QC)));
      return (l * QC + a) * QC + b;
    };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dentro(x, y)) cont[indice(y * w + x)]++;
    let moda = 0;
    for (let k = 1; k < cont.length; k++) if (cont[k] > cont[moda]) moda = k;
    const ml = Math.floor(moda / (QC * QC)), ma = Math.floor(moda / QC) % QC, mb = moda % QC;
    let sl = 0, sa = 0, sb = 0, n = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!dentro(x, y)) continue;
        const i = y * w + x, k = indice(i);
        if (Math.abs(Math.floor(k / (QC * QC)) - ml) > 1 || Math.abs(Math.floor(k / QC) % QC - ma) > 1 || Math.abs(k % QC - mb) > 1) continue;
        sl += L[i]; sa += A[i]; sb += B[i]; n++;
      }
    }
    return { L: sl / n, A: sa / n, B: sb / n };
  }

  // Limiar de Otsu num histograma: o corte que melhor separa dois grupos.
  function otsu(hist) {
    let total = 0, somaTudo = 0;
    for (let i = 0; i < hist.length; i++) { total += hist[i]; somaTudo += i * hist[i]; }
    let n0 = 0, s0 = 0, melhor = 0, corte = 0;
    for (let i = 0; i < hist.length - 1; i++) {
      n0 += hist[i]; s0 += i * hist[i];
      const n1 = total - n0;
      if (!n0 || !n1) continue;
      const dif = s0 / n0 - (somaTudo - s0) / n1, entre = n0 * n1 * dif * dif;
      if (entre > melhor) { melhor = entre; corte = i; }
    }
    return corte;
  }

  // Mínimo ou máximo numa janela quadrada de lado 2r+1 (fora da imagem não conta).
  function extremo(src, w, h, r, maximo) {
    const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = src[y * w + x];
        for (let k = Math.max(0, x - r), fim = Math.min(w - 1, x + r); k <= fim; k++) { const q = src[y * w + k]; if (maximo ? q > v : q < v) v = q; }
        tmp[y * w + x] = v;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = tmp[y * w + x];
        for (let k = Math.max(0, y - r), fim = Math.min(h - 1, y + r); k <= fim; k++) { const q = tmp[k * w + x]; if (maximo ? q > v : q < v) v = q; }
        dst[y * w + x] = v;
      }
    }
    return dst;
  }

  // Mínimo (erosão) ou máximo (dilatação) numa janela quadrada de lado 2r+1, sobre uma máscara 0/1.
  function morfologia(m, w, h, r, dilatar) {
    const tmp = new Uint8Array(w * h), dst = new Uint8Array(w * h), alvo = dilatar ? 1 : 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = 1 - alvo;
        for (let k = Math.max(0, x - r), fim = Math.min(w - 1, x + r); k <= fim; k++) if (m[y * w + k] === alvo) { v = alvo; break; }
        if (!dilatar && (x - r < 0 || x + r > w - 1)) v = 0;
        tmp[y * w + x] = v;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = 1 - alvo;
        for (let k = Math.max(0, y - r), fim = Math.min(h - 1, y + r); k <= fim; k++) if (tmp[k * w + x] === alvo) { v = alvo; break; }
        if (!dilatar && (y - r < 0 || y + r > h - 1)) v = 0;
        dst[y * w + x] = v;
      }
    }
    return dst;
  }

  // Envoltória convexa (cadeia monótona de Andrew). Pontos { x, y }.
  function envoltoria(pontos) {
    const p = pontos.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    if (p.length < 3) return p;
    const giro = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const baixo = [], cima = [];
    for (const q of p) { while (baixo.length >= 2 && giro(baixo[baixo.length - 2], baixo[baixo.length - 1], q) <= 0) baixo.pop(); baixo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (cima.length >= 2 && giro(cima[cima.length - 2], cima[cima.length - 1], q) <= 0) cima.pop(); cima.push(q); }
    baixo.pop(); cima.pop();
    return baixo.concat(cima);
  }

  // Menor retângulo (em área) que contém a envoltória: um dos lados sempre encosta numa aresta dela.
  function menorRetangulo(env) {
    let melhor = null;
    for (let i = 0; i < env.length; i++) {
      const a = env[i], b = env[(i + 1) % env.length];
      const comp = Math.hypot(b.x - a.x, b.y - a.y);
      if (!comp) continue;
      const ux = (b.x - a.x) / comp, uy = (b.y - a.y) / comp;
      let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
      for (const q of env) {
        const s = q.x * ux + q.y * uy, t = -q.x * uy + q.y * ux;
        if (s < s0) s0 = s; if (s > s1) s1 = s; if (t < t0) t0 = t; if (t > t1) t1 = t;
      }
      const area = (s1 - s0) * (t1 - t0);
      if (!melhor || area < melhor.area) melhor = { area, ux, uy, s0, s1, t0, t1 };
    }
    return melhor;
  }

  // Máscara de uma mancha com os buracos tapados: tudo o que não se alcança a partir da borda da foto sem atravessá-la.
  function preencher(rotulo, mancha, w, h) {
    const n = w * h, fora = new Uint8Array(n), pilha = new Int32Array(n);
    let topo = 0;
    const visitar = (i) => { if (!fora[i] && rotulo[i] !== mancha.rotulo) { fora[i] = 1; pilha[topo++] = i; } };
    for (let x = 0; x < w; x++) { visitar(x); visitar((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { visitar(y * w); visitar(y * w + w - 1); }
    while (topo) {
      const i = pilha[--topo], x = i % w;
      if (x > 0) visitar(i - 1);
      if (x < w - 1) visitar(i + 1);
      if (i >= w) visitar(i - w);
      if (i < n - w) visitar(i + w);
    }
    const dentro = new Uint8Array(n);
    for (let i = 0; i < n; i++) dentro[i] = fora[i] ? 0 : 1;
    return dentro;
  }

  /*
   * detectarProduto(img) → null ou
   *   { caixa: [4 cantos], comp: { a, b }, larg: { a, b }, centro, limites: { x0, y0, x1, y1 },
   *     naBorda, mascara: { w, h, f, dados, tapete } }   (tapete: onde está o tapete, quando a mesa aparece em volta)
   * comp é a linha do meio no sentido maior do retângulo; larg, no sentido menor.
   */
  function detectarProduto(img) {
    const f = Math.max(1, Math.ceil(Math.max(img.w, img.h) / LADO_PRODUTO));
    const p = reduzir(img, f), w = p.w, h = p.h, n = w * h;
    if (w < 24 || h < 24) return null;
    const lab = oklab(p), mx = Math.round(w * 0.12), my = Math.round(h * 0.12);

    // dominio: onde procurar (nulo = a foto inteira). Fora dele conta como borda da foto.
    const tentar = (fundo, dominio) => {
      // Distância de cada pixel à cor do tapete. A claridade pesa pouco: sombra e luz desigual mudam o tom, não a cor.
      let d = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        if (dominio && !dominio[i]) continue;
        const dl = (lab.L[i] - fundo.L) * 0.25, da = lab.A[i] - fundo.A, db = lab.B[i] - fundo.B;
        d[i] = Math.sqrt(dl * dl + da * da + db * db);
      }
      // Abertura: apaga o que é fino (as linhas e os números do tapete) sem mexer no tamanho do que é largo.
      d = extremo(extremo(d, w, h, 2, false), w, h, 2, true);
      // O corte fica a meio caminho entre a distância típica do tapete e a da posta: um pixel de borda entra
      // quando a posta cobre mais ou menos a metade dele, e a sombra (mais perto do tapete) fica de fora.
      const hist = new Int32Array(256);
      for (let i = 0; i < n; i++) if (!dominio || dominio[i]) hist[Math.min(255, Math.floor(d[i] / 0.4 * 256))]++;
      const k = otsu(hist);
      let n0 = 0, s0 = 0, n1 = 0, s1 = 0;
      for (let i = 0; i < 256; i++) { if (i <= k) { n0 += hist[i]; s0 += i * hist[i]; } else { n1 += hist[i]; s1 += i * hist[i]; } }
      if (!n0 || !n1) return null;
      const corte = Math.min(0.14, Math.max(0.035, ((s0 / n0 + s1 / n1) / 2 + 0.5) / 256 * 0.4));
      const m = new Uint8Array(n);
      for (let i = 0; i < n; i++) m[i] = d[i] > corte && (!dominio || dominio[i]) ? 1 : 0;

      // Manchas ligadas; fica a maior que não encosta na borda (ou a maior de todas, se nenhuma servir).
      const fora = (i) => dominio && !dominio[i];
      const rotulo = new Int32Array(n), pilha = new Int32Array(n);
      let melhor = null, atual = 0;
      for (let i0 = 0; i0 < n; i0++) {
        if (!m[i0] || rotulo[i0]) continue;
        atual++;
        let topo = 0, area = 0, borda = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
        pilha[topo++] = i0; rotulo[i0] = atual;
        while (topo) {
          const i = pilha[--topo], x = i % w, y = (i - x) / w;
          area++;
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || fora(i - 1) || fora(i + 1) || fora(i - w) || fora(i + w)) borda++;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (x > 0 && m[i - 1] && !rotulo[i - 1]) { rotulo[i - 1] = atual; pilha[topo++] = i - 1; }
          if (x < w - 1 && m[i + 1] && !rotulo[i + 1]) { rotulo[i + 1] = atual; pilha[topo++] = i + 1; }
          if (y > 0 && m[i - w] && !rotulo[i - w]) { rotulo[i - w] = atual; pilha[topo++] = i - w; }
          if (y < h - 1 && m[i + w] && !rotulo[i + w]) { rotulo[i + w] = atual; pilha[topo++] = i + w; }
        }
        const c = { rotulo: atual, area, naBorda: borda > 0, x0, y0, x1, y1 };
        const ganha = !melhor || (melhor.naBorda !== c.naBorda ? !c.naBorda : c.area > melhor.area);
        if (area >= n * 0.004 && ganha) melhor = c;
      }
      return melhor ? { rotulo, mancha: melhor } : null;
    };
    const grande = (r) => r.mancha.area > n * 0.35;

    // O tapete costuma ser a cor da moldura da foto.
    let r = tentar(corMaisComum(lab, w, h, (x, y) => x < mx || x >= w - mx || y < my || y >= h - my), null);
    let tapete = null;
    if (r && grande(r)) {
      // Mancha grande: pode ser o próprio tapete, com a mesa aparecendo em volta. Procura de novo só dentro
      // dela, contra a cor que mais aparece ali. Se houver uma mancha menor lá dentro, essa é a posta;
      // se não houver, a mancha grande é a posta mesmo (uma peça que enche a foto).
      const dentro = preencher(r.rotulo, r.mancha, w, h);
      const menor = tentar(corMaisComum(lab, w, h, (x, y) => dentro[y * w + x] === 1), dentro);
      if (menor && !grande(menor)) { r = menor; tapete = dentro; }
    }
    if (!r || r.mancha.area > n * 0.7) return null;

    const { rotulo, mancha } = r, pontos = [];
    const mascara = new Uint8Array(n);
    for (let y = mancha.y0; y <= mancha.y1; y++) {
      for (let x = mancha.x0; x <= mancha.x1; x++) {
        const i = y * w + x;
        if (rotulo[i] !== mancha.rotulo) continue;
        mascara[i] = 1;
        const interno = x > 0 && x < w - 1 && y > 0 && y < h - 1 &&
          rotulo[i - 1] === mancha.rotulo && rotulo[i + 1] === mancha.rotulo && rotulo[i - w] === mancha.rotulo && rotulo[i + w] === mancha.rotulo;
        if (!interno) pontos.push({ x, y });
      }
    }
    const ret = menorRetangulo(envoltoria(pontos));
    if (!ret) return null;

    // Os extremos foram medidos no centro dos pixels da borda; a borda de verdade fica até meio pixel além
    // (meio quando o lado está alinhado com os pixels, quase nada quando está torto): um quarto é o meio-termo.
    const s0 = ret.s0 - 0.25, s1 = ret.s1 + 0.25, t0 = ret.t0 - 0.25, t1 = ret.t1 + 0.25;
    const ponto = (s, t) => ({ x: (s * ret.ux - t * ret.uy + 0.5) * f, y: (s * ret.uy + t * ret.ux + 0.5) * f });
    const sm = (s0 + s1) / 2, tm = (t0 + t1) / 2;
    let eixoS = { a: ponto(s0, tm), b: ponto(s1, tm) }, eixoT = { a: ponto(sm, t0), b: ponto(sm, t1) };
    // As linhas saem sempre da esquerda para a direita (ou de cima para baixo), para os rótulos não trocarem de ponta.
    const arrumar = (l) => (l.a.x > l.b.x + 1e-6 || (Math.abs(l.a.x - l.b.x) <= 1e-6 && l.a.y > l.b.y) ? { a: l.b, b: l.a } : l);
    eixoS = arrumar(eixoS); eixoT = arrumar(eixoT);
    const maiorS = s1 - s0 >= t1 - t0;
    return {
      caixa: [ponto(s0, t0), ponto(s1, t0), ponto(s1, t1), ponto(s0, t1)],
      comp: maiorS ? eixoS : eixoT,
      larg: maiorS ? eixoT : eixoS,
      centro: ponto(sm, tm),
      limites: { x0: mancha.x0 * f, y0: mancha.y0 * f, x1: (mancha.x1 + 1) * f, y1: (mancha.y1 + 1) * f },
      naBorda: mancha.naBorda,
      mascara: { w, h, f, dados: mascara, tapete },
    };
  }

  // ---------- a grade do tapete ----------

  // Imagem "só das linhas": claridade menos a média em volta, com a posta (e a mesa, se aparecer) apagada e os exageros cortados.
  function realce(img, produto) {
    const w = img.w, h = img.h, n = w * h;
    const g = luminancia(img), media = caixa(g, w, h, 4), hp = new Float32Array(n);
    const livre = new Uint8Array(n).fill(1);
    if (produto && produto.mascara) {
      // A máscara da posta, engordada, não entra na conta (a borda e a textura dela confundiriam a grade).
      const mk = produto.mascara, gorda = morfologia(mk.dados, mk.w, mk.h, 4, true);
      const tapete = mk.tapete ? morfologia(mk.tapete, mk.w, mk.h, 3, false) : null;
      for (let y = 0; y < h; y++) {
        const yy = Math.min(mk.h - 1, Math.floor(y / mk.f));
        for (let x = 0; x < w; x++) {
          const k = yy * mk.w + Math.min(mk.w - 1, Math.floor(x / mk.f));
          if (gorda[k] || (tapete && !tapete[k])) livre[y * w + x] = 0;
        }
      }
    }
    let somaAbs = 0, cont = 0;
    for (let i = 0; i < n; i++) { hp[i] = g[i] - media[i]; if (livre[i]) { somaAbs += Math.abs(hp[i]); cont++; } }
    const teto = 6 * (somaAbs / Math.max(1, cont)) || 1;
    for (let i = 0; i < n; i++) hp[i] = livre[i] ? Math.max(-teto, Math.min(teto, hp[i])) : 0;
    return { w, h, g, hp, livre };
  }

  // Direção das linhas, de −45° a 45°: cada borda vota com o ângulo multiplicado por 4, o que junta as duas famílias de linhas (perpendiculares) num voto só.
  function direcaoDasLinhas(r) {
    const { w, h, g, livre } = r;
    const grad = (x, y, saida) => {
      const i = y * w + x;
      saida[0] = 3 * (g[i - w + 1] - g[i - w - 1]) + 10 * (g[i + 1] - g[i - 1]) + 3 * (g[i + w + 1] - g[i + w - 1]);
      saida[1] = 3 * (g[i + w - 1] - g[i - w - 1]) + 10 * (g[i + w] - g[i - w]) + 3 * (g[i + w + 1] - g[i - w + 1]);
    };
    const v = [0, 0];
    let somaMag = 0, cont = 0;
    for (let y = 1; y < h - 1; y += 2) for (let x = 1; x < w - 1; x += 2) { if (!livre[y * w + x]) continue; grad(x, y, v); somaMag += Math.hypot(v[0], v[1]); cont++; }
    const piso = somaMag / Math.max(1, cont), teto = piso * 6;
    let C = 0, S = 0, total = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        if (!livre[y * w + x]) continue;
        grad(x, y, v);
        const m2 = v[0] * v[0] + v[1] * v[1], mag = Math.sqrt(m2);
        if (mag < piso) continue;
        const c2 = (v[0] * v[0] - v[1] * v[1]) / m2, s2 = 2 * v[0] * v[1] / m2, peso = Math.min(mag, teto);
        C += peso * (c2 * c2 - s2 * s2); S += peso * 2 * c2 * s2; total += peso;
      }
    }
    return { angulo: Math.atan2(S, C) / 4, coerencia: total ? Math.hypot(C, S) / total : 0 };
  }

  /*
   * Perfis das linhas em blocos: em cada bloco da imagem, soma os pixels ao longo de uma direção
   * (as linhas alinhadas viram picos) e calcula a autocorrelação do perfil. Trabalhar em blocos
   * tolera a foto em que as linhas não ficam paralelas nem igualmente espaçadas (câmera inclinada).
   * Devolve um item por bloco e família de linhas: { d, cx, cy, F } com F[0] = 1.
   * d = 0: linhas deitadas (ao longo de u), d = 1: linhas em pé (ao longo de v).
   */
  function perfis(r, angulo) {
    const { w, h, hp, livre } = r, cos = Math.cos(angulo), sin = Math.sin(angulo);
    const normais = [[-sin, cos], [cos, sin]];
    const bins = Math.ceil(BLOCO * 1.5) + 4, meio = bins / 2;
    const P = new Float32Array(bins), Cn = new Float32Array(bins), perfil = new Float32Array(bins), valido = new Uint8Array(bins);
    const blocos = [];
    for (let by = 0; by < h; by += BLOCO) {
      for (let bx = 0; bx < w; bx += BLOCO) {
        const fx = Math.min(w, bx + BLOCO), fy = Math.min(h, by + BLOCO);
        if (fx - bx < BLOCO / 3 || fy - by < BLOCO / 3) continue;
        const cx = (bx + fx) / 2, cy = (by + fy) / 2;
        for (let d = 0; d < 2; d++) {
          const nx = normais[d][0], ny = normais[d][1];
          P.fill(0); Cn.fill(0);
          for (let y = by; y < fy; y++) {
            for (let x = bx; x < fx; x++) {
              const i = y * w + x;
              if (!livre[i]) continue;
              const s = (x - cx) * nx + (y - cy) * ny + meio, k = Math.floor(s), fr = s - k;
              P[k] += hp[i] * (1 - fr); Cn[k] += 1 - fr;
              P[k + 1] += hp[i] * fr; Cn[k + 1] += fr;
            }
          }
          let soma = 0, nv = 0;
          for (let k = 0; k < bins; k++) { valido[k] = Cn[k] >= BLOCO * 0.25 ? 1 : 0; if (valido[k]) { perfil[k] = P[k] / Cn[k]; soma += perfil[k]; nv++; } }
          if (nv < ATRASO_MAX * 0.75) continue;
          const md = soma / nv;
          for (let k = 0; k < bins; k++) if (valido[k]) perfil[k] -= md;
          const num = new Float64Array(ATRASO_MAX + 1), den = new Float64Array(ATRASO_MAX + 1);
          for (let t = 0; t <= ATRASO_MAX; t++) {
            let sm = 0, c = 0;
            for (let k = 0; k + t < bins; k++) if (valido[k] && valido[k + t]) { sm += perfil[k] * perfil[k + t]; c++; }
            num[t] = sm; den[t] = c;
          }
          if (num[0] > 0) blocos.push({ d, cx, cy, num, den });
        }
      }
    }
    return blocos;
  }

  // Autocorrelação média de um conjunto de blocos, com F[0] = 1.
  function juntar(blocos) {
    const num = new Float64Array(ATRASO_MAX + 1), den = new Float64Array(ATRASO_MAX + 1), F = new Float64Array(ATRASO_MAX + 1);
    for (const b of blocos) for (let t = 0; t <= ATRASO_MAX; t++) { num[t] += b.num[t]; den[t] += b.den[t]; }
    const zero = den[0] ? num[0] / den[0] : 0;
    if (zero > 0) for (let t = 0; t <= ATRASO_MAX; t++) F[t] = den[t] ? num[t] / den[t] / zero : 0;
    return F;
  }

  // Nota de um período candidato: a autocorrelação nos múltiplos dele (onde linha encontra linha) menos
  // nos meios (onde não encontra). Os primeiros múltiplos pesam mais: com a câmera inclinada os de longe borram.
  // O desconto dos meios não passa de zero para baixo, senão a metade do período certo levaria vantagem
  // (o realce deixa um vale de cada lado de cada linha).
  function notaPeriodo(F, p) {
    const dentes = Math.min(4, Math.floor(ATRASO_MAX / p));
    if (dentes < 2) return -1;
    const em = (t) => { const k = Math.floor(t), fr = t - k; return k + 1 <= ATRASO_MAX ? F[k] * (1 - fr) + F[k + 1] * fr : F[ATRASO_MAX]; };
    let cheios = 0, vaos = 0, pesos = 0;
    for (let k = 1; k <= dentes; k++) { cheios += em(k * p) / k; vaos += em((k - 0.5) * p) / k; pesos += 1 / k; }
    return cheios / pesos - Math.max(0, vaos / pesos);
  }

  // Melhor período entre `de` e `ate`: o menor dos picos que chegam perto da nota mais alta
  // (o triplo do período certo tira a mesma nota; a metade dele tira bem menos).
  // Só vale pico de verdade: a nota subindo até a beirada da faixa procurada não é um período achado.
  function melhorPeriodo(nota, de, ate) {
    const passo = 0.05, lista = [];
    for (let p = de - passo; p <= ate + passo + 1e-9; p += passo) lista.push({ p, s: nota(p) });
    const picos = [];
    for (let i = 1; i < lista.length - 1; i++) if (lista[i].s > 0 && lista[i].s >= lista[i - 1].s && lista[i].s > lista[i + 1].s) picos.push(lista[i]);
    if (!picos.length) return null;
    const maior = Math.max.apply(null, picos.map((c) => c.s));
    return picos.find((c) => c.s >= maior * 0.8);
  }

  function mediana(v) {
    const o = v.slice().sort((a, b) => a - b);
    return o.length ? (o[Math.floor((o.length - 1) / 2)] + o[Math.ceil((o.length - 1) / 2)]) / 2 : null;
  }

  /*
   * detectarGrade(img, produto, opcoes) → null ou
   *   { angulo, periodo, periodoU, periodoV, confianca, inclinada, variacao, realce }
   * angulo: direção de uma família de linhas (a mais deitada), em radianos; periodo: pixels entre linhas vizinhas.
   * periodoU: distância entre as linhas em pé, medida ao longo das deitadas; periodoV: o contrário.
   * opcoes.periodoEsperado: período da foto anterior, para desempatar quando o tapete tem linhas a mais de um espaçamento.
   */
  function detectarGrade(img, produto, opcoes) {
    if (img.w < BLOCO || img.h < BLOCO) return null;
    const r = realce(img, produto);
    let angulo = direcaoDasLinhas(r).angulo;
    if (angulo > Math.PI / 4) angulo -= Math.PI / 2; else if (angulo <= -Math.PI / 4) angulo += Math.PI / 2;

    const blocos = perfis(r, angulo);
    if (!blocos.length) return null;
    const F = [0, 1].map((d) => juntar(blocos.filter((b) => b.d === d)));
    // Altura típica dos perfis, em níveis de cinza (0 a 255): linhas de tapete dão vários níveis; ruído e
    // quadriculado de compressão da foto, uma fração de nível.
    const altura = [0, 1].map((d) => { let nu = 0, de = 0; for (const b of blocos) if (b.d === d) { nu += b.num[0]; de += b.den[0]; } return de ? Math.sqrt(nu / de) : 0; });
    const juntas = (p) => notaPeriodo(F[0], p) + notaPeriodo(F[1], p);
    let achado = melhorPeriodo(juntas, 4.5, ATRASO_MAX / 2);
    if (!achado) return null;
    const esperado = opcoes && opcoes.periodoEsperado;
    if (esperado && (achado.p < esperado * 0.75 || achado.p > esperado * 1.33)) {
      const perto = melhorPeriodo(juntas, Math.max(4.5, esperado * 0.75), Math.min(ATRASO_MAX / 2, esperado * 1.33));
      if (perto && perto.s >= achado.s * 0.75) achado = perto; // só troca se o esperado for quase tão bom quanto o achado
    }
    const notas = [0, 1].map((d) => { const c = melhorPeriodo((p) => notaPeriodo(F[d], p), achado.p * 0.93, achado.p * 1.07); return c ? c.s : 0; });
    const confianca = Math.max(notas[0], notas[1]);
    if (confianca < CONFIANCA_MINIMA) return null;
    const forca = Math.max(altura[0] * Math.sqrt(Math.max(0, notas[0])), altura[1] * Math.sqrt(Math.max(0, notas[1])));
    if (forca < FORCA_MINIMA) return null;

    // Período de cada bloco, em volta do achado: a mediana vale para a foto, e a diferença entre os blocos mostra a inclinação da câmera.
    const locais = [[], []];
    for (const b of blocos) {
      const Fb = juntar([b]), c = melhorPeriodo((p) => notaPeriodo(Fb, p), achado.p * 0.86, achado.p * 1.14);
      if (c && c.s >= 0.3) locais[b.d].push(c.p);
    }
    const pV = locais[0].length >= 2 ? mediana(locais[0]) : null, pU = locais[1].length >= 2 ? mediana(locais[1]) : null;
    const todos = locais[0].concat(locais[1]).sort((a, b) => a - b);
    const variacao = todos.length >= 6 ? (todos[Math.floor(todos.length * 0.9)] - todos[Math.floor(todos.length * 0.1)]) / achado.p : 0;
    const periodoU = pU || pV || achado.p, periodoV = pV || pU || achado.p;
    return {
      angulo, periodo: (periodoU + periodoV) / 2, periodoU, periodoV, confianca, forca, variacao,
      // Quadros maiores num canto da foto que no outro: a foto foi tirada de lado, não de cima.
      inclinada: variacao > INCLINACAO,
      realce: r,
    };
  }

  // ---------- a régua ----------

  // Encaixa um segmento de `celulas` quadros numa linha do tapete perto de `centro`:
  // primeiro acha a linha (posição e inclinação), depois os cruzamentos ao longo dela.
  function encaixar(r, centro, angulo, periodo, celulas) {
    const { w, h, hp } = r, comp = celulas * periodo;
    let melhor = null;
    for (let ka = -8; ka <= 8; ka++) {
      const a = angulo + ka * 0.25 * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
      for (let o = -0.6 * periodo; o <= 0.6 * periodo; o += 0.5) {
        const px = centro.x - uy * o, py = centro.y + ux * o;
        let s = 0, c = 0;
        for (let t = -comp / 2; t <= comp / 2; t += 1) { s += amostrar(hp, w, h, px + ux * t, py + uy * t); c++; }
        const m = s / c;
        if (!melhor || Math.abs(m) > Math.abs(melhor.m)) melhor = { m, a, px, py, ux, uy };
      }
    }
    if (!melhor || !melhor.m) return null;
    const sinal = melhor.m > 0 ? 1 : -1, { ux, uy, px, py } = melhor;
    // Perfil ao longo da linha, numa faixa em volta dela: as linhas que cruzam viram picos.
    const de = -comp / 2 - periodo, n = Math.ceil((comp + 2 * periodo) / 0.5) + 1, q = new Float32Array(n), meia = 0.35 * periodo;
    for (let k = 0; k < n; k++) {
      const t = de + k * 0.5;
      let s = 0, c = 0;
      for (let b = -meia; b <= meia; b += 1) { s += amostrar(hp, w, h, px + ux * t - uy * b, py + uy * t + ux * b); c++; }
      q[k] = sinal * s / c;
    }
    const em = (t) => { const k = (t - de) / 0.5, k0 = Math.floor(k), fr = k - k0; return k0 >= 0 && k0 + 1 < n ? q[k0] * (1 - fr) + q[k0 + 1] * fr : 0; };
    let pente = null;
    for (let p = periodo * 0.9; p <= periodo * 1.1; p += 0.02) {
      for (let s0 = -comp / 2 - p / 2; s0 <= -comp / 2 + p / 2; s0 += 0.25) {
        let dentes = 0, vaos = 0;
        for (let k = 0; k <= celulas; k++) dentes += em(s0 + k * p);
        for (let k = 0; k < celulas; k++) vaos += em(s0 + (k + 0.5) * p);
        const nota = dentes / (celulas + 1) - vaos / celulas;
        if (!pente || nota > pente.nota) pente = { nota, p, s0, dentes: dentes / (celulas + 1) };
      }
    }
    // Contraste do pente contra a força da própria linha em que a régua deitou.
    const contraste = pente ? pente.nota / Math.abs(melhor.m) : 0;
    if (!pente || contraste < 0.25) return null;
    const fim = pente.s0 + celulas * pente.p;
    return {
      a: { x: px + ux * pente.s0, y: py + uy * pente.s0 },
      b: { x: px + ux * fim, y: py + uy * fim },
      celulas, contraste,
    };
  }

  /*
   * colocarRegua(img, grade, produto) → { a, b, celulas, encaixada }
   * A régua fica deitada, logo abaixo da posta (ou acima, ou junto à borda da foto), sem passar por cima dela.
   */
  function colocarRegua(img, grade, produto) {
    const w = img.w, h = img.h, p = grade.periodoU, sin = Math.abs(Math.sin(grade.angulo));
    const lim = produto ? produto.limites : { x0: w * 0.3, y0: h * 0.35, x1: w * 0.7, y1: h * 0.65 };
    const cxProduto = (lim.x0 + lim.x1) / 2;
    let reserva = null;
    // Dez quadros é o que se confere mais fácil no olho; vinte só quando os quadros saem miúdos na foto.
    for (const celulas of (10 * p < w * 0.16 ? [20] : []).concat(CELULAS)) {
      const comp = celulas * p;
      if (comp > w * 0.62 && celulas > 1) continue;
      const sobe = comp * sin / 2 + 1.2 * grade.periodoV; // quanto a régua inclinada ocupa para cima e para baixo do centro
      const cx = Math.min(w - comp / 2 - p, Math.max(comp / 2 + p, cxProduto));
      const lugares = [lim.y1 + sobe, lim.y0 - sobe, h - sobe - 2, sobe + 2].filter((y) => y - sobe >= 0 && y + sobe <= h - 1);
      for (const y of lugares) {
        const cruza = y + sobe > lim.y0 && y - sobe < lim.y1 && cx + comp / 2 > lim.x0 && cx - comp / 2 < lim.x1;
        if (cruza) continue;
        const e = encaixar(grade.realce, { x: cx, y }, grade.angulo, p, celulas);
        if (e) return { a: e.a, b: e.b, celulas, encaixada: true };
        if (!reserva) {
          const ux = Math.cos(grade.angulo), uy = Math.sin(grade.angulo);
          reserva = { a: { x: cx - ux * comp / 2, y: y - uy * comp / 2 }, b: { x: cx + ux * comp / 2, y: y + uy * comp / 2 }, celulas, encaixada: false };
        }
      }
    }
    return reserva;
  }

  /*
   * analisar(img, opcoes) → { produto, grade, regua }
   * Cada parte vem nula quando não foi achada. `grade` sai sem o campo interno `realce`.
   */
  function analisar(img, opcoes) {
    const produto = detectarProduto(img);
    const grade = detectarGrade(img, produto, opcoes);
    const regua = grade ? colocarRegua(img, grade, produto) : null;
    if (grade) delete grade.realce;
    if (produto) delete produto.mascara;
    return { produto, grade, regua };
  }

  return { luminancia, reduzir, caixa, oklab, otsu, envoltoria, menorRetangulo, detectarProduto, detectarGrade, colocarRegua, analisar };
});
