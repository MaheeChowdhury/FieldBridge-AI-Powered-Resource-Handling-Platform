import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { SDG_CATALOG } from '../sdgCatalog';
import type { Project } from '../types';

interface ProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: Partial<Project>) => Promise<void>;
}

const REGIONS = [
  'East Africa',
  'West Africa',
  'South Asia',
  'Southeast Asia',
  'Latin America',
  'MENA',
  'Global',
];

export function ProjectModal({ open, onClose, onCreate }: ProjectModalProps) {
  const [title, setTitle] = useState('');
  const [ngoName, setNgoName] = useState('');
  const [region, setRegion] = useState('East Africa');
  const [country, setCountry] = useState('');
  const [leadContact, setLeadContact] = useState('');
  const [budgetUsd, setBudgetUsd] = useState('250000');
  const [fundedUsd, setFundedUsd] = useState('95000');
  const [beneficiariesTarget, setBeneficiariesTarget] = useState('8000');
  const [timelineEnd, setTimelineEnd] = useState('2027-09-30');
  const [summary, setSummary] = useState('');
  const [existingText, setExistingText] = useState('');
  const [selectedSdgs, setSelectedSdgs] = useState<number[]>([6, 13]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const toggleSdg = (id: number) => {
    setSelectedSdgs((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !ngoName.trim()) {
      setError('Please enter both a project title and NGO organization name.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onCreate({
        title: title.trim(),
        ngoName: ngoName.trim(),
        region,
        country: country.trim() || region,
        leadContact: leadContact.trim() || 'Program Director',
        budgetUsd: Number(budgetUsd) || 150000,
        fundedUsd: Number(fundedUsd) || 0,
        beneficiariesTarget: Number(beneficiariesTarget) || 5000,
        beneficiariesReached: Math.round((Number(beneficiariesTarget) || 5000) * 0.15),
        timelineStart: new Date().toISOString().slice(0, 10),
        timelineEnd,
        summary: summary.trim(),
        sdgGoals: selectedSdgs.length > 0 ? selectedSdgs : [17],
        existingResources: existingText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setTitle('');
      setNgoName('');
      setCountry('');
      setLeadContact('');
      setSummary('');
      setExistingText('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#e2e6ea] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 id="new-project-title" className="font-display text-lg font-semibold text-[#111827]">
              Register Ongoing NGO Project
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Add project details to enable gap identification and partner matching.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-2 text-[#667085] transition-colors hover:bg-[#f1f3f5] hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-[#344054]">Project Title</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Coastal Mangrove Flood Barrier Restoration"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Lead NGO / Organization</span>
              <input
                type="text"
                required
                value={ngoName}
                onChange={(e) => setNgoName(e.target.value)}
                placeholder="e.g., Bay Delta Action Group"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Lead Contact</span>
              <input
                type="text"
                value={leadContact}
                onChange={(e) => setLeadContact(e.target.value)}
                placeholder="e.g., Nadia Rahman"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Region</span>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Country</span>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g., Bangladesh"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Total Budget (USD)</span>
              <input
                type="number"
                min={1000}
                value={budgetUsd}
                onChange={(e) => setBudgetUsd(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Already Funded (USD)</span>
              <input
                type="number"
                min={0}
                value={fundedUsd}
                onChange={(e) => setFundedUsd(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Target Beneficiaries</span>
              <input
                type="number"
                min={100}
                value={beneficiariesTarget}
                onChange={(e) => setBeneficiariesTarget(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Target Completion</span>
              <input
                type="date"
                value={timelineEnd}
                onChange={(e) => setTimelineEnd(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-[#344054]">Project Summary & Field Context</span>
            <textarea
              rows={3}
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Describe the field objective, beneficiaries, and primary execution blockers..."
              className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-[#344054]">
              Existing Secured Resources (one per line)
            </span>
            <textarea
              rows={2}
              value={existingText}
              onChange={(e) => setExistingText(e.target.value)}
              placeholder="Local community nursery secured&#10;District environmental permits approved"
              className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
          </label>

          <div>
            <span className="text-xs font-medium text-[#344054]">
              Aligned UN SDGs (select up to 4)
            </span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SDG_CATALOG.filter((g) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 17].includes(g.id)).map(
                (sdg) => {
                  const active = selectedSdgs.includes(sdg.id);
                  return (
                    <button
                      key={sdg.id}
                      type="button"
                      onClick={() => toggleSdg(sdg.id)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#0f4c5c] bg-[#0f4c5c] text-white'
                          : 'border-[#e2e6ea] bg-[#f7f8f9] text-[#475467] hover:border-[#cbd2d9] hover:text-[#111827]'
                      }`}
                    >
                      {sdg.id}. {sdg.shortName}
                    </button>
                  );
                }
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-[#e2e6ea] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#cbd2d9] bg-white px-4 py-2 text-sm font-medium text-[#344054] hover:bg-[#f7f8f9]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-sm font-medium text-white hover:bg-[#0a3642] disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Create Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
