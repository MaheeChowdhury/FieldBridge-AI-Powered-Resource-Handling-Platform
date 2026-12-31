import { useEffect, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { CollaborationContribution } from '../../types';

export interface ReasonModalState {
  contrib: CollaborationContribution;
  targetStatus: 'declined' | 'disputed';
  reason: string;
}

export interface CounterModalState {
  contrib: CollaborationContribution;
  amountUsd: string;
  hours: string;
  quantity: string;
  unit: string;
  expectedDeliveryDate: string;
  note: string;
}

export interface ReviseModalState {
  contrib: CollaborationContribution;
  amountUsd: string;
  hours: string;
  quantity: string;
  unit: string;
  expectedDeliveryDate: string;
  proposalMessage: string;
}

interface CollaborationDialogsProps {
  reasonModal: ReasonModalState | null;
  counterModal: CounterModalState | null;
  reviseModal: ReviseModalState | null;
  busyAction: boolean;
  onChangeReason: (next: ReasonModalState | null) => void;
  onSubmitReason: () => Promise<void>;
  onChangeCounter: (next: CounterModalState | null) => void;
  onSubmitCounter: (e: FormEvent) => Promise<void>;
  onChangeRevise: (next: ReviseModalState | null) => void;
  onSubmitRevise: (e: FormEvent) => Promise<void>;
}

export function CollaborationDialogs({
  reasonModal,
  counterModal,
  reviseModal,
  busyAction,
  onChangeReason,
  onSubmitReason,
  onChangeCounter,
  onSubmitCounter,
  onChangeRevise,
  onSubmitRevise,
}: CollaborationDialogsProps) {
  const anyOpen = Boolean(reasonModal || counterModal || reviseModal);

  useEffect(() => {
    if (!anyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onChangeReason(null);
        onChangeCounter(null);
        onChangeRevise(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anyOpen, onChangeReason, onChangeCounter, onChangeRevise]);

  return (
    <>
      {reasonModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onSubmitReason();
            }}
            className="w-full max-w-md space-y-4 rounded-xl border border-[#e2e6ea] bg-white p-6"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-[#111827]">
                {reasonModal.targetStatus === 'declined'
                  ? 'Decline Proposal'
                  : 'Flag Contribution Dispute'}
              </h3>
              <button
                type="button"
                onClick={() => onChangeReason(null)}
                aria-label="Close dialog"
                className="rounded-md p-1 text-[#667085] hover:bg-[#f1f3f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#667085]">
              {reasonModal.targetStatus === 'declined'
                ? 'Provide a clear reason so the coalition lead can revise terms or select an alternative partner.'
                : 'Describe the delivery or verification discrepancy for audit and resolution.'}
            </p>
            <textarea
              required
              autoFocus
              minLength={reasonModal.targetStatus === 'declined' ? 3 : 5}
              rows={3}
              value={reasonModal.reason}
              onChange={(e) => onChangeReason({ ...reasonModal, reason: e.target.value })}
              placeholder={
                reasonModal.targetStatus === 'declined'
                  ? 'e.g., Equipment committed to another emergency dispatch through Q2.'
                  : 'e.g., 2 of 4 delivered units failed field inspection.'
              }
              className="w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-xs text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => onChangeReason(null)}
                className="rounded-lg border border-[#cbd2d9] bg-white px-4 py-2 text-xs font-medium text-[#344054] hover:bg-[#f7f8f9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                Confirm
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {counterModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={onSubmitCounter}
            className="w-full max-w-lg space-y-4 rounded-xl border border-[#e2e6ea] bg-white p-6"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-[#111827]">
                  Submit Counter-Proposal
                </h3>
                <p className="mt-0.5 text-xs text-[#667085]">
                  Suggest alternative amounts, quantities, or delivery dates for {counterModal.contrib.partnerName}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChangeCounter(null)}
                aria-label="Close dialog"
                className="rounded-md p-1 text-[#667085] hover:bg-[#f1f3f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Amount (USD)</span>
                <input
                  type="number"
                  min={0}
                  value={counterModal.amountUsd}
                  onChange={(e) => onChangeCounter({ ...counterModal, amountUsd: e.target.value })}
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Hours</span>
                <input
                  type="number"
                  min={0}
                  value={counterModal.hours}
                  onChange={(e) => onChangeCounter({ ...counterModal, hours: e.target.value })}
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Quantity</span>
                <input
                  type="number"
                  min={0}
                  value={counterModal.quantity}
                  onChange={(e) => onChangeCounter({ ...counterModal, quantity: e.target.value })}
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Revised Date</span>
                <input
                  type="date"
                  required
                  value={counterModal.expectedDeliveryDate}
                  onChange={(e) =>
                    onChangeCounter({ ...counterModal, expectedDeliveryDate: e.target.value })
                  }
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 text-xs"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-[11px] font-medium text-[#475467]">Explanation</span>
              <textarea
                required
                minLength={5}
                rows={3}
                value={counterModal.note}
                onChange={(e) => onChangeCounter({ ...counterModal, note: e.target.value })}
                placeholder="Explain why these alternative terms work best..."
                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => onChangeCounter(null)}
                className="rounded-lg border border-[#cbd2d9] bg-white px-4 py-2 text-xs font-medium text-[#344054]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50"
              >
                Send Counter-Proposal
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {reviseModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={onSubmitRevise}
            className="w-full max-w-lg space-y-4 rounded-xl border border-[#e2e6ea] bg-white p-6"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-[#111827]">
                  Revise &amp; Resend Proposal
                </h3>
                <p className="mt-0.5 text-xs text-[#667085]">
                  Update requested terms for {reviseModal.contrib.partnerName} and resend.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChangeRevise(null)}
                aria-label="Close dialog"
                className="rounded-md p-1 text-[#667085] hover:bg-[#f1f3f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Amount (USD)</span>
                <input
                  type="number"
                  min={0}
                  value={reviseModal.amountUsd}
                  onChange={(e) => onChangeRevise({ ...reviseModal, amountUsd: e.target.value })}
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Hours</span>
                <input
                  type="number"
                  min={0}
                  value={reviseModal.hours}
                  onChange={(e) => onChangeRevise({ ...reviseModal, hours: e.target.value })}
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Quantity</span>
                <input
                  type="number"
                  min={0}
                  value={reviseModal.quantity}
                  onChange={(e) => onChangeRevise({ ...reviseModal, quantity: e.target.value })}
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-[#475467]">Expected Date</span>
                <input
                  type="date"
                  required
                  value={reviseModal.expectedDeliveryDate}
                  onChange={(e) =>
                    onChangeRevise({ ...reviseModal, expectedDeliveryDate: e.target.value })
                  }
                  className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 text-xs"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-[11px] font-medium text-[#475467]">Updated Proposal Message</span>
              <textarea
                rows={3}
                value={reviseModal.proposalMessage}
                onChange={(e) =>
                  onChangeRevise({ ...reviseModal, proposalMessage: e.target.value })
                }
                className="mt-0.5 w-full rounded-md border border-[#cbd2d9] px-2.5 py-1.5 text-xs"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => onChangeRevise(null)}
                className="rounded-lg border border-[#cbd2d9] bg-white px-4 py-2 text-xs font-medium text-[#344054]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction}
                className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50"
              >
                Resend Proposal
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
