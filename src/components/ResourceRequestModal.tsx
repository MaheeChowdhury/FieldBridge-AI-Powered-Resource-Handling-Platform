import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { formatUsd, GAP_TYPE_LABELS } from '../sdgCatalog';
import type {
  AppState,
  HydratedResourceListing,
  HydratedResourceRequest,
  Project,
} from '../types';

interface ResourceRequestModalProps {
  open: boolean;
  listing: HydratedResourceListing | null;
  projects: Project[];
  authToken?: string | null;
  defaultProjectId?: string;
  defaultGapId?: string;
  onClose: () => void;
  onSubmitted: (request: HydratedResourceRequest, nextState: AppState) => void;
}

export function ResourceRequestModal({
  open,
  listing,
  projects,
  authToken,
  defaultProjectId,
  defaultGapId,
  onClose,
  onSubmitted,
}: ResourceRequestModalProps) {
  const [projectId, setProjectId] = useState(defaultProjectId || projects[0]?.id || '');
  const [gapId, setGapId] = useState(defaultGapId || '');
  const [requestedAmount, setRequestedAmount] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('2027-02-01');
  const [intendedUse, setIntendedUse] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !listing) return;
    setError('');
    const initialProj =
      (defaultProjectId && projects.find((p) => p.id === defaultProjectId)) || projects[0];
    setProjectId(initialProj?.id || '');
    const initialGap =
      defaultGapId && initialProj?.gaps.some((g) => g.id === defaultGapId)
        ? defaultGapId
        : initialProj?.gaps.find((g) => g.status !== 'fulfilled')?.id || '';
    setGapId(initialGap);

    if (listing.categoryId === 'funding' && listing.fundingDetails) {
      const suggested = Math.min(
        listing.availability.remainingCapacity,
        listing.fundingDetails.minContributionUsd
      );
      setRequestedAmount(String(suggested));
    } else if (listing.categoryId === 'equipment') {
      setRequestedAmount(String(Math.min(1, listing.availability.remainingCapacity)));
    } else if (listing.categoryId === 'expertise') {
      setRequestedAmount(String(Math.min(40, listing.availability.remainingCapacity)));
    } else {
      setRequestedAmount(String(Math.min(5, listing.availability.remainingCapacity)));
    }
    setExpectedDeliveryDate('2027-02-01');
    setIntendedUse('');
  }, [open, listing, projects, defaultProjectId, defaultGapId]);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === projectId) || projects[0],
    [projects, projectId]
  );

  if (!open || !listing) return null;

  const numericAmount = Number(requestedAmount) || 0;
  const estUsd =
    listing.categoryId === 'funding'
      ? Math.round(numericAmount)
      : Math.round(numericAmount * (listing.estimatedUnitValueUsd || 0));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/marketplace/requests', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          listingId: listing.id,
          projectId,
          gapId: gapId || undefined,
          requestedAmount: Number(requestedAmount),
          expectedDeliveryDate,
          intendedUse: intendedUse.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not submit request.');
      }
      onSubmitted(data.request, data.state);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#e2e6ea] bg-white">
        <div className="flex items-center justify-between border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 id="request-modal-title" className="font-display text-lg font-semibold text-[#111827]">
              Request Marketplace Resource
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              {listing.title} · {listing.provider.name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request modal"
            className="rounded-lg p-1.5 text-[#667085] hover:bg-[#f1f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          ) : null}

          <div className="flex items-center justify-between rounded-lg bg-[#f4f9fa] px-4 py-3 text-xs">
            <span className="text-[#475467]">Remaining Available Capacity</span>
            <span className="font-mono font-semibold tabular-nums text-[#0f4c5c]">
              {listing.categoryId === 'funding'
                ? formatUsd(listing.availability.remainingCapacity)
                : `${listing.availability.remainingCapacity.toLocaleString()} ${listing.availability.unit}`}
            </span>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-[#344054]">Target Project</span>
            <select
              required
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                const nextProj = projects.find((p) => p.id === e.target.value);
                setGapId(nextProj?.gaps.find((g) => g.status !== 'fulfilled')?.id || '');
              }}
              className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.country})
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-[#344054]">Relevant Project Gap</span>
            <select
              value={gapId}
              onChange={(e) => setGapId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            >
              <option value="">General project support (no specific gap)</option>
              {(activeProject?.gaps || []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title} — {GAP_TYPE_LABELS[g.type]} ({formatUsd(Math.max(0, g.estimatedValueUsd - g.fulfilledValueUsd))} left)
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-[#344054]">
                Required {listing.categoryId === 'funding' ? 'Amount (USD)' : `Quantity (${listing.availability.unit})`}
              </span>
              <input
                type="number"
                required
                min={listing.categoryId === 'funding' ? 1 : listing.categoryId === 'logistics' ? 0.1 : 1}
                step={listing.categoryId === 'logistics' ? '0.5' : '1'}
                max={listing.availability.remainingCapacity}
                value={requestedAmount}
                onChange={(e) => setRequestedAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
              {listing.categoryId === 'funding' && listing.fundingDetails ? (
                <span className="mt-1 block text-[11px] text-[#667085]">
                  Bounds: {formatUsd(listing.fundingDetails.minContributionUsd)} –{' '}
                  {formatUsd(listing.fundingDetails.maxContributionUsd)}
                </span>
              ) : null}
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Expected Delivery Date</span>
              <input
                type="date"
                required
                value={expectedDeliveryDate}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>
          </div>

          {estUsd > 0 ? (
            <p className="text-xs text-[#475467]">
              Estimated gap coverage upon approval:{' '}
              <span className="font-mono font-semibold tabular-nums text-[#111827]">
                {formatUsd(estUsd)}
              </span>
            </p>
          ) : null}

          <label className="block">
            <span className="text-xs font-medium text-[#344054]">Intended Use</span>
            <textarea
              required
              minLength={10}
              rows={3}
              value={intendedUse}
              onChange={(e) => setIntendedUse(e.target.value)}
              placeholder="Explain how this resource resolves the selected project gap and expected delivery timeline."
              className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
          </label>

          <p className="text-[11px] text-[#667085]">
            Submitting sends a pending request without deducting inventory. Capacity is reserved only when the provider approves.
          </p>

          <div className="flex items-center justify-end gap-2 border-t border-[#eef1f4] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#cbd2d9] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50"
            >
              {busy ? 'Submitting...' : 'Submit Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
