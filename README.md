# SmartMeal

SmartMeal is a personalized nutrition, meal planning and smart grocery management application. It connects daily targets with meal choices, consumed nutrition and ingredients to buy.

## Current status

**Stages 0–8 are implemented. R1–R5 are complete.** The R4 stabilization checkpoint is secured and the MVP is under feature and UI freeze. Stage 9 verification is in progress. Stage 10 release and demonstration preparation is pending.

See [Project status](docs/PROJECT_STATUS.md) for scope, acceptance evidence and next steps, or the [Technical guide](docs/TECHNICAL_GUIDE.md) for algorithms, API contracts and database operations.

## Problem statement

Daily energy needs vary with activity and personal goals. Planning meals around those needs gets harder when planned portions differ from what someone actually eats. Without a record of ingredients on hand, a meal plan also leaves the shopper to work out what is missing and how much to buy.

## Implemented features

- **Account and profile** — Register, log in, resume a session or log out. Set age, gender, height, weight, activity level and a goal of weight loss, maintenance or muscle gain.
- **Nutrition targets** — The API estimates basal metabolic rate (BMR) and total daily energy expenditure (TDEE), sets calorie, protein, carbohydrate and fat targets, and keeps target history.
- **Daily tracking** — Search the food database, log meals and compare consumed and remaining nutrition with daily targets on the Home dashboard.
- **Planning** — Choose a date and add foods or recommendations to that day's plan. The deterministic engine uses nutrition targets, logged intake, food data and linked pantry inventory to suggest foods and portions.
- **Groceries** — Track pantry stock, preview shortages for a day's plan and generate a shopping list. Confirm actual purchases on generated items to update inventory. Manual list entries stay separate.

Basic height and weight remain editable. See [discontinued features](docs/PROJECT_STATUS.md#discontinued-features) for the retirement of Body Measurements tracking and Food Preferences management.

## Technology stack

| Component | Version or configuration |
| --- | --- |
| Mobile | React Native 0.86.3, React 19.2.3, Expo SDK 57 (57.0.31), TypeScript 6.0.3 |
| REST API | Node.js, Fastify 5.12.5, TypeScript 5.9.3, `pg` 8.23.1 |
| Authentication | JWT (`jsonwebtoken` 9.0.3), Argon2id (`argon2` 0.45.1), Expo SecureStore 57.0.4 |
| Database | PostgreSQL 16 Alpine (`postgres:16-alpine`) via Docker Compose |
| Local tool versions observed | Node.js 24.13.0, npm 11.21.0 with workspaces, Docker 29.10.1, Compose 5.8.1 |

Package versions come from the lockfile. Local tool versions describe the development environment.

## Architecture

```mermaid
flowchart LR
    A[Android · Expo / React Native] -->|HTTP REST| B[Fastify routes]
    A <-->|Session tokens| C[SecureStore]
    B --> D[Backend services]
    D --> E[Nutrition and recommendation logic]
    D <-->|SQL via pg| F[(PostgreSQL)]
```

The API is authoritative for nutrition calculations, plan projections and grocery comparisons. The mobile client stores session tokens in SecureStore. The backend hashes passwords with Argon2id and rotates refresh tokens. Protected routes verify the access JWT and use its subject to scope personal data. Health and food catalog reads are public. Only the backend needs database credentials.

## Repository structure

| Path | Contents |
| --- | --- |
| `apps/mobile/src/` | Screens, navigation and API clients |
| `apps/api/src/` | Server entry point, routes, services, calculations and tests |
| `apps/api/db/` | Migration runner and ordered SQL migrations |
| `packages/*` | Reserved workspace pattern for shared packages. No shared package is currently tracked. |
| `docs/` | Technical guide and project status |
| `compose.yaml`, `.env.example` | Local PostgreSQL service and configuration template |

## Local setup on Windows

Use PowerShell from the repository root in each terminal. Have Git, Node.js 24.13.0 with npm, Docker with Compose running, and an Android phone with an Expo Go version compatible with SDK 57.

### 1. Install dependencies and configure a development environment

```powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

For a fresh local database, replace the placeholders below in the root `.env`. Keep the template's other settings. Use simple unquoted values, a unique password and a long random signing secret. Never commit this file. For an existing Docker volume, use its existing database credentials.

```dotenv
DB_NAME=<development_database>
DB_USER=<development_user>
DB_PASSWORD=<random_database_password>
JWT_SECRET=<random_signing_secret>
```

### 2. Start PostgreSQL and the API

Compose reads the root `.env`. The API reads process variables, so load the template's simple `KEY=value` lines into this terminal first. Confirm the database settings point to development storage. **API startup automatically applies pending migrations.**

```powershell
Get-Content .env | ForEach-Object {
    if ($_ -match '^([A-Z_][A-Z0-9_]*)=(.*)$') {
        Set-Item -Path "Env:$($Matches[1])" -Value $Matches[2]
    }
}
npm run docker:up
docker compose ps
```

Wait for `postgres` to become healthy, then run in the same terminal.

```powershell
npm run api
```

### 3. Check the API and connect Android

In a second terminal, check the default API port and identify the PC's active network adapter.

```powershell
Invoke-RestMethod http://localhost:3000/health
Invoke-RestMethod http://localhost:3000/health/ready
ipconfig
```

Liveness returns `status` of `ok`. Readiness also checks PostgreSQL and returns `database` of `connected` on success or HTTP 503 on failure.

Connect both devices to the same trusted Wi-Fi. Keep the template's LAN-capable API binding and allow the API and Expo through the private-network firewall. Replace the placeholder with the PC's Wi-Fi IPv4 address. On the phone, `localhost` refers to the phone.

```powershell
$env:EXPO_PUBLIC_API_URL = "http://<PC_LAN_IPV4>:3000"
npm run mobile
```

Scan the Expo QR code with Expo Go. If connection fails, try the same API base URL with `/health` in the phone browser. Expo serves the app separately from the API. Keep secrets out of `EXPO_PUBLIC_*` variables.

## Testing and verification

The recorded checkpoint has **289/289 automated tests passing** (114/114 API unit tests and 175/175 mobile tests). Both TypeScript checks passed. Run these checks from the root.

```powershell
npm run test:unit --workspace=@smartmeal/api
npm test --workspace=@smartmeal/mobile
npm run type-check
```

**PostgreSQL integration verification is pending.** Root `npm test` and the API's default test script include database tests. Follow the [disposable database runbook](docs/TECHNICAL_GUIDE.md#postgresql-integration-runbook) before running them.

Separately, the developer confirmed 60/60 R4 and 16/16 R5 physical Android checks (76/76 checklist entries with possible overlap).

## Known limitations

- Recommendations are deterministic. No LLM or trained model generates them.
- Standalone Food Search may be difficult to reach. Use the meal plan's add-food flow for a demo.
- Shopping comparisons require linked foods and compatible units. Regenerate the list after plan or stock changes.
- PostgreSQL integration, comprehensive security review and standalone release build verification remain open. The MVP is suitable for a local demonstration and has no production sign-off.
