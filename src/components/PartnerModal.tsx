import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { SDG_CATALOG } from '../sdgCatalog';
import type { Partner, StakeholderRole } from '../types';

interface PartnerModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: Partial<Partner>) => Promise<void>;
}

const REGIONS = ['East Africa', 'West Africa', 'South Asia', 'Southeast Asia', 'Latin America', 'MENA', 'Global'];

export function PartnerModal({ open, onClose, onCreate }: PartnerModalProps) {
  const [name, setName] = useState('');
  const [organization, setOrganization] = useState('');
  const [role, setRole] = useState<StakeholderRole>('expert');
  const [region, setRegion] = useState('East Africa');
  const [country, setCountry] = useState('');
  const [email, setEmail] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [availableUsd, setAvailableUsd] = useState('0');
  const [availableHours, setAvailableHours] = useState('120');
  const [summary, setSummary] = useState('');
  const [sdgFocus, setSdgFocus] = useState<number[]>([6, 7]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const toggleSdg = (id: number) => {
    setSdgFocus((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 4 ? [...prev, id] : prev
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !organization.trim()) {
      setError('Name and organization are required.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const usd = Math.max(0, Number(availableUsd) || 0);
      const hrs = Math.max(0, Number(availableHours) || 0);
      const capacityLabel =
        role === 'expert'
          ? `${hrs} hrs available Q1`
          : role === 'donor'
          ? `$${Math.round(usd / 1000)}k unallocated pool`
          : `$${Math.round(usd / 1000)}k resource stock`;

      await onCreate({
        name: name.trim(),
        organization: organization.trim(),
        role,
        region,
        country: country.trim() || region,
        email: email.trim() || 'partners@fieldbridge.org',
        summary: summary.trim(),
        skills: skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        sdgFocus: sdgFocus.length > 0 ? sdgFocus : [17],
        availableUsd: role === 'expert' ? 0 : usd,
        availableHours: role === 'donor' ? 0 : hrs,
        capacityLabel,
        availability: 'available',
        completedCollaborations: 0,
      });
      setName('');
      setOrganization('');
      setSkillsText('');
      setSummary('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add partner.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-partner-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#e2e6ea] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 id="new-partner-title" className="font-display text-lg font-semibold text-[#111827]">
              Add Network Stakeholder
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Register a donor, resource provider, or technical expert for matching.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-2 text-[#667085] hover:bg-[#f1f3f5] hover:text-[#111827]"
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
            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Stakeholder Role</span>
              <select
                value={role}
                onChange={(e) => {
                  const r = e.target.value as StakeholderRole;
                  setRole(r);
                  if (r === 'donor') {
                    setAvailableUsd('150000');
                    setAvailableHours('0');
                  } else if (r === 'provider') {
                    setAvailableUsd('80000');
                    setAvailableHours('30');
                  } else {
                    setAvailableUsd('0');
                    setAvailableHours('120');
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                <option value="donor">Donor / Philanthropy</option>
                <option value="provider">Resource / Logistics Provider</option>
                <option value="expert">Technical Expert</option>
              </select>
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
              <span className="text-xs font-medium text-[#344054]">Full Name or Team</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Dr. Priya Nair"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Organization</span>
              <input
                type="text"
                required
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="e.g., Monsoon Energy Labs"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Country / Hub</span>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g., India"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Contact Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@organization.org"
                className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            {role !== 'expert' ? (
              <label className="block">
                <span className="text-xs font-medium text-[#344054]">Available Pool (USD)</span>
                <input
                  type="number"
                  min={0}
                  value={availableUsd}
                  onChange={(e) => setAvailableUsd(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                />
              </label>
            ) : null}

            {role !== 'donor' ? (
              <label className="block">
                <span className="text-xs font-medium text-[#344054]">Available Hours</span>
                <input
                  type="number"
                  min={0}
                  value={availableHours}
                  onChange={(e) => setAvailableHours(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 font-mono text-sm tabular-nums text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                />
              </label>
            ) : null}
          </div>

          <label className="block">
            <span className="text-xs font-medium text-[#344054]">
              Skills / Capabilities (comma-separated)
            </span>
            <input
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="Solar Energy, Battery Storage, Field Commissioning"
              className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-[#344054]">Brief Profile Summary</span>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Describe focus areas, logistics coverage, or past humanitarian impact..."
              className="mt-1.5 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
            />
          </label>

          <div>
            <span className="text-xs font-medium text-[#344054]">SDG Mandate (up to 4)</span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SDG_CATALOG.filter((g) => [2, 3, 4, 5, 6, 7, 9, 10, 11, 13, 17].includes(g.id)).map((sdg) => {
                const active = sdgFocus.includes(sdg.id);
                return (
                  <button
                    key={sdg.id}
                    type="button"
                    onClick={() => toggleSdg(sdg.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      active
                        ? 'border-[#0f4c5c] bg-[#0f4c5c] text-white'
                        : 'border-[#e2e6ea] bg-[#f7f8f9] text-[#475467] hover:text-[#111827]'
                    }`}
                  >
                    {sdg.id}. {sdg.shortName}
                  </button>
                );
              })}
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
              {submitting ? 'Adding...' : 'Add Stakeholder'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
