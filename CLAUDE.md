# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

A personal, single-user expense tracker for use in Uruguay, built to surface "gastos hormiga" (small, impulsive purchases) and help decide where to save (no budgets or limits per category, on purpose: see README) — not a general-purpose or multi-tenant product. 100% local, no login/auth: the Tailscale tailnet is the access boundary. Everything runs in one Next.js process — no separate backend.

## Commands

```bash
npm run dev            # start dev server (Turbopack)
npm run dev:https       # dev server over HTTPS (needed for camera/QR scan from a phone on the LAN — see README)
npm run build           # production build
npm run servicio        # next start + the WhatsApp relay as two children of one process (scripts/servicio.mjs); either one dying takes the other down and exits non-zero, so a single OS service restarts both. Also launches the backup every hour, which runs only when due
npm run respaldo         # a backup now (scripts/respaldo.mjs); folder, frequency and whether it carries the keys are set in /ajustes
npm run lint             # ESLint (flat config, eslint-config-next)
npm test                 # Vitest, una sola pasada (from PowerShell: from Git Bash every suite fails on the /f/... path)
npm run test:watch       # Vitest en watch
npx tsc --noEmit         # typecheck (no dedicated typecheck script)

npm run db:generate -- --name=<cambio_en_snake_case>   # Drizzle migration from schema changes; check the generated SQL
npm run db:migrate       # apply migrations to ./data/control-gastos.db
npm run db:studio        # Drizzle Studio GUI
```

Verification for a change is: `npm test`, `npm run lint`, `npx tsc --noEmit`, and manually exercising the flow via `npm run dev`. If something already answers on port 3000 it may be the installed production service (`npm run servicio`, an older build) — run `next dev -p <otro>` to see your change.

**Tests cover pure functions in `src/lib/` only, and only where a regression would corrupt data, save something wrong, block a flow or open a hole** — no component, server-action or DB test, and no coverage for its own sake. When you change a covered function, the test is the spec: update it deliberately, don't delete the case. No test may reach `@/db` (it opens the DB file at import time); `server-only` is deliberately not aliased so such a test fails to import. Details and the list of covered functions: [docs/tests.md](docs/tests.md).

## Layers

Next.js 16 App Router + React 19 + TypeScript; Drizzle ORM over SQLite (`better-sqlite3`, `src/db/index.ts`); shadcn/ui copied into `src/components/ui/` (edit directly); icons from `lucide-react`. What may import what:

- `src/db/`: schema (`src/db/schema/`) + `tipos.ts`, the shared domain types (type-only, so client components can import them). Don't redeclare `typeof x.$inferSelect` elsewhere.
- `src/lib/*.ts`: pure — parsers, rules, arithmetic; testable without a DB. Except `bcu.ts`, `limitador-ia.ts` and `ia-cliente.ts`, which touch the DB, the config or the network. `respaldo.mjs` is one too, in plain JS because `scripts/respaldo.mjs` imports it without a build.
- `src/lib/*-server.ts` (plus `entrantes-recepcion.ts`, `imagen-servidor.ts`, `revalidacion.ts`, and `lib/cfe/` with its `pedir-server.ts`): domain code that touches the DB, the network or the disk; each starts with `import "server-only"`.
- `src/app/actions/*.ts`: thin — `accion(...)`, validate the input, call the domain, revalidate. **Everything a `"use server"` file exports is a browser-callable endpoint**: export only what a component, page, layout or route calls. Shared operations are same-named wrappers over a namespace import of the domain module (`import * as … from "@/lib/…-server"`). The domain never revalidates.
- `src/components/`: UI; calls actions only (`import type` from `lib/*-server.ts` is fine).
- `lib/` never imports from `app/` or `components/`.

Full map of modules and actions: [docs/arquitectura.md](docs/arquitectura.md).

## Invariants

Breaking one of these fails silently or leaks data. The why of each is in the linked doc.

- **Secrets never leave the server.** AI API keys and the WhatsApp token/app secret are read in `config-server.ts` / `whatsapp-server.ts` (not `"use server"`); actions return them masked. The backup leaves them out unless the user turns that on in `/ajustes`: `esClaveSecreta` (`lib/respaldo.mjs`) strips them from the copy, so a new secret in `configuracion` must match it. → [ia.md](docs/ia.md), [bandeja-whatsapp.md](docs/bandeja-whatsapp.md)
- **Every write called from the client is `export const x = accion(...)`**, opened on the client with `desenvolver(...)` inside a `try/catch` that shows the message next to the control. A production build strips thrown messages. Grep every caller when wrapping one. → [arquitectura.md](docs/arquitectura.md)
- **Never put an action inside the arguments of an optional callback** (`f?.(await accion())` skips the call when `f` is absent).
- **After a write the action revalidates (`lib/revalidacion.ts`) and the view reads its props**: no copying server lists into `useState`, no `router.refresh()`. Exceptions are listed in [arquitectura.md](docs/arquitectura.md).
- **Every page that reads the DB exports `dynamic = "force-dynamic"`**, or `next build` freezes its data.
- **Uploads go through `lib/subidas.ts`** (1 MB server-action limit; going over is an uncatchable 413).
- **Money is rounded only by `redondearCentavos`; ISO date arithmetic only in `lib/fechas.ts`.**
- **Never `UPPER()`/`LOWER()` in SQLite** (ASCII-only). Change case in JS; search inside SQL with `minusculas()` (registered in `db/index.ts`).
- **Totals exclude purchases paid in installments via `noEsCompraEnCuotas`** — their installments are what count. → [cuotas.md](docs/cuotas.md)
- **The price-reference rule lives only in `referenciasDePrecio`.** → [formulario-gasto.md](docs/formulario-gasto.md)
- **Chat history is read `ORDER BY id`**, `mensajesIA` never keeps a `user` turn without its `assistant`, and `PROMPT_SISTEMA_CHAT` (and the tool declarations) are frozen constants. → [ia.md](docs/ia.md)
- **The chat model reads only through the closed tool set, and the tools compute every figure** with the same rules as `/reportes`; the model only cites. A question that needs arithmetic no tool does needs a new tool. → [ia.md](docs/ia.md)
- **Validate a comprobante with DGI before creating its emisor**, and return (don't throw) errors whose message matters. → [qr-cfe.md](docs/qr-cfe.md)
- **Check generated migrations by hand**: drizzle-kit drops `ON DELETE` on added FK columns and doesn't model triggers. → [modelo-de-datos.md](docs/modelo-de-datos.md)
- **The AI providers are Gemini and OpenAI**; Anthropic, Groq and OpenRouter were removed on purpose, don't re-add them. Each speaks its own request format in `llamar()` (`ia-cliente.ts`), and tool results travel provider-neutral (`MensajeIA.resultados`). → [ia.md](docs/ia.md)
- Don't change the palette/typography (`src/app/globals.css`) when doing data-wiring work.

## Docs

Each design decision is written once, in one of these:

| Doc | Covers |
|---|---|
| [arquitectura.md](docs/arquitectura.md) | Modules and actions, error handling, revalidation, uploads, `force-dynamic`, deployment, backup |
| [modelo-de-datos.md](docs/modelo-de-datos.md) | Every table and why it is shaped that way |
| [gastos.md](docs/gastos.md) | `/gastos` and `/` in SQL, `/reportes`, gastos fijos, duplicated items and gastos |
| [formulario-gasto.md](docs/formulario-gasto.md) | The gasto form: lines, price references, ofertas, weight, aliases, service lines, unidad |
| [qr-cfe.md](docs/qr-cfe.md) | QR + DGI, each CFE processor, currency, tickets without QR |
| [estado-cuenta.md](docs/estado-cuenta.md) | Card statement import, registry, installments, comercios and aliases |
| [cuotas.md](docs/cuotas.md) | Purchases paid in installments |
| [bandeja-whatsapp.md](docs/bandeja-whatsapp.md) | Bandeja de entrada, automatic save, the same purchase received twice, WhatsApp webhook and relay (photos and QR links), questions to the assistant by WhatsApp |
| [ia.md](docs/ia.md) | AI provider, fallbacks, rate limiter, chat assistant: its read-only tools, turn loop and log |
| [tests.md](docs/tests.md) | What the suite covers and why |

When a change alters one of these decisions, update the doc that holds it.
