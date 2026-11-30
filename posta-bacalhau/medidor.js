/*
 * medidor.js — A foto com as três linhas de medida por cima, num canvas:
 *   régua (amarela)       dois pontos sobre uma distância conhecida do tapete
 *   comprimento (rosa, C) de uma ponta à outra da posta
 *   largura (azul, L)     de um lado ao outro da posta
 * A pessoa arrasta as pontas (ou o meio, para levar a linha inteira). Enquanto
 * arrasta, uma lupa mostra o ponto exato, que o dedo esconde.
 *
 * As linhas ficam em pixels da imagem; este arquivo só cuida do desenho e do
 * toque. Quem faz a conta em milímetros é o núcleo (core.js).
 *
 *   const m = Medidor.criar(canvas, { aoMudar(nomeDaLinha) {} });
 *   m.definir({ imagem, w, h, linhas: { escala, comp, larg }, mm, celulas, caixa });
 *   m.ler() → { escala: { a, b }, comp: { a, b }, larg: { a, b } }
 */
(function (raiz) {
  'use strict';

  // Cores vivas que aparecem tanto sobre o tapete quanto sobre o peixe; cada linha leva também o rótulo escrito.
  const CORES = { escala: '#ffd60a', comp: '#ff5fa8', larg: '#4fdcff' };
  const SIGLA = { escala: '', comp: 'C ', larg: 'L ' };
  const ORDEM = ['escala', 'larg', 'comp'];
  const ALCANCE = 30; // px de tela em volta de uma ponta que ainda pegam nela
  const LUPA = 56, AUMENTO = 3;

  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const copia = (l) => ({ a: { x: l.a.x, y: l.a.y }, b: { x: l.b.x, y: l.b.y } });
  // As medidas saem em milímetros inteiros (a foto não dá mais que isso); a régua, como foi digitada.
  const mmTexto = (v, exato) => (exato ? Math.round(v * 100) / 100 : Math.round(v)).toLocaleString('pt-BR') + ' mm';

  function criar(tela, opcoes) {
    const ctx = tela.getContext('2d');
    const o = opcoes || {};
    let E = null; // { imagem, w, h, linhas, mm, celulas, caixa }
    let vista = { k: 1, x: 0, y: 0, largura: 0, altura: 0 };
    let pego = null; // { linha, ponta: 'a' | 'b' | 'meio', dx, dy, px, py }

    const paraTela = (p) => ({ x: vista.x + p.x * vista.k, y: vista.y + p.y * vista.k });
    const paraImagem = (x, y) => ({ x: (x - vista.x) / vista.k, y: (y - vista.y) / vista.k });
    const dentro = (p) => ({ x: Math.min(E.w, Math.max(0, p.x)), y: Math.min(E.h, Math.max(0, p.y)) });

    // Ajusta o canvas ao espaço que ele ocupa na tela e encaixa a foto inteira nele.
    function ajustar() {
      const r = tela.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      vista.largura = Math.max(1, r.width); vista.altura = Math.max(1, r.height);
      const lw = Math.round(vista.largura * dpr), lh = Math.round(vista.altura * dpr);
      if (tela.width !== lw || tela.height !== lh) { tela.width = lw; tela.height = lh; }
      if (E) {
        vista.k = Math.min(vista.largura / E.w, vista.altura / E.h);
        vista.x = (vista.largura - E.w * vista.k) / 2;
        vista.y = (vista.altura - E.h * vista.k) / 2;
      }
      desenhar();
    }

    function pxPorMm() {
      const px = dist(E.linhas.escala.a, E.linhas.escala.b);
      return E.mm > 0 && px > 0 ? px / E.mm : null;
    }

    function tracar(a, b, cor, largura) {
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = largura + 3; ctx.stroke();
      ctx.strokeStyle = cor; ctx.lineWidth = largura; ctx.stroke();
    }

    function ponta(p, cor, ativa) {
      const r = ativa ? 14 : 11;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 5.5; ctx.stroke();
      ctx.strokeStyle = cor; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2); ctx.fillStyle = cor; ctx.fill();
    }

    // Etiqueta com o valor. A da régua fica ao lado do meio dela; as de C e L ficam além de uma das pontas,
    // para não taparem a posta nem uma à outra (as duas linhas se cruzam no meio).
    function etiqueta(a, b, texto, cor, naPonta) {
      const c = dist(a, b) || 1, ux = (b.x - a.x) / c, uy = (b.y - a.y) / c;
      ctx.font = '600 13px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      const w = ctx.measureText(texto).width + 26, h = 24;
      const cabe = (p) => p.x - w / 2 >= 4 && p.x + w / 2 <= vista.largura - 4 && p.y - h / 2 >= 4 && p.y + h / 2 <= vista.altura - 4;
      let centro;
      if (naPonta) {
        const folga = 20 + Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2;
        const depoisDeB = { x: b.x + ux * folga, y: b.y + uy * folga }, antesDeA = { x: a.x - ux * folga, y: a.y - uy * folga };
        centro = cabe(depoisDeB) || !cabe(antesDeA) ? depoisDeB : antesDeA;
      } else {
        // Para o lado de fora da foto (longe do centro), onde costuma estar só o tapete.
        let nx = -uy, ny = ux;
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if ((mx - vista.largura / 2) * nx + (my - vista.altura / 2) * ny < 0) { nx = -nx; ny = -ny; }
        centro = { x: mx + nx * 24, y: my + ny * 24 };
        if (!cabe(centro)) centro = { x: mx - nx * 24, y: my - ny * 24 };
      }
      const x = Math.max(4, Math.min(vista.largura - w - 4, centro.x - w / 2)), y = Math.max(4, Math.min(vista.altura - h - 4, centro.y - h / 2));
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, y, w, h, 12); else ctx.rect(x, y, w, h);
      ctx.fillStyle = 'rgba(12,16,20,.82)'; ctx.fill();
      ctx.beginPath(); ctx.arc(x + 12, y + h / 2, 4, 0, Math.PI * 2); ctx.fillStyle = cor; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillText(texto, x + 20, y + h / 2 + 0.5);
    }

    function desenharLinhas(converter, grosso) {
      const ppm = pxPorMm();
      if (E.caixa) {
        ctx.beginPath();
        E.caixa.forEach((p, i) => { const q = converter(p); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
        ctx.closePath();
        ctx.setLineDash([6, 5]); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.stroke();
        ctx.lineDashOffset = 5.5; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.stroke();
        ctx.setLineDash([]); ctx.lineDashOffset = 0;
      }
      for (const nome of ORDEM) {
        const l = E.linhas[nome], a = converter(l.a), b = converter(l.b), cor = CORES[nome];
        tracar(a, b, cor, grosso);
        if (nome === 'escala' && E.celulas > 1 && E.celulas <= 50) {
          // Risquinhos da régua: um por quadro do tapete, para conferir no olho se batem com as linhas dele.
          const c = dist(a, b) || 1, nx = -(b.y - a.y) / c, ny = (b.x - a.x) / c;
          for (let i = 0; i <= E.celulas; i++) {
            const t = i / E.celulas, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, m = i % 5 === 0 ? 8 : 5;
            tracar({ x: x - nx * m, y: y - ny * m }, { x: x + nx * m, y: y + ny * m }, cor, 1.5);
          }
        }
      }
      return ppm;
    }

    function desenhar() {
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vista.largura, vista.altura);
      if (!E) return;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(E.imagem, vista.x, vista.y, E.w * vista.k, E.h * vista.k);
      const ppm = desenharLinhas(paraTela, 2.5);
      for (const nome of ORDEM) {
        const l = E.linhas[nome];
        ponta(paraTela(l.a), CORES[nome], pego && pego.linha === nome && pego.ponta !== 'b');
        ponta(paraTela(l.b), CORES[nome], pego && pego.linha === nome && pego.ponta !== 'a');
      }
      for (const nome of ORDEM) {
        const l = E.linhas[nome];
        const valor = nome === 'escala' ? E.mm : ppm ? dist(l.a, l.b) / ppm : null;
        if (valor > 0) etiqueta(paraTela(l.a), paraTela(l.b), SIGLA[nome] + mmTexto(valor, nome === 'escala'), CORES[nome], nome !== 'escala');
      }
      if (pego && pego.ponta !== 'meio') lupa();
    }

    // Lupa: o entorno do ponto arrastado, ampliado, no canto da foto oposto ao dedo.
    function lupa() {
      const p = E.linhas[pego.linha][pego.ponta];
      const naEsquerda = pego.px < vista.largura / 2, emCima = pego.py < LUPA * 2 + 40;
      const cx = naEsquerda && emCima ? vista.largura - LUPA - 12 : LUPA + 12, cy = LUPA + 12, z = vista.k * AUMENTO;
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, LUPA, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#000'; ctx.fillRect(cx - LUPA, cy - LUPA, LUPA * 2, LUPA * 2);
      ctx.drawImage(E.imagem, cx - p.x * z, cy - p.y * z, E.w * z, E.h * z);
      desenharLinhas((q) => ({ x: cx + (q.x - p.x) * z, y: cy + (q.y - p.y) * z }), 2);
      // Mira no centro: é onde a ponta está de verdade.
      ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(cx - 12, cy); ctx.lineTo(cx - 4, cy); ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 12, cy);
      ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy - 4); ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 12); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.restore();
      ctx.beginPath(); ctx.arc(cx, cy, LUPA, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = CORES[pego.linha]; ctx.lineWidth = 2.5; ctx.stroke();
    }

    // O que está debaixo do dedo: primeiro as pontas (a mais próxima), depois o corpo de uma linha.
    function achar(x, y) {
      let melhor = null, d0 = ALCANCE;
      for (const nome of ORDEM) {
        for (const p of ['a', 'b']) {
          const t = paraTela(E.linhas[nome][p]), d = Math.hypot(t.x - x, t.y - y);
          if (d < d0) { d0 = d; melhor = { linha: nome, ponta: p }; }
        }
      }
      if (melhor) return melhor;
      d0 = 18;
      for (const nome of ORDEM) {
        const a = paraTela(E.linhas[nome].a), b = paraTela(E.linhas[nome].b), c2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / c2));
        const d = Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - y);
        if (d < d0) { d0 = d; melhor = { linha: nome, ponta: 'meio' }; }
      }
      return melhor;
    }

    function posicao(ev) {
      const r = tela.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    }

    function aoApertar(ev) {
      if (!E || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
      const p = posicao(ev), alvo = achar(p.x, p.y);
      if (!alvo) return;
      ev.preventDefault();
      const l = E.linhas[alvo.linha], im = paraImagem(p.x, p.y);
      const ref = alvo.ponta === 'meio' ? l.a : l[alvo.ponta];
      pego = Object.assign(alvo, { dx: ref.x - im.x, dy: ref.y - im.y, px: p.x, py: p.y, id: ev.pointerId, moveu: false });
      try { tela.setPointerCapture(ev.pointerId); } catch (e) { /* navegador sem captura: segue pelo movimento normal */ }
      desenhar();
    }

    function aoMover(ev) {
      if (!pego || ev.pointerId !== pego.id) {
        if (E && ev.pointerType === 'mouse') tela.style.cursor = achar(posicao(ev).x, posicao(ev).y) ? 'grab' : '';
        return;
      }
      ev.preventDefault();
      const p = posicao(ev), im = paraImagem(p.x, p.y), l = E.linhas[pego.linha];
      pego.px = p.x; pego.py = p.y;
      if (pego.ponta === 'meio') {
        // Leva a linha inteira, sem deixar nenhuma ponta sair da foto.
        let dx = im.x + pego.dx - l.a.x, dy = im.y + pego.dy - l.a.y;
        dx = Math.max(-Math.min(l.a.x, l.b.x), Math.min(E.w - Math.max(l.a.x, l.b.x), dx));
        dy = Math.max(-Math.min(l.a.y, l.b.y), Math.min(E.h - Math.max(l.a.y, l.b.y), dy));
        l.a.x += dx; l.a.y += dy; l.b.x += dx; l.b.y += dy;
      } else {
        l[pego.ponta] = dentro({ x: im.x + pego.dx, y: im.y + pego.dy });
      }
      if (!pego.moveu) { pego.moveu = true; if (pego.linha !== 'escala') E.caixa = null; } // a moldura automática deixa de valer
      desenhar();
      if (o.aoMudar) o.aoMudar(pego.linha);
    }

    function aoSoltar(ev) {
      if (!pego || ev.pointerId !== pego.id) return;
      pego = null;
      desenhar();
    }

    tela.addEventListener('pointerdown', aoApertar);
    tela.addEventListener('pointermove', aoMover);
    tela.addEventListener('pointerup', aoSoltar);
    tela.addEventListener('pointercancel', aoSoltar);
    const observador = typeof ResizeObserver === 'function' ? new ResizeObserver(ajustar) : null;
    if (observador) observador.observe(tela); else window.addEventListener('resize', ajustar);

    return {
      definir(estado) {
        E = { imagem: estado.imagem, w: estado.w, h: estado.h, mm: estado.mm, celulas: estado.celulas || 0, caixa: estado.caixa || null,
          linhas: { escala: copia(estado.linhas.escala), comp: copia(estado.linhas.comp), larg: copia(estado.linhas.larg) } };
        pego = null;
        ajustar();
      },
      // Tira a foto da tela (enquanto a próxima é aberta).
      limpar() { E = null; pego = null; desenhar(); },
      // Muda o tamanho real da régua (o campo "mm") e, se vier, o número de risquinhos.
      regua(mm, celulas) { if (!E) return; E.mm = mm; if (celulas != null) E.celulas = celulas; desenhar(); },
      ler() { return E ? { escala: copia(E.linhas.escala), comp: copia(E.linhas.comp), larg: copia(E.linhas.larg) } : null; },
      // Onde cada ponta está na tela (para os testes arrastarem).
      pontosNaTela() {
        const r = tela.getBoundingClientRect(), saida = {};
        for (const nome of ORDEM) saida[nome] = { a: paraTela(E.linhas[nome].a), b: paraTela(E.linhas[nome].b) };
        for (const nome of ORDEM) for (const p of ['a', 'b']) { saida[nome][p].x += r.left; saida[nome][p].y += r.top; }
        return saida;
      },
      redesenhar: ajustar,
      destruir() {
        tela.removeEventListener('pointerdown', aoApertar); tela.removeEventListener('pointermove', aoMover);
        tela.removeEventListener('pointerup', aoSoltar); tela.removeEventListener('pointercancel', aoSoltar);
        if (observador) observador.disconnect(); else window.removeEventListener('resize', ajustar);
        E = null;
      },
    };
  }

  raiz.Medidor = { criar, CORES };
})(window);
