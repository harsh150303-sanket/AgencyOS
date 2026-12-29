# AnalyticsSEO

AnalyticsSEO is the rebranded working copy of the supplied marketing client-portal project. It includes a browser frontend, an Express API, Supabase integrations, and database migrations.

## Current project contents

- `index.html` — portal frontend (static preview entry point)
- `Backend/` — Node.js / Express API and integration routes
- `Backend/sql/` and `Backend/migrations/` — database setup and changes
- `supabase/migrations/` — Supabase migrations
- `scripts/` and `test/` — checks and tests
- `.env.example` — placeholder configuration only

## Run locally

Requirements: Node.js 18+ and npm.

```bash
npm install
cp .env.example Backend/.env
npm start
```

Then open `http://localhost:5000`. Fill in the required values in `Backend/.env` before expecting authentication or connected services to work. Never commit `.env` or real credentials.

## Netlify preview

The root `index.html` can be deployed as a static frontend preview with publish directory `.` and no build command. The Express API is not automatically hosted by that static deployment. Login, data, and integrations require the backend to be hosted separately and the frontend API configuration/CORS to be pointed at that backend.

## Important product-development status

This source package is a rebrand of the supplied portal code, not a completed multi-tenant SaaS release. The following AnalyticsSEO business requirements still need implementation and security verification before real customers are onboarded:

- agency self-service subscription plans and billing;
- 14-day trial creation, expiry, and enforcement;
- agency/tenant-level data isolation across every API and database table;
- platform-owner access restricted to platform account and billing metadata, without access to agencies' private client, lead, or campaign data;
- production authentication, authorization, integration credential storage, and privacy/legal review.

Do not use production customer data until these controls have been implemented and independently tested.
