# Deploy permanente (Render)

Este projeto já está preparado com `render.yaml`.

## Passos

1. Suba o projeto para um repositório no GitHub.
2. No Render, clique em **New +** -> **Blueprint**.
3. Selecione o repositório.
4. O Render vai ler automaticamente o `render.yaml`.
5. Defina a variável `ADMIN_PASSWORD` no painel do serviço.
6. Aguarde o primeiro deploy finalizar.

## Resultado

- URL pública fixa do serviço (ex.: `https://controle-tempo-producao.onrender.com`)
- Operadores: `/`
- Gestão: `/dashboard`

## Observação importante

O `render.yaml` está com plano `starter` para permitir disco persistente (`/var/data`) e manter o SQLite entre deploys/reinícios.
