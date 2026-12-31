import { useState } from 'react';
import { BookOpen, Cpu, Database, ShieldCheck, Users } from 'lucide-react';

const DOC_SECTIONS = [
  { id: 'overview', label: 'Platform Overview', icon: BookOpen },
  { id: 'guides', label: 'User Guides by Role', icon: Users },
  { id: 'ai-modules', label: 'AI Modules & Models', icon: Cpu },
  { id: 'architecture', label: 'Architecture & API', icon: Database },
  { id: 'governance', label: 'Governance & Privacy', icon: ShieldCheck },
] as const;

export function DocumentationView() {
  const [activeSection, setActiveSection] = useState<string>('overview');

  const scrollTo = (id: string) => {
    setActiveSection(id);
    document.getElementById(`doc-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Sticky Documentation TOC */}
      <aside className="lg:col-span-3">
        <div className="sticky top-6 rounded-xl border border-[#e2e6ea] bg-white p-4">
          <p className="px-2 text-xs font-semibold text-[#111827]">Documentation</p>
          <p className="mt-0.5 px-2 text-[11px] text-[#667085]">User Manual & AI Reference</p>
          <nav className="mt-3 space-y-0.5" aria-label="Documentation sections">
            {DOC_SECTIONS.map((s) => {
              const Icon = s.icon;
              const isActive = activeSection === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => scrollTo(s.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-[#e6f0f2] text-[#0f4c5c]'
                      : 'text-[#475467] hover:bg-[#f7f8f9] hover:text-[#111827]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{s.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Documentation Content */}
      <article className="space-y-8 rounded-xl border border-[#e2e6ea] bg-white p-6 sm:p-8 lg:col-span-9">
        {/* Section 1: Overview */}
        <section id="doc-overview" className="scroll-mt-6 space-y-3 border-b border-[#eef1f4] pb-8">
          <p className="text-xs font-medium text-[#0f4c5c]">01. Introduction</p>
          <h1 className="font-display text-2xl font-semibold text-[#111827] sm:text-3xl">
            Fieldbridge Platform Documentation
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-[#475467]">
            Fieldbridge is an AI-assisted humanitarian coordination workspace built to connect non-governmental
            organizations (NGOs), philanthropic donors, equipment and logistics providers, and independent
            technical experts. Its primary purpose is identifying critical resource gaps on ongoing field
            initiatives, matching those gaps with the best-qualified partners, and optimizing scarce capital
            and specialist hours across the United Nations Sustainable Development Goals (SDGs).
          </p>
          <div className="grid grid-cols-1 gap-4 pt-3 sm:grid-cols-3">
            <div className="border-t border-[#e2e6ea] pt-3">
              <p className="text-xs font-semibold text-[#111827]">Gap Discovery</p>
              <p className="mt-1 text-xs leading-relaxed text-[#667085]">
                Transforms project briefs, budgets, and timelines into structured funding, equipment, expertise,
                and logistics gap records.
              </p>
            </div>
            <div className="border-t border-[#e2e6ea] pt-3">
              <p className="text-xs font-semibold text-[#111827]">Transparent Matching</p>
              <p className="mt-1 text-xs leading-relaxed text-[#667085]">
                Scores candidates across four user-weighted dimensions: skills fit, geographic proximity, past
                contribution evidence, and real-time capacity.
              </p>
            </div>
            <div className="border-t border-[#e2e6ea] pt-3">
              <p className="text-xs font-semibold text-[#111827]">Constrained Allocation</p>
              <p className="mt-1 text-xs leading-relaxed text-[#667085]">
                Builds multi-project transfer plans bounded strictly by partner USD pools and available hours
                before human coordinators commit changes.
              </p>
            </div>
          </div>
        </section>

        {/* Section 2: User Guides */}
        <section id="doc-guides" className="scroll-mt-6 space-y-4 border-b border-[#eef1f4] pb-8">
          <p className="text-xs font-medium text-[#0f4c5c]">02. Stakeholder Playbooks</p>
          <h2 className="font-display text-xl font-semibold text-[#111827]">
            User Guides by Role
          </h2>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div className="rounded-lg bg-[#f7f8f9] p-4">
              <h3 className="font-display text-sm font-semibold text-[#111827]">For NGO Leads</h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[#475467]">
                <li>Open <strong>Projects & Gaps</strong> and click <strong>New Project</strong> to log budget, target beneficiaries, SDGs, and existing resources.</li>
                <li>Click <strong>Run AI Gap Analysis</strong> to detect overlooked bottlenecks across funding, equipment, expertise, or freight.</li>
                <li>Review suggested gaps, select the relevant ones, and add them directly to the project backlog.</li>
                <li>Use <strong>Match Gap</strong> to send a critical blocker straight to the Smart Matching Engine and update milestones as delivery advances.</li>
              </ol>
            </div>

            <div className="rounded-lg bg-[#f7f8f9] p-4">
              <h3 className="font-display text-sm font-semibold text-[#111827]">For Donors & Foundations</h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[#475467]">
                <li>Register your unallocated grant pool, target regions, and SDG mandate inside <strong>Directory</strong>.</li>
                <li>Review real-time capital shortfalls and SDG funding distribution on the <strong>Overview</strong> dashboard.</li>
                <li>Generate an <strong>Executive Impact Brief</strong> to pinpoint at-risk regions before allocating tranches.</li>
                <li>Preview multi-project allocation efficiency inside <strong>Auto-Allocation</strong> filtered to your priority SDG.</li>
              </ol>
            </div>

            <div className="rounded-lg bg-[#f7f8f9] p-4">
              <h3 className="font-display text-sm font-semibold text-[#111827]">For Resource & Logistics Providers</h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[#475467]">
                <li>Log warehouse inventory, hardware kits, freight capacity, and regional customs hubs in your profile.</li>
                <li>Filter the <strong>Projects & Gaps</strong> workspace to locate active equipment or last-mile logistics shortages.</li>
                <li>Track approved dispatch commitments inside the <strong>Collaboration Match Pipeline</strong>.</li>
                <li>Completed transfers automatically increment reliability and past contribution records used by the matcher.</li>
              </ol>
            </div>

            <div className="rounded-lg bg-[#f7f8f9] p-4">
              <h3 className="font-display text-sm font-semibold text-[#111827]">For Technical Experts</h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[#475467]">
                <li>List domain specializations (e.g., SCADA telemetry, FHIR interoperability, passive cooling) and quarterly hours.</li>
                <li>Review past project outcomes inside your profile—the Smart Matching Engine cites these directly as evidence.</li>
                <li>Accept connections approved by NGO leads and log committed hours through the allocation ledger.</li>
                <li>Track remaining availability automatically as engagements are committed across multiple field sites.</li>
              </ol>
            </div>
          </div>
        </section>

        {/* Section 3: AI Modules & Methodology */}
        <section id="doc-ai-modules" className="scroll-mt-6 space-y-4 border-b border-[#eef1f4] pb-8">
          <p className="text-xs font-medium text-[#0f4c5c]">03. Intelligence Layer</p>
          <h2 className="font-display text-xl font-semibold text-[#111827]">
            AI Modules & Models Used
          </h2>
          <p className="text-sm leading-relaxed text-[#475467]">
            All AI capabilities execute exclusively server-side inside <span className="font-mono text-xs text-[#111827]">server/ai.ts</span> using the official{' '}
            <span className="font-mono text-xs text-[#111827]">@google/genai</span> SDK via the{' '}
            <strong>Interactions API</strong> (<span className="font-mono text-xs text-[#111827]">ai.interactions.create</span>). Every module uses structured JSON Schema outputs (<span className="font-mono text-xs text-[#111827]">response_format</span>) and deterministic post-processing guardrails.
          </p>

          <div className="overflow-x-auto rounded-lg border border-[#e2e6ea]">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] font-semibold text-[#344054]">
                  <th className="px-4 py-3">AI Module</th>
                  <th className="px-4 py-3">Model / API</th>
                  <th className="px-4 py-3">Endpoint</th>
                  <th className="px-4 py-3">Core Function & Guardrail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef1f4] text-[#475467]">
                <tr>
                  <td className="px-4 py-3 font-semibold text-[#111827]">Gap Identification Engine</td>
                  <td className="px-4 py-3 font-mono">gemini-helium<br /><span className="text-[10px] text-[#667085]">thinking: low</span></td>
                  <td className="px-4 py-3 font-mono">POST /api/ai/identify-gaps</td>
                  <td className="px-4 py-3">
                    Audits project summary, unfunded balance, timeline, and existing assets to return 3 non-duplicate structured gaps with USD estimates, skills, and UN SDG targets.
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-[#111827]">Smart Matching Engine</td>
                  <td className="px-4 py-3 font-mono">gemini-helium<br /><span className="text-[10px] text-[#667085]">thinking: medium</span></td>
                  <td className="px-4 py-3 font-mono">POST /api/ai/smart-match</td>
                  <td className="px-4 py-3">
                    Ranks top 4 donors, providers, or experts across Skills, Location, Track Record, and Capacity. Server verifies every partner ID exists and recomputes composite score deterministically from user weights.
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-[#111827]">Auto-Allocation Optimizer</td>
                  <td className="px-4 py-3 font-mono">gemini-helium<br /><span className="text-[10px] text-[#667085]">thinking: medium</span></td>
                  <td className="px-4 py-3 font-mono">POST /api/ai/auto-allocate</td>
                  <td className="px-4 py-3">
                    Produces a multi-project transfer plan honoring SDG priority filters and partner role alignment. Server clamps every USD and hour transfer strictly within available partner pool limits before commit.
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-semibold text-[#111827]">Executive Impact Brief</td>
                  <td className="px-4 py-3 font-mono">gemini-helium<br /><span className="text-[10px] text-[#667085]">thinking: low</span></td>
                  <td className="px-4 py-3 font-mono">POST /api/ai/impact-brief</td>
                  <td className="px-4 py-3">
                    Synthesizes live portfolio metrics, bottleneck SDGs, available liquidity, and at-risk projects into actionable coordinator briefs on demand.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="rounded-lg bg-[#f7f8f9] p-4">
            <h3 className="font-display text-sm font-semibold text-[#111827]">
              Smart Matching Scoring Equation
            </h3>
            <p className="mt-1.5 text-xs text-[#475467]">
              User-selected sliders are normalized on the server so weights always sum to 1.00. After the model
              assigns grounded 0–100 sub-scores based on partner skills, regional proximity, past contribution
              outcomes, and remaining availability, the server deterministically computes the final ranking:
            </p>
            <pre className="mt-2.5 overflow-x-auto rounded-md bg-[#111827] px-4 py-3 font-mono text-xs text-[#e5e7eb]">
              compositeScore = round(w_skills * S_skills + w_location * S_location + w_track * S_track + w_cap * S_cap)
            </pre>
          </div>
        </section>

        {/* Section 4: Architecture & API */}
        <section id="doc-architecture" className="scroll-mt-6 space-y-4 border-b border-[#eef1f4] pb-8">
          <p className="text-xs font-medium text-[#0f4c5c]">04. System Design</p>
          <h2 className="font-display text-xl font-semibold text-[#111827]">
            Architecture & Data Flow
          </h2>
          <p className="text-sm leading-relaxed text-[#475467]">
            Fieldbridge uses a full-stack React + TypeScript frontend served by an Express Node.js backend.
            Real-time analytics are computed dynamically from persisted records on every project creation,
            match approval, or committed allocation batch.
          </p>

          {/* Clean Inline SVG Architecture Diagram */}
          <div className="overflow-x-auto rounded-lg border border-[#e2e6ea] bg-[#fafbfc] p-4">
            <svg
              viewBox="0 0 760 210"
              className="w-full min-w-[600px]"
              role="img"
              aria-label="Fieldbridge system architecture diagram"
            >
              {/* Browser Client */}
              <rect x="20" y="55" width="185" height="100" rx="8" fill="#ffffff" stroke="#0f4c5c" strokeWidth="1.5" />
              <text x="112" y="88" textAnchor="middle" fontSize="13" fontWeight="600" fill="#111827" fontFamily="Public Sans, sans-serif">
                React Web Workspace
              </text>
              <text x="112" y="109" textAnchor="middle" fontSize="10.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                Recharts Analytics
              </text>
              <text x="112" y="126" textAnchor="middle" fontSize="10.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                Matching & Allocator UI
              </text>

              {/* Arrows Client <-> Express */}
              <line x1="205" y1="95" x2="278" y2="95" stroke="#0f4c5c" strokeWidth="1.5" />
              <polygon points="278,91 286,95 278,99" fill="#0f4c5c" />
              <line x1="286" y1="115" x2="213" y2="115" stroke="#667085" strokeWidth="1.2" strokeDasharray="4 3" />
              <polygon points="213,111 205,115 213,119" fill="#667085" />
              <text x="245" y="87" textAnchor="middle" fontSize="9.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                /api/*
              </text>

              {/* Express Server */}
              <rect x="286" y="40" width="195" height="130" rx="8" fill="#ffffff" stroke="#0f4c5c" strokeWidth="1.5" />
              <text x="383" y="72" textAnchor="middle" fontSize="13" fontWeight="600" fill="#111827" fontFamily="Public Sans, sans-serif">
                Express API Server
              </text>
              <text x="383" y="95" textAnchor="middle" fontSize="10.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                server.ts + server/ai.ts
              </text>
              <text x="383" y="114" textAnchor="middle" fontSize="10.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                Score Normalization
              </text>
              <text x="383" y="131" textAnchor="middle" fontSize="10.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                Atomic Pool Clamping
              </text>
              <text x="383" y="148" textAnchor="middle" fontSize="10.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                Metric Rollup Engine
              </text>

              {/* Arrows Express -> Gemini */}
              <line x1="481" y1="78" x2="554" y2="62" stroke="#0f4c5c" strokeWidth="1.5" />
              <polygon points="552,58 561,60 554,66" fill="#0f4c5c" />

              {/* Arrows Express -> Store */}
              <line x1="481" y1="132" x2="554" y2="148" stroke="#15803d" strokeWidth="1.5" />
              <polygon points="554,144 561,150 552,152" fill="#15803d" />

              {/* Gemini Box */}
              <rect x="561" y="25" width="178" height="72" rx="8" fill="#e6f0f2" stroke="#0f4c5c" strokeWidth="1.2" />
              <text x="650" y="54" textAnchor="middle" fontSize="12" fontWeight="600" fill="#0f4c5c" fontFamily="Public Sans, sans-serif">
                Gemini Interactions API
              </text>
              <text x="650" y="73" textAnchor="middle" fontSize="10" fill="#344054" fontFamily="IBM Plex Mono, monospace">
                model: gemini-helium
              </text>
              <text x="650" y="86" textAnchor="middle" fontSize="9.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                JSON Schema · store: false
              </text>

              {/* Persistent Store Box */}
              <rect x="561" y="114" width="178" height="72" rx="8" fill="#f0f7f2" stroke="#15803d" strokeWidth="1.2" />
              <text x="650" y="143" textAnchor="middle" fontSize="12" fontWeight="600" fill="#15803d" fontFamily="Public Sans, sans-serif">
                Persistent JSON Store
              </text>
              <text x="650" y="162" textAnchor="middle" fontSize="10" fill="#344054" fontFamily="IBM Plex Mono, monospace">
                Projects · Gaps · Partners
              </text>
              <text x="650" y="175" textAnchor="middle" fontSize="9.5" fill="#475467" fontFamily="IBM Plex Mono, monospace">
                Matches · Batch Ledger
              </text>
            </svg>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#e2e6ea]">
            <table className="w-full min-w-[580px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] font-semibold text-[#344054]">
                  <th className="px-4 py-2.5">Method & Path</th>
                  <th className="px-4 py-2.5">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef1f4] font-mono text-[11px] text-[#344054]">
                <tr><td className="px-4 py-2.5">GET /api/state</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Fetch projects, partners, matches, allocation history, and monthly chart series.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/projects</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Register a new ongoing NGO project and recompute network KPIs.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/projects/:id/gaps</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Persist manually entered or AI-identified resource gaps onto a project.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/partners</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Add a donor, resource provider, or technical expert to the directory.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/matches &amp; PATCH</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Create and advance matches through proposed, approved, allocated, or declined states.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/allocations/commit</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Atomically commit an allocation batch, update capacities, and append history.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/collaborations &amp; PATCH</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Initiate, edit, or delete draft multi-partner collaborations linked to projects, gaps, or marketplace listings.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/collaborations/:id/contributions/bulk-transition</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Send all draft proposals or atomically approve accepted contributions with partner capacity validation.</td></tr>
                <tr><td className="px-4 py-2.5">POST /api/collaborations/:id/milestones &amp; evidence</td><td className="px-4 py-2.5 font-sans text-xs text-[#475467]">Track delivery milestones, partner notes, completion reviews, and file/link evidence attachments.</td></tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 5: Governance & Transparency */}
        <section id="doc-governance" className="scroll-mt-6 space-y-3">
          <p className="text-xs font-medium text-[#0f4c5c]">05. Responsible Operations</p>
          <h2 className="font-display text-xl font-semibold text-[#111827]">
            Governance, Human Oversight & Privacy
          </h2>
          <ul className="space-y-2.5 text-sm leading-relaxed text-[#475467]">
            <li>
              <strong className="text-[#111827]">Human-in-the-Loop Commits:</strong> No AI module modifies funding balances, assigns partners, or commits resources automatically. Coordinators always review proposed gaps, ranked matches, and allocation transfers prior to saving.
            </li>
            <li>
              <strong className="text-[#111827]">Zero Server-Side Prompt Retention:</strong> Every <span className="font-mono text-xs text-[#111827]">ai.interactions.create</span> call passes <span className="font-mono text-xs text-[#111827]">store: false</span> so operational NGO records and donor allocations are never retained by the model API across calls.
            </li>
            <li>
              <strong className="text-[#111827]">Deterministic Financial Guardrails:</strong> All USD allocations, expert hours, and composite match scores are re-validated and clamped server-side so plans can never exceed a partner&apos;s declared capacity or reference unknown entities.
            </li>
            <li>
              <strong className="text-[#111827]">Transparent Error Handling:</strong> If the server cannot reach the Gemini API or receives an error/quota response, the UI reports the exact issue inline instead of displaying fabricated recommendations.
            </li>
          </ul>
        </section>
      </article>
    </div>
  );
}
