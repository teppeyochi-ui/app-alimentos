# Posta de Bacalhau — dimensões e peso pela foto

Aplicativo para registrar dimensões e peso de matéria-prima. Cada posta é
fotografada sobre um tapete milimetrado (base de corte com grade); o app lê a
grade para saber a escala, acha a posta e propõe comprimento e largura. O peso
vem da balança e é digitado em cada foto. No fim sai o relatório estatístico do
lote. Instala no celular e funciona sem internet.

Endereço: https://teppeyochi-ui.github.io/app-alimentos/posta-bacalhau/

![Tela de medição](capturas/2-medicao.png)

## Instalar no celular

| Aparelho | Como |
|---|---|
| Android (Chrome) | Abra o endereço acima, menu **⋮** → **Instalar app**. |
| iPhone (Safari) | Abra o endereço acima, toque em **Compartilhar** e em **Adicionar à Tela de Início**. |
| Computador (Chrome/Edge) | Ícone de instalar na barra de endereço. |

## Como usar

1. **Nova amostragem**: produto, lote e fornecedor. Uma amostragem junta as
   postas de um mesmo lote.
2. **Fotografar posta**: posta no meio do tapete, com a grade aparecendo em
   volta; foto de cima, celular paralelo ao tapete, a uns 50 cm; uma posta por
   foto.
3. **Conferir**: a régua amarela deve cobrir 10 quadros do tapete (100 mm) e as
   linhas **C** (comprimento) e **L** (largura) devem ir de borda a borda da
   posta. Se não, arraste as pontas (uma lupa mostra o ponto exato).
4. **Peso** em gramas (e, se quiser, espessura e observação) → **Salvar e
   fotografar outra**.
5. Aba **Relatório**: indicadores, resumo estatístico, gráficos, postas fora do
   padrão e a tabela das amostras. Sai em **PDF/impressão**, **Excel** e **CSV**.

Também dá para escolher várias fotos da galeria (o app passa por elas uma a
uma) e para lançar uma amostra sem foto, digitando as medidas.

| Aba | O que faz |
|---|---|
| Medir | A amostragem em uso: fotografar, lista das amostras (toque para conferir, corrigir ou excluir). |
| Relatório | O relatório estatístico da amostragem em uso e as exportações. |
| Amostragens | Todos os lotes já medidos: abrir, ver o relatório, editar, excluir. |
| Ajustes | Tamanho do quadro do tapete, dicas de foto, instalação, backup. |

### O tapete

O app supõe quadros de **10 mm**. Se no seu tapete a régua amarela cobrir outra
distância (por exemplo, 50 mm), corrija o campo **Régua (mm)** na tela de
medição: o app pergunta se cada quadro mede 5 mm e passa a usar esse tamanho.
O valor também fica em **Ajustes → Tapete**.

Quando o app não acha a grade ou a posta, ele avisa e só deixa salvar depois que
a pessoa ajusta as linhas à mão. Sem grade, ele repete a régua da foto anterior
e pede para conferir.

### O relatório

![Relatório](capturas/3-relatorio.png)

- **Resumo estatístico** de comprimento, largura, espessura (se informada) e
  peso: média, mediana, desvio padrão, coeficiente de variação, mínimo, máximo,
  quartis, amplitude e intervalo de confiança de 95% da média.
- **Distribuição** de cada grandeza (histograma) e **peso × cada dimensão**, com
  a reta de tendência e a correlação. Aparecem com 3 amostras ou mais.
- **Fora do padrão**: postas com algum valor abaixo do 1º quartil ou acima do
  3º por mais de 2,2 vezes a distância entre os dois (com 4 amostras ou mais).

## Precisão

- Nas fotos de teste (tamanho conhecido, tiradas de cima), o erro da medida
  automática fica em torno de 1%, ou cerca de 1 a 2 mm.
- A medida vale para o que a foto mostra vista de cima. A parte de cima de uma
  posta alta fica mais perto da câmera e sai maior que o real: numa posta de
  4 cm fotografada a 50 cm, perto de 8%. Fotografar de mais longe diminui o
  efeito; o app **não** corrige isso.
- Foto inclinada distorce. O app avisa quando os quadros saem bem maiores num
  canto da foto que no outro.
- Linha grossa do tapete encostada na borda da posta pode entrar na medida
  (até a espessura da linha). Vale conferir a moldura tracejada.
- A leitura automática foi testada só com fotos desenhadas por programa
  (`ferramentas/cena.js`), não com fotos reais de tapete e pescado.

## Dados e backup

- Amostragens, amostras e fotos ficam **só no aparelho** (IndexedDB do
  navegador). Nada é enviado para fora.
- **Ajustes → Backup** baixa um arquivo com as amostragens, medidas, pesos e
  miniaturas. As fotos inteiras não vão no backup.

## Arquivos

| Arquivo | Conteúdo |
|---|---|
| `index.html`, `styles.css`, `app.js` | Interface. |
| `core.js` | Núcleo: amostragens, conta das medidas, estatística, relatório, CSV, backup. |
| `visao.js` | Leitura da foto: contorno da posta, grade do tapete e régua. |
| `medidor.js` | A foto com as linhas arrastáveis e a lupa. |
| `graficos.js` | Histograma e dispersão em SVG. |
| `planilha.js` | Gerador do arquivo .xlsx. |
| `banco.js` | Armazenamento no aparelho (IndexedDB). |
| `sw.js`, `manifest.webmanifest`, `icones/` | Instalação como app e uso sem internet (mude `VERSION` em `sw.js` e `VERSAO` em `app.js` a cada atualização). |
| `teste-nucleo.js` | Testes do núcleo, da planilha e da leitura da foto: `node teste-nucleo.js`. |
| `teste-interface.js` | Testes da interface no Chromium: `node teste-interface.js` (`--capturas` regrava `capturas/`). |
| `ferramentas/` | Ícone, gerador dos PNG e o desenhador das fotos de teste. |

Um arquivo novo do app precisa entrar em três lugares: na página
(`index.html`), no cache (`APP_SHELL` em `sw.js`) e na cópia do workflow
(`.github/workflows/pages-classificador.yml`). O teste da interface confere os três.

Para rodar localmente: `python3 -m http.server` dentro desta pasta e abrir
`http://localhost:8000`.
