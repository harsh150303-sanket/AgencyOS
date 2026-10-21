# AgencyOS

**Your agency. One operating system.**

AgencyOS is a multi-tenant digital marketing client portal for agencies and freelancers to manage clients, campaigns, leads, reporting, social media workflows, and marketing integrations.

## Product direction

- **Super Admin:** manages platform plans, subscriptions, trials, and account status.
- **Agency Admin:** purchases a plan and manages their own client accounts.
- **Client:** can access only the data explicitly shared with them by their agency.

## Launch model

- 14-day free trial for new agency accounts.
- Paid admin plans with different client and feature limits.
- Tenant isolation between agencies and their clients.
- Super Admin should manage platform-level billing and account metadata without having routine access to private client campaign data, leads, or reports.

> **Important:** These are product requirements, not a claim that every SaaS billing, trial, or privacy control is already implemented. Verify access controls, Supabase Row Level Security, secrets handling, and tenant isolation before production use.

## Tech stack

- Node.js / Express backend
- Supabase database and storage
- HTML, CSS, and JavaScript frontend
- Google Ads, Meta, and SEO integrations

## Getting started

1. Review `Backend/.env.example` and configure server-side environment variables locally.
2. Install dependencies with `npm install`.
3. Run the project using the scripts documented in `package.json`.
4. Apply the required SQL migrations to a test Supabase project before connecting production data.

Never commit `.env` files, API tokens, service-role keys, OAuth client secrets, or customer data.

## Status

AgencyOS is under active development. Subscription billing, plan enforcement, trial expiry, and strict owner-privacy guarantees require explicit implementation and security testing before launch.
