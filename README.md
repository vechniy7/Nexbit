# NexBit mock P2P

NexBit — демонстрационная parody/mock-платформа обработки P2P-заявок. Это не платёжный сервис: API не проверяет блокчейн, не хранит реальные средства и не подтверждает реальные переводы. Администратор вручную решает, зачислять ли локальную mock-заявку.

## Local setup

1. Node.js 20+.
2. `npm install`.
3. Без `.env` запустите `npm run dev:api`: приложение использует локальный JSON-файл `.data/nexbit.json`.

## Amvera deployment

The repository includes `amvera.yml` for building the Vite frontend and TypeScript API and starting the combined Node.js service. The app stores data in `/data/nexbit.json` on Amvera persistent storage; no database project or migration command is needed. The only required application variable is `SESSION_SECRET` (at least 32 bytes). Set `NODE_ENV=production` and `COOKIE_SECURE=true`; `CORS_ORIGIN` is optional for the same-origin deployment. The app listens on `0.0.0.0` at `PORT` (default 8080) and serves the built frontend and API from the same origin.

The GitHub webhook integration deploys pushes to the selected branch. Never commit `.env` or paste secrets into GitHub.

Administrator account management exposes generated user passwords in the admin-only accounts view. To support that requirement, generated passwords are additionally stored in the private persistent `/data/nexbit.json` file alongside their password hashes; protect access to the Amvera project and its data storage accordingly.

Seeded development credentials:

- Admin: `NexbitAdmin` / `jazz2281337`
- Demo user: `User4671784` / `DjTTfs463`; main balance: `$903.59`

Публичной регистрации нет. В production `DATABASE_URL` и `SESSION_SECRET` обязательны; без них процесс завершается с ошибкой.

## API contract

Все защищённые endpoints используют HttpOnly cookie `nexbit_session`.

- `POST /api/auth/login` — `{username,password}` → `{user}`.
- `POST /api/auth/logout` → `{ok:true}`; `GET /api/me` → `{user}`.
- `GET /api/balances` → `{balances:[{balanceType,asset:"USD",amount}]}`.
- `GET /api/stats` → `{stats:{completedTrades,totalVolumeUsd,profitLossUsd}}`.
- `POST /api/deposits` — `{type:"main"|"insurance",amountUsd:number}`. Ответ содержит заявку, статус `awaiting_payment`, и canonical recipient `TQ87fufE8esHCdQNX5SYBDUgigQeJWfdp6`.
- `POST /api/deposits/:id/submit` — `{}`. Помечает заявку `submitted` (это mock check-payment, без tx hash и blockchain verification).
- `GET /api/deposits` — заявки текущего пользователя.
- `POST /api/admin/accounts` — создаёт username `User` + ровно 7 цифр и возвращает сгенерированный пароль.
- `GET /api/admin/accounts` — список аккаунтов и локальные stats/balances.
- `GET /api/admin/deposits` — все заявки.
- `POST /api/admin/deposits/:id/decision` — `{decision:"approve"|"reject"}`. `approve` локально увеличивает выбранный USD balance на amountUsd; `reject` ничего не зачисляет.
- `GET /api/health` — `{status:"ok",mode:"mock-memory"|"postgres",mockOnly:true}`.

## Commands

`npm run check:client`, `npm run check:server`, `npm run test:server`, `npm run build`, `npm run build:api`.

`TRON_*` settings are retained only as legacy environment names; this mock backend deliberately does not call an indexer or verify blockchain payments.
