import type { Collaboration } from '../../types';
import {
  getCollabMetrics,
  getDueStatus,
  STATUS_LABELS,
  STATUS_TEXT_COLOR,
} from './collabUtils';

interface CollaborationPipelineBoardProps {
  collaborations: Collaboration[];
  selectedId: string | null;
  onSelect: (collabId: string) => void;
}

const COLUMNS: {
  id: string;
  title: string;
  subtitle: string;
  match: (c: Collaboration) => boolean;
}[] = [
  {
    id: 'initiation',
    title: 'Draft & Proposed',
    subtitle: 'Scoping & partner outreach',
    match: (c) => ['draft', 'proposed', 'accepted', 'declined'].includes(c.status),
  },
  {
    id: 'committed',
    title: 'Approved & Committed',
    subtitle: 'Capacity reserved',
    match: (c) => ['approved', 'committed'].includes(c.status),
  },
  {
    id: 'delivery',
    title: 'In Delivery',
    subtitle: 'Active execution & review',
    match: (c) => ['in_progress', 'partially_fulfilled', 'delivered', 'disputed'].includes(c.status),
  },
  {
    id: 'verified',
    title: 'Verified',
    subtitle: 'Completed & closed',
    match: (c) => ['verified', 'cancelled'].includes(c.status),
  },
];

export function CollaborationPipelineBoard({
  collaborations,
  selectedId,
  onSelect,
}: CollaborationPipelineBoardProps) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map((col) => {
        const items = collaborations.filter(col.match);
        const colValue = items.reduce((s, c) => s + getCollabMetrics(c).totalRequestedUsd, 0);
        return (
          <div
            key={col.id}
            className="flex flex-col rounded-xl border border-[#e2e6ea] bg-[#f4f6f8] p-3"
          >
            <div className="flex items-start justify-between gap-2 px-1 pb-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#111827]">{col.title}</h3>
                <p className="text-[11px] text-[#667085]">{col.subtitle}</p>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-xs font-semibold tabular-nums text-[#111827]">
                  {items.length}
                </div>
                {colValue > 0 ? (
                  <div className="font-mono text-[10px] tabular-nums text-[#667085]">
                    ${Math.round(colValue / 1000)}k
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex-1 space-y-2.5">
              {items.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#cbd2d9] bg-white/60 px-3 py-6 text-center text-[11px] text-[#667085]">
                  No coalitions in this stage
                </div>
              ) : (
                items.map((c) => {
                  const m = getCollabMetrics(c);
                  const due = getDueStatus(
                    c.expectedCompletionDate,
                    c.status === 'verified' || c.status === 'cancelled'
                  );
                  const selected = c.id === selectedId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelect(c.id)}
                      className={`w-full rounded-lg border bg-white p-3.5 text-left transition-colors ${
                        selected
                          ? 'border-[#0f4c5c] bg-[#f4f9fa]'
                          : 'border-[#e2e6ea] hover:border-[#94a3b8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-[#667085]">{c.code}</span>
                        <span className={`font-semibold ${STATUS_TEXT_COLOR[c.status]}`}>
                          {STATUS_LABELS[c.status]}
                        </span>
                      </div>
                      <h4 className="mt-1.5 font-display text-sm font-semibold leading-snug text-[#111827] line-clamp-2">
                        {c.title}
                      </h4>
                      <p className="mt-1 text-xs text-[#667085] truncate">{c.projectTitle}</p>

                      <div className="mt-3 flex items-center justify-between text-[11px] text-[#475467]">
                        <span>
                          {m.partnerCount} partner{m.partnerCount === 1 ? '' : 's'}
                          {' · '}
                          <span className="font-mono tabular-nums">
                            ${m.totalRequestedUsd.toLocaleString()}
                          </span>
                        </span>
                        <span className="font-mono font-medium tabular-nums">{c.progressPct}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e9edf1]">
                        <div
                          className="h-full rounded-full bg-[#0f4c5c]"
                          style={{ width: `${Math.min(100, c.progressPct)}%` }}
                        />
                      </div>

                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#eef1f4] pt-2 text-[11px]">
                        <span className={due.tone}>{due.label}</span>
                        {m.nextAction ? (
                          <span className="truncate font-medium text-[#0f4c5c]">
                            {m.nextAction.cta}
                          </span>
                        ) : (
                          <span className="text-[#667085]">On track</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
