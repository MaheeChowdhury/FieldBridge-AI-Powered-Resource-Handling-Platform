# Fieldbridge

**SDG Resource Matching & Collaboration Platform**

Fieldbridge is a full-stack coordination platform connecting **NGOs**, **philanthropic donors**, **resource & logistics providers**, and **technical experts** to identify critical resource gaps, build multi-partner coalitions, optimize scarce capital and specialist hours, and independently verify real-world UN Sustainable Development Goal (SDG) impact.

---

## Table of Contents

- [Key Features](#key-features)
- [Sample Portfolio Snapshot](#sample-portfolio-snapshot)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [AI Modules & Guardrails](#ai-modules--guardrails)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Scripts](#scripts)
- [API Overview](#api-overview)
- [Standalone Walkthrough Video](#standalone-walkthrough-video)
- [Governance & Responsible Operations](#governance--responsible-operations)
- [License](#license)

---

## Key Features

- **Overview Dashboard**: Real-time portfolio KPIs, funding coverage breakdown, SDG bottleneck visibility, and on-demand executive impact briefs.
- **Projects & Gaps**: Manage active SDG initiatives, milestones, and budgets alongside structured funding, equipment, expertise, and logistics gaps—augmented by on-demand AI gap audits reviewed by humans before saving.
- **Smart Matching Engine**: Weighted 4-factor partner ranking (*Skills & SDG Fit*, *Regional Proximity*, *Track Record*, *Live Capacity*) with server-recomputed scores, multi-partner coalition plans, alternative trade-off comparisons, concurrent commitment alerts, and excluded-candidate explanations.
- **Auto-Allocation Optimizer**: Cross-project allocation planning with optional SDG filtering, fairness notes, remaining bottleneck surfacing, and atomic server-side capacity clamping before human commit.
- **Partner Directory**: Verified stakeholder profiles tracking skills, SDG focus areas, past project outcomes, response times, reliability scores, and live unallocated USD/hour pools.
- **Resource Marketplace**: Publish, discover, and request capacity-tracked listings across *Funding*, *Equipment*, *Expertise*, and *Logistics*, with structured approval workflows and automatic capacity deduction.
- **Collaboration Hub**: Full multi-partner execution workspace with a toggleable **Detail Workspace** and **4-column Pipeline Board**, 8-stage status lifecycle (`draft` → `proposed` → `accepted` → `approved` → `committed` → `in_progress` → `delivered` → `verified`), bulk transitions (*Send Drafts*, *Approve Accepted*), inline editing and safe draft deletion, milestone tracking with overdue alerts, file/link evidence attachments, filterable activity audit logs, and CSV export.
- **Impact Intelligence & Verification**: Independent contribution verification ledger with immutable audit trails, private vs. shared evidence redaction, partner reliability scoring (with documented external-delay exemptions), and executive reports separating self-reported reach from verified beneficiaries.
- **Built-in Documentation**: In-app stakeholder playbooks, scoring equations, architecture diagrams, and API reference.

---

## Sample Portfolio Snapshot

Pre-seeded workspace data (`data/store.json`, resettable via `POST /api/reset`):

| Metric | Value |
| --- | --- |
| Active Projects | **6** (Kenya, Nepal, Senegal, Peru, Vietnam, Jordan) |
| Combined Budget | **$2,215,000** ($1,480,000 funded · 67%) |
| Target Beneficiaries | **66,100** (39,450 self-reported reached) |
| Open Resource Gaps | **13** ($675,000 total — 4 equipment, 4 expertise, 4 funding, 1 logistics) |
| Registered Partners | **12** (3 donors · 4 technical experts · 5 providers) |
| Available Network Capacity | **$1,210,000** + **805 expert hours** |
| Marketplace Listings | **13** active listings · 3 requests |
| Collaborations | **6** (`COL-2026-001` to `COL-2026-006`) |
| Verification Records | **7** (3 verified, 1 partial, 1 under review, 1 submitted, 1 not submitted) |

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Recharts, Lucide Icons
- **Backend**: Node.js, Express 4, `tsx` (dev), `esbuild` (production bundle)
- **AI Layer**: Official `@google/genai` SDK (server-side Interactions API with structured JSON Schema outputs and `store: false`)
- **Persistence**: Server-side JSON store (`data/store.json`) with atomic updates and session-backed auth accounts

---

## Architecture

```text
React + TypeScript SPA (Recharts, Matching UI, Collaboration Pipeline Board)
        │
        │  REST /api/*
        ▼
Express API Server (server.ts + server/*.ts)
  ├── Deterministic score normalization & multi-partner matching
  ├── Atomic capacity clamping (USD, hours, marketplace inventory)
  ├── Collaboration lifecycle, milestone & evidence management
  ├── Verification redaction & partner reliability calculation
  │
  ├──► Persistent JSON Store (data/store.json)
  └──► Gemini Interactions API (server/ai.ts · JSON Schema · store: false)
```

---

## AI Modules & Guardrails

All AI calls execute **exclusively server-side** inside `server/ai.ts` using `@google/genai` with structured JSON outputs (`response_format`) and zero remote prompt retention (`store: false`).

| Module | Endpoint | Purpose & Guardrail |
| --- | --- | --- |
| Gap Identification | `POST /api/ai/identify-gaps` | Audits project brief, budget, and timeline to suggest non-duplicate resource gaps for human review. |
| Smart Matching | `POST /api/ai/smart-match` | Ranks partners across user-weighted dimensions; server verifies partner IDs and recomputes composite scores deterministically. |
| Auto-Allocation | `POST /api/ai/auto-allocate` | Proposes multi-project transfers clamped strictly to available partner USD and hour pools before commit. |
| Executive Impact Brief | `POST /api/ai/impact-brief` | Synthesizes live portfolio metrics, bottleneck SDGs, and at-risk projects into actionable briefs. |

**Smart Matching Equation**

```text
compositeScore = round(w_skills * S_skills + w_location * S_location + w_track * S_track + w_cap * S_cap)
```

*(User weights are normalized server-side to sum to `1.00`.)*

---

## Project Structure

```text
.
├── data/
│   └── store.json                    # Seeded & persisted workspace state
├── server/
│   ├── ai.ts                         # Server-side Gemini Interactions API modules
│   ├── auth.ts                       # Password hashing, sessions & role checks
│   ├── collaborations.ts             # Status lifecycle, capacity reservation & evidence helpers
│   ├── marketplace.ts                # Listing hydration, validation & availability rollups
│   ├── matching.ts                   # Multi-partner optimizer & server-side score verification
│   ├── store.ts                      # JSON persistence & public state projection
│   └── verification.ts               # Verification transitions, redaction & reliability scoring
├── server.ts                         # Express API server & Vite/static host
├── src/
│   ├── App.tsx                       # App shell, navigation & cross-view routing state
│   ├── sdgCatalog.ts                 # UN SDG metadata & role labels
│   ├── types.ts                      # Shared TypeScript domain interfaces
│   └── components/
│       ├── OverviewDashboard.tsx
│       ├── ProjectsView.tsx
│       ├── SmartMatchingView.tsx
│       ├── AutoAllocationView.tsx
│       ├── DirectoryView.tsx
│       ├── MarketplaceView.tsx
│       ├── CollaborationHubView.tsx
│       ├── collaboration/            # Pipeline Board, dialogs & shared helpers
│       ├── ImpactIntelligenceView.tsx
│       └── DocumentationView.tsx
├── fieldbridge-explainer.mp4         # Standalone 3:11 HD walkthrough video (with subtitles)
├── fieldbridge-explainer.srt         # Companion English SRT subtitle file
├── .env.example
└── package.json
```

---

## Getting Started

### Prerequisites

- **Node.js** v20+ (v22 recommended)
- **npm** (or Bun)
- A **Gemini API key** (required for server-side AI features)

### Installation

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Add your GEMINI_API_KEY inside .env

# 3. Start development server (runs on http://localhost:3000)
npm run dev
```

### Production Build

```bash
npm run build
npm run start
```

---

## Environment Variables

Defined in `.env.example`:

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI features) | Server-side API key used by `server/ai.ts`. Never exposed to the browser. |
| `APP_URL` | Optional | Base URL where the app is hosted. |
| `ADMIN_PASSCODE` | Optional | Administrator passcode for reviewing all collaborations. When unset, supports one-time first-run password setup stored hashed on the server. |

---

## Scripts

| Command | Action |
| --- | --- |
| `npm run dev` | Starts Express + Vite dev middleware on port `3000` via `tsx server.ts`. |
| `npm run build` | Builds the Vite frontend to `dist/` and bundles `server.ts` to `server.js`. |
| `npm run start` | Runs the production server (`node server.js`). |
| `npm run lint` | Type-checks the project with `tsc --noEmit`. |
| `npm run clean` | Removes `dist/` and `server.js`. |

---

## API Overview

| Method & Route | Description |
| --- | --- |
| `GET /api/state` | Returns public workspace state (projects, partners, matches, allocations, marketplace, collaborations, redacted verifications). |
| `POST /api/reset` | Resets workspace state back to the default sample dataset. |
| `POST /api/projects` · `PATCH` · `DELETE` | Create, update, or archive SDG projects and recompute portfolio KPIs. |
| `POST /api/projects/:id/gaps` · `PATCH` | Add or update manual/AI-identified project resource gaps. |
| `POST /api/partners` | Register a donor, resource provider, or technical expert. |
| `POST /api/matches` · `POST /api/matches/batch` · `PATCH` | Server-verified single/coalition matching and status progression. |
| `POST /api/allocations/commit` | Atomically commit an allocation batch clamped to partner capacities. |
| `GET/POST/PATCH /api/marketplace/*` | Browse, publish, update, and request marketplace resources. |
| `POST/PATCH/DELETE /api/collaborations/:id` | Manage multi-partner collaborations (delete allowed only for draft/cancelled with zero reserved capacity). |
| `POST /api/collaborations/:id/contributions/bulk-transition` | Bulk-send draft proposals or atomically approve accepted contributions. |
| `POST /api/collaborations/:id/milestones` · `evidence` | Track delivery milestones, review notes, and file/link evidence. |
| `GET /api/impact/*` | Impact dashboard summary, project impact reports, and partner reliability metrics. |
| `POST /api/ai/*` | Server-side AI gap analysis, smart matching, auto-allocation, and executive brief endpoints. |
| `GET /download/fieldbridge-explainer.mp4` | Direct download for the standalone subtitled walkthrough video. |
| `GET /download/fieldbridge-explainer.srt` | Direct download for the companion SRT subtitle file. |

---

## Standalone Walkthrough Video

A narrated **3:11 HD (1280×720)** explainer video (`fieldbridge-explainer.mp4`, ~7.0 MB) is stored outside the webapp UI at the project root with synced English subtitles both **burned in** and **embedded as a selectable closed-caption track** (plus a companion `fieldbridge-explainer.srt`).

- **00:00** Welcome & Mission
- **00:18** Network Overview & Portfolio
- **00:36** Six Active Field Projects
- **00:54** Projects & Gaps + AI Gap Detection
- **01:12** Smart Matching Engine
- **01:32** Auto-Allocation & Fairness
- **01:50** Partner Directory & Resource Marketplace
- **02:10** Collaboration Hub & Pipeline Board
- **02:31** Impact Intelligence & Verification
- **02:52** Architecture, Governance & Closing

---

## Governance & Responsible Operations

- **Human-in-the-Loop Commits**: No AI output automatically assigns partners, changes funding balances, or commits resources.
- **Zero Remote Prompt Retention**: Every Gemini API call passes `store: false`.
- **Deterministic Financial Guardrails**: Composite scores, USD pools, expert hours, and marketplace inventories are re-validated and clamped server-side on every mutation.
- **Private Evidence Protection**: Sensitive verification attachments are redacted server-side for unauthorized roles.
- **Transparent Error Handling**: Upstream API errors or quota limits are surfaced clearly without fabricated fallback recommendations.

---

## License

Private / internal project. Add your preferred license (e.g., MIT, Apache-2.0) before public distribution.
