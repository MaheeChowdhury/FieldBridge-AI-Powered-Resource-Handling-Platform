import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Search } from 'lucide-react';
import { formatUsd, ROLE_LABELS, SDG_BY_ID } from '../sdgCatalog';
import type { AppState, StakeholderRole } from '../types';
import { PartnerAvatar } from './ProjectImage';

interface DirectoryViewProps {
  state: AppState;
  onOpenNewPartner: () => void;
  onViewPartnerListings?: (partnerId: string) => void;
  onViewPartnerCollaborations?: (partnerId: string) => void;
  onViewReliability?: () => void;
}

export function DirectoryView({
  state,
  onOpenNewPartner,
  onViewPartnerListings,
  onViewPartnerCollaborations,
  onViewReliability,
}: DirectoryViewProps) {
  const [roleFilter, setRoleFilter] = useState<'all' | StakeholderRole>('all');
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const regions = useMemo(
    () => Array.from(new Set(state.partners.map((p) => p.region))).sort(),
    [state.partners]
  );

  const activeListingsByPartner = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of state.resourceListings || []) {
      if (l.status !== 'active') continue;
      map.set(l.partnerId, (map.get(l.partnerId) || 0) + 1);
    }
    return map;
  }, [state.resourceListings]);

  const activeCollabsByPartner = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of state.collaborations || []) {
      if (c.status === 'cancelled' || c.status === 'declined') continue;
      const seen = new Set<string>();
      for (const ct of c.contributions) {
        if (!seen.has(ct.partnerId)) {
          seen.add(ct.partnerId);
          map.set(ct.partnerId, (map.get(ct.partnerId) || 0) + 1);
        }
      }
    }
    return map;
  }, [state.collaborations]);

  const evalCountByPartner = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of state.verifications || []) {
      if (['verified', 'partially_verified', 'rejected', 'disputed'].includes(v.status)) {
        map.set(v.partnerId, (map.get(v.partnerId) || 0) + 1);
      }
    }
    return map;
  }, [state.verifications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.partners.filter((p) => {
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      if (regionFilter !== 'all' && p.region !== regionFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.organization.toLowerCase().includes(q) ||
        p.region.toLowerCase().includes(q) ||
        p.skills.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [state.partners, roleFilter, regionFilter, search]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#667085]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search partners, skills, region..."
              className="w-60 rounded-lg border border-[#cbd2d9] bg-white py-2 pr-3 pl-9 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#edf0f3] p-1">
            {(['all', 'donor', 'provider', 'expert'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRoleFilter(r)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  roleFilter === r
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#667085] hover:text-[#111827]'
                }`}
              >
                {r === 'all' ? 'All' : r === 'donor' ? 'Donors' : r === 'provider' ? 'Providers' : 'Experts'}
              </button>
            ))}
          </div>

          <select
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
            aria-label="Filter by region"
            className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-xs font-medium text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
          >
            <option value="all">All Regions</option>
            {regions.map((reg) => (
              <option key={reg} value={reg}>
                {reg}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={onOpenNewPartner}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Partner
        </button>
      </div>

      {/* Partner Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#e2e6ea] bg-white p-10 text-center">
          <p className="text-sm font-medium text-[#111827]">No partners match these filters</p>
          <p className="mt-1 text-xs text-[#667085]">Reset filters or register a new stakeholder.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((partner) => {
            const expanded = expandedId === partner.id;
            return (
              <article
                key={partner.id}
                className="flex flex-col justify-between rounded-xl border border-[#e2e6ea] bg-white p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <PartnerAvatar
                        src={partner.avatarUrl}
                        name={partner.name}
                        role={partner.role}
                        sizeClass="h-12 w-12"
                      />
                      <div>
                        <div className="text-xs text-[#667085]">
                          {ROLE_LABELS[partner.role]} · {partner.country}
                        </div>
                        <h3 className="mt-0.5 font-display text-base font-semibold text-[#111827]">
                          {partner.name}
                        </h3>
                        <p className="text-xs text-[#475467]">{partner.organization}</p>
                      </div>
                    </div>

                    <div className="text-right font-mono text-xs tabular-nums">
                      {(evalCountByPartner.get(partner.id) || 0) >= 2 ? (
                        <>
                          <div className="font-semibold text-[#0f4c5c]">{partner.reliabilityPct}%</div>
                          <button
                            type="button"
                            onClick={() => onViewReliability?.()}
                            className="text-[11px] text-[#667085] hover:text-[#0f4c5c] hover:underline"
                          >
                            {evalCountByPartner.get(partner.id)} verified recs
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="font-sans text-[11px] font-medium text-[#667085]">
                            Insufficient history
                          </div>
                          <button
                            type="button"
                            onClick={() => onViewReliability?.()}
                            className="text-[10px] text-[#0f4c5c] hover:underline"
                          >
                            {evalCountByPartner.get(partner.id) || 0}/2 evaluated
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-[#475467]">{partner.summary}</p>

                  <div className="mt-3 grid grid-cols-2 gap-3 border-y border-[#eef1f4] py-3 text-xs">
                    <div>
                      <span className="text-[#667085]">Available Capacity</span>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums text-[#111827]">
                        {partner.availableUsd > 0 ? formatUsd(partner.availableUsd, true) : ''}
                        {partner.availableUsd > 0 && partner.availableHours > 0 ? ' · ' : ''}
                        {partner.availableHours > 0 ? `${partner.availableHours} hrs` : ''}
                        {partner.availableUsd === 0 && partner.availableHours === 0 ? 'Committed' : ''}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#667085]">SDG Mandate</span>
                      <div className="mt-0.5 font-medium text-[#111827]">
                        {partner.sdgFocus.map((id) => `SDG ${id}`).join(', ')}
                      </div>
                    </div>
                  </div>

                  <p className="mt-3 text-xs text-[#667085]">
                    <strong className="text-[#344054]">Skills:</strong> {partner.skills.join(' · ')}
                  </p>

                  {expanded ? (
                    <div className="mt-4 space-y-3 border-t border-[#eef1f4] pt-4 text-xs">
                      {partner.equipmentInventory && partner.equipmentInventory.length > 0 ? (
                        <div>
                          <p className="font-semibold text-[#111827]">Inventory on Standby</p>
                          <ul className="mt-1 list-disc pl-4 text-[#475467] space-y-0.5">
                            {partner.equipmentInventory.map((eq, i) => (
                              <li key={i}>{eq}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}

                      <div>
                        <p className="font-semibold text-[#111827]">Past Contribution Track Record</p>
                        {partner.pastContributions.length === 0 ? (
                          <p className="mt-1 text-[#667085]">New partner — no logged history yet.</p>
                        ) : (
                          <ul className="mt-1.5 space-y-2">
                            {partner.pastContributions.map((c, i) => (
                              <li key={i} className="rounded-lg bg-[#f7f8f9] px-3 py-2">
                                <div className="flex items-center justify-between font-medium text-[#111827]">
                                  <span>{c.projectTitle}</span>
                                  <span className="font-mono text-[11px] text-[#0f4c5c]">{c.valueLabel}</span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-[#667085]">
                                  {c.region} · SDG {c.sdg} ({SDG_BY_ID[c.sdg]?.shortName}) · {c.year}
                                </div>
                                <div className="mt-1 text-[#475467]">{c.outcome}</div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <p className="text-[#667085]">
                        Contact: <span className="font-mono text-[#111827]">{partner.email}</span> · Avg. response{' '}
                        {partner.responseTimeDays} days
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-3 text-xs">
                    <span
                      className={`font-medium capitalize ${
                        partner.availability === 'available'
                          ? 'text-[#15803d]'
                          : partner.availability === 'limited'
                          ? 'text-[#b45309]'
                          : 'text-[#667085]'
                      }`}
                    >
                      {partner.availability}
                    </span>
                    {activeListingsByPartner.get(partner.id) ? (
                      <button
                        type="button"
                        onClick={() => onViewPartnerListings?.(partner.id)}
                        className="font-medium text-[#0f4c5c] hover:underline whitespace-nowrap"
                      >
                        {activeListingsByPartner.get(partner.id)} marketplace listing
                        {activeListingsByPartner.get(partner.id) === 1 ? '' : 's'}
                      </button>
                    ) : null}
                    {activeCollabsByPartner.get(partner.id) ? (
                      <button
                        type="button"
                        onClick={() => onViewPartnerCollaborations?.(partner.id)}
                        className="font-medium text-[#0f4c5c] hover:underline whitespace-nowrap"
                      >
                        {activeCollabsByPartner.get(partner.id)} collaboration
                        {activeCollabsByPartner.get(partner.id) === 1 ? '' : 's'}
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : partner.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c5c] hover:underline"
                  >
                    {expanded ? (
                      <>
                        Hide history <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        Track record ({partner.pastContributions.length}) <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
