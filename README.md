# سرویلا | Servila

A Next.js App Router foundation for a multi-tenant restaurant menu SaaS.

## Stack

- Next.js App Router, React, and TypeScript
- Tailwind CSS v4 and shadcn/ui-compatible components
- Prisma and PostgreSQL
- Redis Pub/Sub for cross-instance realtime events
- Auth.js credentials authentication
- Global super-admin role plus restaurant-scoped owner, staff, and kitchen staff roles

## Tenant model

`Restaurant` is the tenant boundary. Users gain tenant access through `RestaurantUser`, which assigns
`RESTAURANT_OWNER`, `STAFF`, or `KITCHEN_STAFF`. `SUPER_ADMIN` is a global `User.role` and is checked
separately from tenant roles. Every tenant-owned record carries `restaurantId`; use
`requireRestaurantAccess()` or a stricter role guard before every tenant-scoped read or mutation.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Marketing page |
| `/sign-in` and `/register` | Authentication |
| `/dashboard` | Role-aware direct dashboard redirect |
| `/dashboard/[restaurantSlug]` | Tenant-scoped dashboard |
| `/kitchen/[restaurantSlug]` | Tenant-scoped operational KDS |
| `/app` | Optional shortcut to the separate app configured in `STAFF_APP_URL` |
| `/api/staff-app/v1/*` | JSON API for the independent manager/waiter app |
| `/m/[restaurantSlug]/[menuSlug]` | Public QR menu |

## Local setup

The independent frontend lives in `apps/staff-app` and runs on port 5174. Its Android APK
bundles that frontend; iOS uses its own PWA. Both use this backend's accounts and database via
the authenticated JSON API. Android builds, iOS PWA installation and local testing are documented in
[STAFF-APP.md](./STAFF-APP.md).

1. On a new checkout, copy `.env.example` to `.env` and generate the passwords and secrets.
2. Run `docker compose up -d --wait` to start PostgreSQL on port 5547 and Redis on port 6397.
3. Install packages with `npm ci` and `npm run app:install`.
4. Run `npm run db:generate` and `npx prisma migrate deploy`.
5. On a fresh database, `npm run db:seed` creates the configured admin and an empty demo restaurant. The seed deletes existing restaurants, plans and users.
6. Run `npm run dev` for the web app and `npm run app:dev` in another terminal for the staff app.

The web app is at `http://localhost:3101` and the staff app is at `http://127.0.0.1:5174`.

`REDIS_URL` is required for scalable multi-instance realtime delivery. Without it, development uses
an in-process event bus with no database polling; that fallback only works within one app instance.

## Security settings for deployment

Apply the Prisma migrations and set `AUTH_URL` to the HTTPS origin used by admins. Issue a code for each active platform admin from the trusted server terminal. The admin enters it after their password at sign-in and registers a Passkey with user verification. The code expires after one hour and is single-use.

```sh
node --import tsx scripts/issue-admin-passkey.ts ADMIN_EMAIL
```

Pass `--recover` only when intentionally revoking that admin's existing passkeys and sessions before enrollment. Supply codes privately to the corresponding admin. Admin sessions expire after eight hours. A fresh Passkey assertion within five minutes is required to enter a restaurant workspace or make privileged access and gateway changes.

Set the `REGISTRATION_SMTP_*` and `REGISTRATION_EMAIL_FROM` values to enable new public registrations. The email code expires after ten minutes. For IP-based limits, set `TRUSTED_PROXY_SECRET` to a random secret at least 32 characters long. The trusted edge must overwrite `X-Servila-Client-IP` with the verified client IP and `X-Servila-Proxy-Proof` with that secret. Keep both the proof and any payment link credentials out of request logs. Account throttling is stored in PostgreSQL and also applies when a trusted IP is unavailable.

## Custom menu domains

Set `MENU_DOMAIN_TARGET` to the shared ingress hostname when it differs from `APP_URL` or `AUTH_URL`. The owner registers the domain in Settings, adds the TXT record shown in the dashboard, and points the domain at that ingress. Add the hostname to the hosting account, attach it to the Servila application, and provision a trusted HTTPS certificate. The proxy must preserve `Host` and forward the original HTTPS scheme. When a platform hostname is configured, registered domains and the configured platform hostnames are the accepted entry points.

The dashboard's connection check verifies DNS ownership, the destination addresses, and the Servila proof over HTTPS. It uses the verified hostname for certificate validation. The restaurant's original menu URL and table QR codes continue to work after disconnecting the custom domain.

## Project structure

```text
prisma/
  schema.prisma        Database and tenant model
  seed.ts              Demo restaurant and menu
src/
  app/
    (auth)/            Sign-in, registration, server actions
    api/auth/          Auth.js handlers
    dashboard/         Protected tenant management
    m/                 Public restaurant menus
  components/
    auth/              Authentication UI
    ui/                shadcn/ui primitives
  lib/
    auth/              Auth validation
    prisma.ts          Prisma singleton
    tenant.ts          Tenant access guards
```
# Zarinpal payments

The unified payment layer supports public order payments and restaurant
subscription payments through Zarinpal.

Required environment variables:

```env
PAYMENT_PROVIDER="zarinpal"
PAYMENT_CALLBACK_URL="https://your-domain.example/api/payments/webhook"
ZARINPAL_MERCHANT_ID="your-merchant-id"
ZARINPAL_MODE="sandbox"
PAYMENT_SETTINGS_ENCRYPTION_KEY="use-a-long-random-secret"
```

The callback URL configured in Zarinpal must resolve to
`/api/payments/webhook`. Order and subscription amounts are always loaded from
the database; client-provided amounts are ignored. TOMAN values are converted
to IRR before calling Zarinpal.

Super administrators can manage the platform gateway and restaurant-specific
fallback settings at `/admin/settings/payment`. Stored credentials are
encrypted with `PAYMENT_SETTINGS_ENCRYPTION_KEY`, with `AUTH_SECRET` retained
as a backward-compatible fallback.

`ZARINPAL_MODE` accepts `sandbox` or `production`. The database value selected
at `/admin/settings/payment` takes precedence. When no value is stored,
development defaults to sandbox and production builds default to the live
gateway.
