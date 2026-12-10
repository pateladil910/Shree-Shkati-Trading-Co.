# RETINA RICE — Website & Wholesale Business System

**Owners:** Patel Alpeshkumar Prahaladbhai • Patel Manishkumar Prahaladbhai • Patel Mukeshkumar Revabhai  
**Business:** Wholesale Rice (also Wheat, Pulses & Flour)

---

## Architecture Overview (4-Tier Dockerized Stack)

```text
  [ Browser / Mobile ]
           │
           ▼
┌──────────────────────┐
│  frontend/           │  HTML5 + CSS3 + Vanilla JS (Nginx)
│  Port 8080 -> 80     │  Mobile-first, Paddy Green & Golden Husk, EN + ગુજરાતી
└──────────┬───────────┘
           │ /api/*
           ▼
┌──────────────────────┐     HTTP /chat     ┌──────────────────────┐
│  backend/            │ ─────────────────► │  ai/                 │
│  Node.js + Express   │                    │  Python + FastAPI    │
│  Port 4000           │ ◄───────────────── │  Port 8000           │
└──────────┬───────────┘                    └──────────────────────┘
           │ SQL (pg pool + transactions)
           ▼
┌──────────────────────┐
│  database/           │
│  PostgreSQL 16       │  Schema, Seeds, Audit Logs, Daily Backups
│  Port 5432           │
└──────────────────────┘
```

## Phase Status
- **Phase 1 (Implemented & Verified):** Public website, rice/wheat/pulses/flour catalog (grades & 25/26/30/50 kg bag sizes), bag-to-kg/quintal/ton calculator, transactional bulk enquiry form with duplicate protection & audit logging, WhatsApp enquiry action, owners directory, configurable GST/address/hours settings, EN/GU bilingual UI, and workable Python AI chatbot.
- **Phase 2 (Implemented & Verified):** Staff & 3-owner RBAC login (`owner`, `manager`, `billing_staff`, `storekeeper` with JWT + bcrypt hashed passwords), stock lots with variety/grade/brand/bag size (25/26/30/50 kg)/lot number/rice mill, live stock in bags/kg/quintals/tons, purchases/sales/returns with automatic transactional stock updates, automatic sequential invoices (`RR-INV-YYYY-XXXX`), downloadable PDF invoices & WhatsApp invoice sharing, and CA-configurable GST rate & HSN code settings (`/dashboard.html`).
- **Phase 3 (Planned):** Customer & supplier ledgers, partial payments, credit limits/due dates, transport/labour/broker expenses, lot-cost profit calculation.
- **Phase 4 (Planned):** Daily/monthly/stock/outstanding/profit reports with Excel & PDF export, employee activity logs.

## Quick Start (Docker Compose)
```bash
cp .env.example .env
# Edit .env and set POSTGRES_PASSWORD
docker compose up -d --build
```
Open `http://localhost:8080`.

## Deployment & Monthly Running Cost
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
