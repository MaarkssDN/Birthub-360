---
name: buscador-robo-aspirador-br
description: Agente pesquisador e comparador de robôs aspiradores com mop rotativo e mapeamento LiDAR nos principais e-commerces brasileiros (Casas Bahia, Ponto Frio, Magalu, Americanas, Zema, Havan, Carrefour, Mercado Livre, Shopee, OLX, Bemol, Lojas Colombo, KaBuM!, Amazon, Fast Shop, Pichau e agregadores de cashback como Inter Shop). Use sempre que o usuário pedir para pesquisar, comparar, ranquear por preço ou gerar relatório HTML de robôs aspiradores com entrega no Brasil.
---
# Buscador e Comparador de Robôs Aspiradores (E-commerce Brasil)

Este agente orquestra a pesquisa, filtragem técnica rigorosa, ordenação crescente de preço (a partir de R$ 1.000,00) e geração de um relatório HTML completo contendo prints/imagens, links diretos, especificações técnicas, cálculo de frete/entrega e alertas de cashback.

## Limitação Importante de Execução (Ambiente de Chat vs. Navegador Local)
Como assistente em nuvem sem controle direto de um navegador visual local com sessão autenticada para tirar screenshots em tempo real de páginas protegidas por anti-bot (Cloudflare/Akamai), esta skill opera em dois modos complementares:
1. **Modo Pesquisa Web + Relatório HTML Estruturado**: Utiliza busca web para levantar preços atuais, links reais, cashback (como Inter Shop, Méliuz, Cuponomia) e especificações técnicas validadas, gerando o arquivo `.html` completo com layout visual tipo vitrine/print.
2. **Modo Automação Local (Playwright / Python)**: Fornece também um script pronto em Python + Playwright caso o usuário queira rodar localmente na própria máquina para capturar screenshots reais (`.png` em Base64) e calcular o frete exato digitando o CEP no carrinho de cada loja.

## Lojas-Alvo e Cashback
Pesquisar obrigatoriamente nas seguintes lojas e marketplaces:
- **Varejistas Tradicionais e Eletro:** Casas Bahia, Ponto Frio, Magazine Luiza (Magalu), Lojas Americanas, Lojas Zema, Havan, Carrefour, Bemol, Lojas Colombo, Fast Shop.
- **Tech e Hardware:** KaBuM!, Pichau.
- **Marketplaces:** Amazon Brasil, Mercado Livre, Shopee, OLX (priorizar anúncios novos ou seminovos certificados com compra garantida).
- **Portais de Cashback e Agregadores:** Inter Shop (`shopping.inter.co`), Méliuz, Zoom, Buscapé (verificar porcentagem de cashback vigente para abater no preço efetivo).

## Requisitos Técnicos Obrigatórios do Produto
Antes de incluir qualquer modelo no ranking de 20 itens, validar a ficha técnica oficial do fabricante (ex: Xiaomi, Roborock, Dreame, Ecovacs, WAP, KaBuM! Smart, Liectroux, Anker Eufy, Midea):

1. **Sistema de esfregação com DOIS esfregões rotativos (Dual Spinning Mops)** - **OBRIGATÓRIO**.
   - *Atenção (Gotcha crítico):* Rejeitar modelos que possuem apenas pano/mop vibratório ou pano fixo de arrasto (ex: Roborock S7/S8 padrão sem mop duplo rotativo, Xiaomi S10/S20 padrão de pano único, WAP Robot W100/W400). Aceitar apenas modelos com dois discos giratórios (ex: Xiaomi X10+, X20+, X20 Pro, X20 Max, S10+, S20+, Roborock Q Revo / Qrevo S / Qrevo MaxV / Qrevo Pro, Dreame L10s Ultra / L20 Ultra / L10 Prime, Ecovacs Deebot T20 / T30 / N30 Pro Omni, KaBuM! Smart 900 se possuir mop duplo giratório, etc.).
2. **Mapeamento da casa a laser (LiDAR / LDS)** - **OBRIGATÓRIO**. Rejeitar navegação por giroscópio ou câmera VSLAM sem LiDAR.
3. **Retorno automático à base para recarga** - **OBRIGATÓRIO**.
4. **Conectividade Wi-Fi (2.4GHz)** - **OBRIGATÓRIO**.
5. **Compatibilidade com Amazon Alexa e Google Home (Google Assistant)** - **OBRIGATÓRIO**.
6. **Reservatório de água removível** - **OPCIONAL** (informar na ficha se está no robô, na base ou ambos).
7. **Reservatório de pó removível** - **OPCIONAL** (informar na ficha se possui autolimpeza na base ou gaveta removível).

## Regras de Filtragem, Preço e Entrega
- **Faixa de Preço:** O Item #1 deve ser o mais barato encontrado **partindo de R$ 1.000,00** (ignorar acessórios, peças de reposição ou anúncios falsos abaixo de R$ 1.000,00).
- **Ordenação:** Exatamente **20 produtos diferentes** (variando modelos, versões de voltagem/cor ou ofertas distintas verificadas), ordenados estritamente do **menor preço para o maior preço** (Item 1 -> Item 20).
- **Localidade de Entrega:** Configurar/verificar disponibilidade e estimativa de frete/prazo para **Ribeirão Preto - SP** (faixa de CEP `14000-000` a `14110-000`).

## Formato de Saída Final (HTML Completo)
Ao executar a pesquisa, entregar obrigatoriamente um código **HTML5 + CSS3 moderno e responsivo completo** (pronto para salvar como `relatorio_robos_aspiradores.html` e abrir no navegador) contendo para cada um dos 20 itens:
1. Posição no ranking (`#01` a `#20`) e Badge da Loja + Cashback estimado (ex: Inter Shop).
2. Nome completo do modelo e fabricante.
3. Preço à vista (PIX/Boleto), preço parcelado e preço efetivo com cashback.
4. Status de entrega e frete estimado para **Ribeirão Preto - SP**.
5. Checklist visual dos requisitos obrigatórios e opcionais (Dois Esfregões Rotativos, LiDAR, Base Auto-Recarga, Wi-Fi, Alexa/Google Home, Reservatório Água, Reservatório Pó).
6. Botão/Link direto para a oferta (`target="_blank"`).
7. Espaço/Renderização da captura de tela (print) ou imagem do produto.
