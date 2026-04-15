# Sistema de Agendamento para Salão

Aplicação full stack com:
- Frontend: React + TailwindCSS
- Backend: Node.js + Express
- Banco: SQLite via `sql.js` (persistido em arquivo local)
- Auth: login e cadastro com JWT

## Funcionalidades

- Cadastro e login de cliente
- Login admin (pré-configurado)
- Catálogo de serviços (nome, duração, preço)
- Fluxo de agendamento:
  - escolher serviço
  - escolher data
  - escolher horário
  - confirmar
- Disponibilidade em intervalos de 30 minutos
- Bloqueio de conflito de horários considerando duração do serviço
- Painel admin:
  - criar, editar e excluir serviços
  - visualizar agenda por dia
  - configurar horário de funcionamento
- Notificações:
  - confirmação por e-mail simulada no console
  - estrutura para WhatsApp futura
- Lembrete automático:
  - verificação a cada minuto
  - lembrete simulado no console

## Credenciais iniciais

- Admin:
  - e-mail: `admin@salao.local`
  - senha: `admin123`

> Em produção, altere via variáveis de ambiente:
> - `ADMIN_EMAIL`
> - `ADMIN_PASSWORD`
> - `JWT_SECRET`

## Como rodar

### 1) Instalar dependências

Na raiz:

```bash
npm run install:all
```

### 2) Rodar em desenvolvimento

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- API: `http://localhost:3847`

### 3) Build do frontend

```bash
npm run build
```

## Estrutura

- `client/` frontend React + Tailwind
- `server/src/salonServer.js` API principal
- `server/src/db.js` schema e bootstrap do banco
- `server/src/auth.js` autenticação
- `server/src/scheduler.js` disponibilidade e conflitos
- `server/src/notifications.js` confirmação/lembrete e WhatsApp futuro

## Melhorias futuras sugeridas

- envio real de e-mail (Nodemailer + SMTP)
- integração oficial WhatsApp Business API
- cancelamento/remarcação de agendamento
- testes automatizados (API e UI)
