import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { ROLE_LABELS } from '../sdgCatalog';
import type { AppState, Collaboration, GapType } from '../types';

export interface CollaborationSeedContext {
  projectId?: string;
  gapId?: string;
  matchId?: string;
  listingId?: string;
  title?: string;
  problemDescription?: string;
  requiredResources?: string;
  targetOutcomes?: string;
  partnerRows?: {
    partnerId: string;
    gapId?: string;
    listingId?: string;
    contributionType: GapType;
    amountUsd: number;
    hours: number;
    quantity: number;
    unit: string;
    expectedDeliveryDate: string;
    proposalMessage: string;
  }[];
}

interface CollaborationModalProps {
  open: boolean;
  state: AppState;
  authToken?: string | null;
  seedContext?: CollaborationSeedContext | null;
  onClose: () => void;
  onCreated: (collab: Collaboration, nextState: AppState) => void;
}

interface DraftPartnerRow {
  localId: string;
  partnerId: string;
  gapId?: string;
  listingId?: string;
  contributionType: GapType;
  amountUsd: string;
  hours: string;
  quantity: string;
  unit: string;
  expectedDeliveryDate: string;
  proposalMessage: string;
}

function defaultFutureDate(days = 35): string {
  const d = new Date(Date.now() + days * 86400_000);
  return d.toISOString().slice(0, 10);
}

export function CollaborationModal({
  open,
  state,
  authToken,
  seedContext,
  onClose,
  onCreated,
}: CollaborationModalProps) {
  const [projectId, setProjectId] = useState('');
  const [sourceGapId, setSourceGapId] = useState('');
  const [title, setTitle] = useState('');
  const [problemDescription, setProblemDescription] = useState('');
  const [requiredResources, setRequiredResources] = useState('');
  const [targetOutcomes, setTargetOutcomes] = useState('');
  const [expectedCompletionDate, setExpectedCompletionDate] = useState(defaultFutureDate(60));
  const [rows, setRows] = useState<DraftPartnerRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    const initialProj =
      state.projects.find((p) => p.id === seedContext?.projectId) || state.projects[0];
    setProjectId(initialProj?.id || '');
    const initialGap = initialProj?.gaps.find((g) => g.id === seedContext?.gapId);
    setSourceGapId(initialGap?.id || '');

    setTitle(
      seedContext?.title ||
        (initialGap
          ? `${initialProj?.title.split(' ').slice(0, 3).join(' ')} — ${initialGap.title}`
          : initialProj
          ? `${initialProj.title} Partner Coalition`
          : '')
    );
    setProblemDescription(
      seedContext?.problemDescription ||
        initialGap?.rationale ||
        initialProj?.summary ||
        ''
    );
    setRequiredResources(
      seedContext?.requiredResources ||
        (initialGap ? `${initialGap.quantityLabel} (${initialGap.type})` : '')
    );
    setTargetOutcomes(
      seedContext?.targetOutcomes ||
        (initialProj
          ? `Close priority resource gaps to advance ${initialProj.title} toward ${initialProj.beneficiariesTarget.toLocaleString()} target beneficiaries.`
          : '')
    );
    setExpectedCompletionDate(defaultFutureDate(60));

    if (seedContext?.partnerRows && seedContext.partnerRows.length > 0) {
      setRows(
        seedContext.partnerRows.map((r, i) => ({
          localId: `row-${Date.now()}-${i}`,
          partnerId: r.partnerId,
          gapId: r.gapId,
          listingId: r.listingId,
          contributionType: r.contributionType,
          amountUsd: String(r.amountUsd || ''),
          hours: String(r.hours || ''),
          quantity: String(r.quantity || ''),
          unit: r.unit,
          expectedDeliveryDate: r.expectedDeliveryDate || defaultFutureDate(35),
          proposalMessage: r.proposalMessage || '',
        }))
      );
    } else if (seedContext?.listingId) {
      const listing = state.resourceListings.find((l) => l.id === seedContext.listingId);
      if (listing) {
        setRows([
          {
            localId: `row-${Date.now()}-0`,
            partnerId: listing.partnerId,
            gapId: initialGap?.id,
            listingId: listing.id,
            contributionType: listing.categoryId,
            amountUsd:
              listing.categoryId === 'funding'
                ? String(listing.fundingDetails?.minContributionUsd || 25000)
                : String(listing.estimatedUnitValueUsd || 0),
            hours: listing.categoryId === 'expertise' ? '80' : '0',
            quantity: listing.categoryId === 'funding' ? '25000' : listing.categoryId === 'expertise' ? '80' : '1',
            unit:
              listing.categoryId === 'funding'
                ? 'USD'
                : listing.categoryId === 'expertise'
                ? 'hours'
                : listing.equipmentDetails?.unitType || listing.logisticsDetails?.maxShipmentUnit || 'units',
            expectedDeliveryDate: defaultFutureDate(35),
            proposalMessage: `Requesting support from your listing "${listing.title}" for ${initialProj?.title || 'our project'}.`,
          },
        ]);
      } else {
        setRows([]);
      }
    } else {
      setRows([]);
    }
  }, [open, seedContext, state.projects, state.resourceListings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const selectedProject = state.projects.find((p) => p.id === projectId);
  const totalDraftUsd = rows.reduce((s, r) => s + (Number(r.amountUsd) || 0), 0);
  const totalDraftHours = rows.reduce((s, r) => s + (Number(r.hours) || 0), 0);

  const addPartnerRow = () => {
    const firstUnused =
      state.partners.find((p) => !rows.some((r) => r.partnerId === p.id)) || state.partners[0];
    if (!firstUnused) return;
    const defaultType: GapType =
      firstUnused.role === 'donor' ? 'funding' : firstUnused.role === 'expert' ? 'expertise' : 'equipment';
    setRows((prev) => [
      ...prev,
      {
        localId: `row-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        partnerId: firstUnused.id,
        gapId: sourceGapId || undefined,
        contributionType: defaultType,
        amountUsd: defaultType === 'funding' ? '25000' : '0',
        hours: defaultType === 'expertise' ? '60' : '0',
        quantity: defaultType === 'funding' ? '25000' : defaultType === 'expertise' ? '60' : '1',
        unit: defaultType === 'funding' ? 'USD' : defaultType === 'expertise' ? 'hours' : 'units',
        expectedDeliveryDate: defaultFutureDate(35),
        proposalMessage: '',
      },
    ]);
  };

  const updateRow = (localId: string, patch: Partial<DraftPartnerRow>) => {
    setRows((prev) => prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)));
  };

  const removeRow = (localId: string) => {
    setRows((prev) => prev.filter((r) => r.localId !== localId));
  };

  const submit = async (sendImmediately: boolean) => {
    setError('');
    setBusy(true);
    try {
      const payload = {
        title,
        projectId,
        sourceGapId: sourceGapId || undefined,
        sourceMatchId: seedContext?.matchId,
        sourceListingId: seedContext?.listingId,
        problemDescription,
        requiredResources,
        targetOutcomes,
        expectedCompletionDate,
        sendImmediately,
        contributions: rows.map((r) => ({
          partnerId: r.partnerId,
          gapId: r.gapId || sourceGapId || undefined,
          listingId: r.listingId,
          contributionType: r.contributionType,
          amountUsd: Number(r.amountUsd) || 0,
          hours: Number(r.hours) || 0,
          quantity:
            Number(r.quantity) ||
            (r.contributionType === 'funding'
              ? Number(r.amountUsd) || 0
              : r.contributionType === 'expertise'
              ? Number(r.hours) || 0
              : 1),
          unit:
            r.unit.trim() ||
            (r.contributionType === 'funding'
              ? 'USD'
              : r.contributionType === 'expertise'
              ? 'hours'
              : 'units'),
          expectedDeliveryDate: r.expectedDeliveryDate,
          proposalMessage: r.proposalMessage,
        })),
      };

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/collaborations', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create collaboration.');
      onCreated(data.collaboration, data.state);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="collab-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[#e2e6ea] bg-white">
        <div className="flex items-center justify-between border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 id="collab-modal-title" className="font-display text-lg font-semibold text-[#111827]">
              Initiate Collaboration
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Coordinate multiple partners around a single project&apos;s resource gaps. Sending a proposal does not reserve capacity until approved.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-[#667085] hover:bg-[#f1f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-4 px-6 py-5">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-[#344054]">Collaboration Title</span>
              <input
                type="text"
                required
                minLength={4}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Turkana Solar Water Commissioning Coalition"
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Related Project</span>
              <select
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setSourceGapId('');
                }}
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                {state.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.country})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Primary Resource Gap (optional)</span>
              <select
                value={sourceGapId}
                onChange={(e) => setSourceGapId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                <option value="">General project collaboration</option>
                {(selectedProject?.gaps || []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} ({g.type})
                  </option>
                ))}
              </select>
            </label>

            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-[#344054]">Problem Description</span>
              <textarea
                required
                minLength={10}
                rows={2}
                value={problemDescription}
                onChange={(e) => setProblemDescription(e.target.value)}
                placeholder="Describe the field bottleneck and why multi-partner coordination is needed..."
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Required Resources</span>
              <input
                type="text"
                required
                value={requiredResources}
                onChange={(e) => setRequiredResources(e.target.value)}
                placeholder="e.g., 4 UF skids, 120 hrs engineering, $40k piping grant"
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Expected Completion Date</span>
              <input
                type="date"
                required
                value={expectedCompletionDate}
                onChange={(e) => setExpectedCompletionDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-[#344054]">Target Outcomes</span>
              <textarea
                required
                rows={2}
                value={targetOutcomes}
                onChange={(e) => setTargetOutcomes(e.target.value)}
                placeholder="Define measurable completion criteria and beneficiary outcomes..."
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>
          </div>

          {/* Multi-partner proposals */}
          <div className="border-t border-[#eef1f4] pt-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#111827]">Invited Partners &amp; Requested Contributions</h3>
                <p className="text-xs text-[#667085]">
                  Select one or more Directory partners and personalize each proposal request.
                </p>
              </div>
              <button
                type="button"
                onClick={addPartnerRow}
                className="inline-flex items-center gap-1 rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#0f4c5c] hover:bg-[#f4f9fa] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Partner
              </button>
            </div>

            {rows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#cbd2d9] bg-[#fafbfc] px-4 py-5 text-center text-xs text-[#667085]">
                No partners added yet. You can save as a Draft or add partners now to send proposals immediately.
              </div>
            ) : (
              <div className="space-y-3">
                {rows.map((row) => {
                  const selectedPartner = state.partners.find((p) => p.id === row.partnerId);
                  const reqUsd = Number(row.amountUsd) || 0;
                  const reqHours = Number(row.hours) || 0;
                  const overCapacity =
                    selectedPartner &&
                    ((row.contributionType === 'expertise' && reqHours > selectedPartner.availableHours) ||
                      (row.contributionType === 'funding' && reqUsd > selectedPartner.availableUsd));
                  return (
                  <div
                    key={row.localId}
                    className={`rounded-lg border p-3.5 space-y-2.5 ${
                      overCapacity ? 'border-amber-300 bg-amber-50/40' : 'border-[#e2e6ea] bg-[#fafbfc]'
                    }`}
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      <label className="block sm:col-span-5">
                        <span className="text-[11px] font-medium text-[#475467]">Partner</span>
                        <select
                          value={row.partnerId}
                          onChange={(e) => updateRow(row.localId, { partnerId: e.target.value })}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
                        >
                          {state.partners.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({ROLE_LABELS[p.role]})
                            </option>
                          ))}
                        </select>
                        {selectedPartner ? (
                          <span className="mt-1 block font-mono text-[10px] tabular-nums text-[#667085]">
                            Available: ${selectedPartner.availableUsd.toLocaleString()} · {selectedPartner.availableHours} hrs
                          </span>
                        ) : null}
                      </label>
                      <label className="block sm:col-span-3">
                        <span className="text-[11px] font-medium text-[#475467]">Resource Type</span>
                        <select
                          value={row.contributionType}
                          onChange={(e) => {
                            const nextType = e.target.value as GapType;
                            updateRow(row.localId, {
                              contributionType: nextType,
                              unit:
                                nextType === 'funding'
                                  ? 'USD'
                                  : nextType === 'expertise'
                                  ? 'hours'
                                  : 'units',
                            });
                          }}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
                        >
                          <option value="funding">Funding</option>
                          <option value="equipment">Equipment</option>
                          <option value="expertise">Expertise</option>
                          <option value="logistics">Logistics</option>
                        </select>
                      </label>
                      <label className="block sm:col-span-3">
                        <span className="text-[11px] font-medium text-[#475467]">Expected Date</span>
                        <input
                          type="date"
                          value={row.expectedDeliveryDate}
                          onChange={(e) => updateRow(row.localId, { expectedDeliveryDate: e.target.value })}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
                        />
                      </label>
                      <div className="flex items-end justify-end sm:col-span-1">
                        <button
                          type="button"
                          onClick={() => removeRow(row.localId)}
                          aria-label="Remove partner"
                          className="rounded-md p-1.5 text-[#667085] hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <label className="block">
                        <span className="text-[11px] font-medium text-[#475467]">Amount (USD)</span>
                        <input
                          type="number"
                          min={0}
                          value={row.amountUsd}
                          onChange={(e) => updateRow(row.localId, { amountUsd: e.target.value })}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#111827]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-medium text-[#475467]">Hours</span>
                        <input
                          type="number"
                          min={0}
                          value={row.hours}
                          onChange={(e) => updateRow(row.localId, { hours: e.target.value })}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#111827]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-medium text-[#475467]">Quantity</span>
                        <input
                          type="number"
                          min={0}
                          value={row.quantity}
                          onChange={(e) => updateRow(row.localId, { quantity: e.target.value })}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#111827]"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-medium text-[#475467]">Unit</span>
                        <input
                          type="text"
                          value={row.unit}
                          onChange={(e) => updateRow(row.localId, { unit: e.target.value })}
                          className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-[11px] font-medium text-[#475467]">Personalized Proposal Message</span>
                      <input
                        type="text"
                        value={row.proposalMessage}
                        onChange={(e) => updateRow(row.localId, { proposalMessage: e.target.value })}
                        placeholder="Explain how this partner's contribution unlocks the project milestone..."
                        className="mt-0.5 w-full rounded-md border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
                      />
                    </label>
                    {overCapacity ? (
                      <p className="text-[11px] font-medium text-amber-800">
                        Requested amount exceeds {selectedPartner.name}&apos;s currently available capacity. You can still send a draft or adjust terms before approval.
                      </p>
                    ) : null}
                  </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eef1f4] pt-4">
            <div className="font-mono text-[11px] tabular-nums text-[#475467]">
              {rows.length} partner{rows.length === 1 ? '' : 's'} · ${totalDraftUsd.toLocaleString()} · {totalDraftHours} hrs
            </div>
            <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#cbd2d9] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void submit(false)}
              className="rounded-lg border border-[#cbd2d9] bg-white px-4 py-2 text-xs font-semibold text-[#111827] hover:bg-[#f7f8f9] disabled:opacity-50 whitespace-nowrap"
            >
              Save as Draft
            </button>
            <button
              type="submit"
              disabled={busy || rows.length === 0}
              className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? 'Creating...' : 'Create & Send Proposals'}
            </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
