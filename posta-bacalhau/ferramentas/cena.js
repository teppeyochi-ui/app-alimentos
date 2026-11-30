// Desenha "fotos" de mentira para os testes: um tapete de corte com grade e uma
// posta de tamanho conhecido em cima, vistos por uma câmera que pode estar
// girada, inclinada, perto ou longe. Como o tamanho da posta é conhecido, dá
// para conferir se o app mede certo.
//
//   const { desenhar, png } = require('./ferramentas/cena.js');
//   const foto = desenhar({ pxPorMm: 3, produto: { comp: 180, larg: 70, giro: 12 } });
//   foto → { w, h, dados (RGBA) };  png(foto) → Buffer de um arquivo PNG
'use strict';
const zlib = require('zlib');

const PADRAO = {
  w: 1024, h: 768,
  pxPorMm: 2.4, // escala no centro da foto
  giro: 0, // graus: tapete girado em relação à foto
  inclinacao: 0, // graus: câmera inclinada (0 = bem de cima)
  distancia: 450, // mm da câmera ao tapete (só importa com inclinação)
  semente: 7,
  ruido: 4, // desvio do ruído, em níveis de 0 a 255
  desfoque: 0, // raio do desfoque, em pixels
  luz: 0.12, // quanto a luz varia de um canto ao outro da foto
  tapete: { cor: [38, 110, 84], linha: [222, 232, 214], quadro: 10, espessura: 0.5, forteACada: 5, meio: 0, largura: 0, altura: 0, mesa: [164, 150, 132] },
  produto: { x: 0, y: 0, comp: 170, larg: 75, giro: 0, raio: 9, afunila: 0.12, cor: [233, 222, 196], pele: 0 },
  sombra: { dx: 3, dy: 4, forca: 0.3 },
};

function juntar(base, extra) {
  const o = Object.assign({}, base);
  for (const k in extra || {}) o[k] = extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k]) ? juntar(base[k] || {}, extra[k]) : extra[k];
  return o;
}

// Está dentro da posta? Retângulo de cantos arredondados que afunila numa das pontas. Coordenadas em mm do tapete.
function dentroDaPosta(p, X, Y) {
  if (!p) return false;
  const g = -p.giro * Math.PI / 180, dx = X - p.x, dy = Y - p.y;
  const x = dx * Math.cos(g) - dy * Math.sin(g), y = dx * Math.sin(g) + dy * Math.cos(g);
  const a = p.comp / 2, b = (p.larg / 2) * (1 - p.afunila * (x / a + 1) / 2);
  if (Math.abs(x) > a || Math.abs(y) > b) return false;
  const r = Math.min(p.raio, a, b), qx = Math.abs(x) - (a - r), qy = Math.abs(y) - (b - r);
  return qx <= 0 || qy <= 0 || qx * qx + qy * qy <= r * r;
}

function desenhar(opcoes) {
  const o = juntar(PADRAO, opcoes);
  if (opcoes && opcoes.produto === null) o.produto = null;
  const { w, h } = o, dados = new Uint8ClampedArray(w * h * 4);
  // Gerador mulberry32: um gerador congruente simples deixaria listras periódicas no ruído, que o app tomaria por grade.
  let estado = o.semente >>> 0 || 1;
  const sorteio = () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => { let s = 0; for (let i = 0; i < 4; i++) s += sorteio(); return (s - 2) * 1.732; };

  const giro = -o.giro * Math.PI / 180, cg = Math.cos(giro), sg = Math.sin(giro);
  const inc = o.inclinacao * Math.PI / 180, k = Math.sin(inc) / o.distancia, ci = Math.cos(inc);
  const t = o.tapete, q = t.quadro;
  // Do pixel para o milímetro do tapete (com a perspectiva de uma câmera inclinada para a frente).
  const paraTapete = (px, py) => {
    const x = (px - w / 2) / o.pxPorMm, y = (py - h / 2) / o.pxPorMm, d = 1 - k * y;
    const xp = x / d, yp = y / (d * ci);
    return [xp * cg - yp * sg, xp * sg + yp * cg];
  };
  const SUB = 3, cor = [0, 0, 0];
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SUB; sy++) {
        for (let sx = 0; sx < SUB; sx++) {
          const [X, Y] = paraTapete(px + (sx + 0.5) / SUB, py + (sy + 0.5) / SUB);
          const foraDoTapete = (t.largura && Math.abs(X) > t.largura / 2) || (t.altura && Math.abs(Y) > t.altura / 2);
          if (dentroDaPosta(o.produto, X, Y)) {
            const p = o.produto, fibra = 1 + 0.035 * Math.sin((X * 0.9 + Y * 0.35)) + 0.03 * Math.sin(Y * 0.5 - X * 0.2);
            const base = p.pele && (X - p.x) * Math.cos(p.giro * Math.PI / 180) + (Y - p.y) * Math.sin(p.giro * Math.PI / 180) > p.comp * (0.5 - p.pele) ? [128, 132, 134] : p.cor;
            cor[0] = base[0] * fibra; cor[1] = base[1] * fibra; cor[2] = base[2] * fibra;
          } else if (foraDoTapete) {
            cor[0] = t.mesa[0]; cor[1] = t.mesa[1]; cor[2] = t.mesa[2];
          } else {
            const ix = Math.round(X / q), iy = Math.round(Y / q);
            const dx = Math.abs(X - ix * q), dy = Math.abs(Y - iy * q);
            const ex = t.espessura / 2 * (t.forteACada && ix % t.forteACada === 0 ? 2.2 : 1);
            const ey = t.espessura / 2 * (t.forteACada && iy % t.forteACada === 0 ? 2.2 : 1);
            let linha = dx < ex || dy < ey ? 1 : 0;
            if (!linha && t.meio) {
              // Linhas mais fracas no meio de cada quadro.
              const mx = Math.abs(X - (Math.floor(X / q) + 0.5) * q), my = Math.abs(Y - (Math.floor(Y / q) + 0.5) * q);
              if (mx < t.espessura / 2 || my < t.espessura / 2) linha = t.meio;
            }
            for (let c = 0; c < 3; c++) cor[c] = t.cor[c] + (t.linha[c] - t.cor[c]) * linha;
            if (o.produto && o.sombra.forca && dentroDaPosta(o.produto, X - o.sombra.dx, Y - o.sombra.dy)) {
              for (let c = 0; c < 3; c++) cor[c] *= 1 - o.sombra.forca;
            }
          }
          r += cor[0]; g += cor[1]; b += cor[2];
        }
      }
      const luz = 1 + o.luz * ((px / w - 0.5) + (py / h - 0.5) * 0.6), n = SUB * SUB, i = (py * w + px) * 4;
      dados[i] = r / n * luz + gauss() * o.ruido;
      dados[i + 1] = g / n * luz + gauss() * o.ruido;
      dados[i + 2] = b / n * luz + gauss() * o.ruido;
      dados[i + 3] = 255;
    }
  }
  return o.desfoque ? desfocar({ w, h, dados }, o.desfoque) : { w, h, dados };
}

function desfocar(img, r) {
  const { w, h, dados } = img, saida = new Uint8ClampedArray(dados.length), tmp = new Float32Array(w * h);
  for (let c = 0; c < 3; c++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += dados[(y * w + Math.min(w - 1, Math.max(0, x + k))) * 4 + c];
      tmp[y * w + x] = s / (2 * r + 1);
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
      saida[(y * w + x) * 4 + c] = s / (2 * r + 1);
    }
  }
  for (let i = 3; i < saida.length; i += 4) saida[i] = 255;
  return { w, h, dados: saida };
}

// Arquivo PNG (sem transparência) a partir dos pixels RGBA.
function png(img) {
  const { w, h, dados } = img, linha = w * 3 + 1, bruto = Buffer.alloc(linha * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, j = y * linha + 1 + x * 3;
      bruto[j] = dados[i]; bruto[j + 1] = dados[i + 1]; bruto[j + 2] = dados[i + 2];
    }
  }
  const pedaco = (tipo, corpo) => {
    const b = Buffer.alloc(12 + corpo.length);
    b.writeUInt32BE(corpo.length, 0); b.write(tipo, 4, 'ascii'); corpo.copy(b, 8);
    b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + corpo.length)) >>> 0, 8 + corpo.length);
    return b;
  };
  const cab = Buffer.alloc(13);
  cab.writeUInt32BE(w, 0); cab.writeUInt32BE(h, 4); cab[8] = 8; cab[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pedaco('IHDR', cab), pedaco('IDAT', zlib.deflateSync(bruto, { level: 6 })), pedaco('IEND', Buffer.alloc(0))]);
}

module.exports = { desenhar, desfocar, png, PADRAO };
