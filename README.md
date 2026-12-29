# Busão FSA

[![CI](https://github.com/DaviMGDev/busao-fsa/actions/workflows/ci.yml/badge.svg)](https://github.com/DaviMGDev/busao-fsa/actions/workflows/ci.yml)
[![Deploy on Vercel](https://img.shields.io/badge/Vercel-busao--fsa.vercel.app-047857?logo=vercel)](https://busao-fsa.vercel.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-047857.svg)](LICENSE)

Aplicação web progressiva (PWA) para acompanhar o transporte coletivo de **Feira de Santana (BA)** em tempo real — com mapa vetorial customizado (**MapLibre GL JS + OpenFreeMap**), planejador de rotas com baldeação (**caminhada real via OSRM + busca Photon + grafo do SIU Mobile**), quadro de horários e modo claro/escuro nativo.

> **Acesse ao vivo:** [https://busao-fsa.vercel.app](https://busao-fsa.vercel.app)

---

## Capturas de tela

### Desktop — Modo Claro (Planejador de Rotas: Tomba → UEFS)
![Busão FSA Desktop Light Mode — Planejador de Rotas](docs/screenshots/desktop-light.png)

### Desktop — Modo Escuro (Linha 003 com 49 paradas verificadas)
![Busão FSA Desktop Dark Mode — Linha 003](docs/screenshots/desktop-dark.png)

### Mobile Web (`390×844` — Bottom sheet + 4 abas + Terminal Central → Boulevard)
<p align="center">
  <img src="docs/screenshots/mobile-light.png" alt="Busão FSA Mobile 390x844 — Rota Direta" width="320" />
</p>

---

## Funcionalidades

- **Mapa vetorial sob medida (`MapLibre GL JS + OpenFreeMap`)**: paleta clara e escura integrada ao design do app (pinheiro/esmeralda + slate, sem marca d'água e sem API key).
- **Planejador de Rotas multimodal (`Rotas`)**:
  - Busca de origem e destino por texto (landmarks locais + geocoding **Photon/Komoot**), botão de GPS ou toque direto no mapa.
  - Cálculo de rotas **diretas** e com **1 baldeação** sobre o grafo indexado de Feira de Santana (**132 linhas** e **2.063 paradas georreferenciadas**).
  - Trechos a pé traçados pelas ruas reais via **OSRM** com duração realista (~4,5 km/h) e cores sincronizadas entre os badges e as linhas do mapa.
  - Enriquecimento ao vivo com previsões de chegada do **SIU Mobile** no ponto de embarque.
- **Paradas próximas e previsão em tempo real (`Paradas`)**: toque em qualquer ponto do mapa (raio de 1 km) ou use o GPS; acompanhe próximas chegadas com auto-refresh a cada 15s (pausável) e filtro de veículos acessíveis (`♿`).
- **Linhas, ônibus ao vivo e horários (`Linhas`)**: busca instantânea, traçado ao vivo dos veículos no GPS, traçado fallback conectando as paradas verificadas à noite (quando o GPS está vazio) e quadro de horários agrupado por `Dia Útil`, `Sábado` e `Domingo`.
- **Favoritos (`Favoritos`)**: paradas e linhas salvas localmente no navegador (`localStorage`).
- **Experiência Desktop & Mobile (PWA)**: painel lateral no desktop, bottom sheet arrastável com 3 alturas (`peek` / `half` / `full`) no celular, alvos de toque ≥ 44px, `manifest.webmanifest` instalável e contraste WCAG AA+.

---

## Arquitetura & Proxies da API (`SIU Mobile FSA`)

A API oficial da TACOM em Feira de Santana (`http://fsa.siumobile.com.br:6060/siumobile-ws-v01/rest/ws`) responde apenas em **HTTP puro** com payload **JSONP**. Todas as chamadas passam por Route Handlers server-side na Vercel (`gru1`), convertendo HTTP → HTTPS e JSONP → JSON com cache e observabilidade:

| Rota Next.js | Descrição | Origem |
| --- | --- | --- |
| `GET /api/linhas` | Lista completa de linhas (parse de strings estilo Python dict) | `buscarLinhas` |
| `GET /api/paradas/proximas` | Paradas num raio de até 3 km com distância em metros | `buscarParadasProximas` |
| `GET /api/paradas/[cod]` | Previsões em tempo real (`acessiveis=true\|false`) + linhas da parada | `V3/buscarPrevisoes` + `retornaLinhasQueAtendemParada` |
| `GET /api/linhas/[cod]/detalhes` | Paradas verificadas do grafo, itinerários ativos e veículos ao vivo | Grafo local + `V3/buscarItinerario` + `V3/retornaVeiculosMapa` |
| `GET /api/linhas/[cod]/veiculos` | Atualização leve de posição dos ônibus | `V3/retornaVeiculosMapa` |
| `GET /api/linhas/[cod]/horarios` | Quadro de horários por tipo de dia e origem | `retornaQroLinha` |
| `GET /api/geocode` | Busca de endereços em Feira de Santana | Landmarks locais + Photon (Komoot) |
| `GET /api/rotas/planejar` | Rotas diretas e com 1 baldeação + caminhadas OSRM + espera ao vivo | Grafo FSA + OSRM + `V3/buscarPrevisoes` |

> **Correção de bug da API oficial:** durante os testes descobrimos que o endpoint `V3/buscarParadasPorLinhaComCoordenadas` da TACOM retorna paradas trocadas em algumas linhas (por exemplo, exibindo *Estr. do Jaíba* na linha `003`). O script `scripts/build-graph.mjs` constrói `src/data/fsa-transit-graph.json` cruzando `V3/buscarParadasPorLinha` (sequência real) com `buscarDadosParada` (coordenadas exatas), corrigindo tanto a lista de paradas quanto o roteamento.
>
> *Nenhum endpoint de escrita ou alarme (`emite...`) do aplicativo oficial é chamado.*

---

## Desenvolvimento local

```bash
# Instalar dependências
npm install

# Rodar em desenvolvimento
npm run dev

# Verificação de tipos (TypeScript)
npm run lint

# Testes unitários (Vitest)
npm test

# Build de produção
npm run build

# Reindexar o grafo de linhas e paradas direto do SIU Mobile FSA
npm run build:graph
```

## Stack

- **Framework:** Next.js 15.5 (App Router) + React 19 + TypeScript
- **Estilo:** Tailwind CSS v4 + design tokens com `color-scheme` e `light-dark()`
- **Mapa:** MapLibre GL JS + estilos vetoriais OpenFreeMap (customizados em `src/lib/map-style.ts`)
- **Roteamento & Geocoding:** Motor próprio (`src/lib/route-planner.ts`) + OSRM + Photon (Komoot)
- **Testes & CI:** Vitest + GitHub Actions (`.github/workflows/ci.yml`)
- **Deploy & Observabilidade:** Vercel (`gru1`) + Custom Metrics (`@vercel/functions`)

## Licença

Distribuído sob a licença [MIT](LICENSE). Os dados de transporte coletivo exibidos pertencem ao sistema **SIU Mobile / TACOM** de Feira de Santana. Este projeto é independente e sem vínculo oficial com a prefeitura, consórcio ou TACOM.
