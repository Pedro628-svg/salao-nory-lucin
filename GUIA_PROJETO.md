# PRODUTIVIDADE WEAR - Guia Rapido

Este projeto evolui o sistema existente (sem recriar do zero), mantendo compatibilidade com o ambiente atual.

## Estrutura Atual

- `client/`: frontend React + TypeScript + Vite
- `server/`: backend Node.js + Express + SQLite (sql.js)
- `render.yaml`: configuracao de deploy no Render

## Equivalencia com estrutura solicitada

Para manter o que ja esta em producao:

- `client/` equivale a `frontend/`
- `server/` equivale a `backend/`

Se desejar renomear pastas fisicas depois, isso deve ser feito em etapa separada para evitar quebra de deploy.

## Como rodar local

1. Instalar dependencias:

```bash
npm install
npm install --prefix client
npm install --prefix server
```

2. Rodar frontend + backend juntos:

```bash
npm run dev
```

3. Acessos:

- Frontend (Vite): `http://localhost:5173`
- API (Express): `http://127.0.0.1:3847`

## Build e producao

```bash
npm run build --prefix client
npm run start --prefix server
```

## Regras de negocio ativas (resumo)

- Minutos disponiveis/dia por operador (cadastro)
- Produtividade (tempo) no resumo diario: `tempo total`
- Eficiencia no resumo diario: `tempo total - parado sem servico`
- Suporte a decimal com virgula na manutencao de setor (ex.: `1,2`)
- Dashboard com exportacao Excel/CSV e filtros por periodo

## Persistencia no Render (obrigatorio)

Para nao perder configuracoes:

1. Criar disk no servico com mount path `/var/data`
2. Definir variavel `DATA_DIR=/var/data`
3. Fazer novo deploy

## Proximas melhorias recomendadas

1. Modularizar `Dashboard.tsx` em subcomponentes (`Painel`, `Manutencao`, `Relatorios`)
2. Centralizar formatadores/exportadores em `client/src/utils`
3. Adicionar testes de regressao para formulas de produtividade e eficiencia
4. Criar indicadores visuais em tempo real (status grande para tablet/chao de fabrica)
