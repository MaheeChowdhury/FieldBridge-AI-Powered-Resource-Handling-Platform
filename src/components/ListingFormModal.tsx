import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ROLE_LABELS, SDG_CATALOG } from '../sdgCatalog';
import type {
  AppState,
  EngagementModel,
  EquipmentCondition,
  HydratedResourceListing,
  Partner,
  ResourceCategoryId,
  ResourceListingStatus,
  WorkMode,
} from '../types';

interface ListingFormModalProps {
  open: boolean;
  partners: Partner[];
  authToken?: string | null;
  editingListing?: HydratedResourceListing | null;
  defaultCategory?: ResourceCategoryId;
  onClose: () => void;
  onSaved: (listing: HydratedResourceListing, nextState: AppState) => void;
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

export function ListingFormModal({
  open,
  partners,
  authToken,
  editingListing,
  defaultCategory = 'equipment',
  onClose,
  onSaved,
}: ListingFormModalProps) {
  const [categoryId, setCategoryId] = useState<ResourceCategoryId>(defaultCategory);
  const [partnerId, setPartnerId] = useState<string>(partners[0]?.id || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [region, setRegion] = useState('East Africa');
  const [country, setCountry] = useState('');
  const [sdgGoals, setSdgGoals] = useState<number[]>([6]);
  const [status, setStatus] = useState<ResourceListingStatus>('active');
  const [estimatedUnitValueUsd, setEstimatedUnitValueUsd] = useState('0');

  // Funding fields
  const [totalAmountUsd, setTotalAmountUsd] = useState('100000');
  const [minContributionUsd, setMinContributionUsd] = useState('10000');
  const [maxContributionUsd, setMaxContributionUsd] = useState('50000');
  const [geographicRestrictions, setGeographicRestrictions] = useState('');
  const [fundingConditions, setFundingConditions] = useState('');

  // Equipment fields
  const [equipmentName, setEquipmentName] = useState('');
  const [totalQuantity, setTotalQuantity] = useState('10');
  const [unitType, setUnitType] = useState('units');
  const [condition, setCondition] = useState<EquipmentCondition>('new');
  const [location, setLocation] = useState('');
  const [deliveryAvailable, setDeliveryAvailable] = useState(true);

  // Expertise fields
  const [specialization, setSpecialization] = useState('');
  const [totalHours, setTotalHours] = useState('80');
  const [engagementModel, setEngagementModel] = useState<EngagementModel>('hourly');
  const [experienceSummary, setExperienceSummary] = useState('');
  const [workMode, setWorkMode] = useState<WorkMode>('hybrid');
  const [geographicCoverage, setGeographicCoverage] = useState('');

  // Logistics fields
  const [transportType, setTransportType] = useState('');
  const [capacityLabel, setCapacityLabel] = useState('');
  const [maxShipmentCapacity, setMaxShipmentCapacity] = useState('20');
  const [maxShipmentUnit, setMaxShipmentUnit] = useState('tons');
  const [routes, setRoutes] = useState('');
  const [serviceRegions, setServiceRegions] = useState('East Africa');
  const [availableFrom, setAvailableFrom] = useState('2027-01-01');
  const [availableUntil, setAvailableUntil] = useState('2027-06-30');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingListing) {
      setCategoryId(editingListing.categoryId);
      setPartnerId(editingListing.partnerId);
      setTitle(editingListing.title);
      setDescription(editingListing.description);
      setRegion(editingListing.region);
      setCountry(editingListing.country);
      setSdgGoals(editingListing.sdgGoals);
      setStatus(editingListing.status);
      setEstimatedUnitValueUsd(String(editingListing.estimatedUnitValueUsd || 0));

      if (editingListing.fundingDetails) {
        setTotalAmountUsd(String(editingListing.fundingDetails.totalAmountUsd));
        setMinContributionUsd(String(editingListing.fundingDetails.minContributionUsd));
        setMaxContributionUsd(String(editingListing.fundingDetails.maxContributionUsd));
        setGeographicRestrictions(editingListing.fundingDetails.geographicRestrictions);
        setFundingConditions(editingListing.fundingDetails.fundingConditions);
      }
      if (editingListing.equipmentDetails) {
        setEquipmentName(editingListing.equipmentDetails.equipmentName);
        setTotalQuantity(String(editingListing.equipmentDetails.totalQuantity));
        setUnitType(editingListing.equipmentDetails.unitType);
        setCondition(editingListing.equipmentDetails.condition);
        setLocation(editingListing.equipmentDetails.location);
        setDeliveryAvailable(editingListing.equipmentDetails.deliveryAvailable);
      }
      if (editingListing.expertiseDetails) {
        setSpecialization(editingListing.expertiseDetails.specialization);
        setTotalHours(String(editingListing.expertiseDetails.totalHours));
        setEngagementModel(editingListing.expertiseDetails.engagementModel);
        setExperienceSummary(editingListing.expertiseDetails.experienceSummary);
        setWorkMode(editingListing.expertiseDetails.workMode);
        setGeographicCoverage(editingListing.expertiseDetails.geographicCoverage);
      }
      if (editingListing.logisticsDetails) {
        setTransportType(editingListing.logisticsDetails.transportType);
        setCapacityLabel(editingListing.logisticsDetails.capacityLabel);
        setMaxShipmentCapacity(String(editingListing.logisticsDetails.maxShipmentCapacity));
        setMaxShipmentUnit(editingListing.logisticsDetails.maxShipmentUnit);
        setRoutes(editingListing.logisticsDetails.routes);
        setServiceRegions(editingListing.logisticsDetails.serviceRegions.join(', '));
        setAvailableFrom(editingListing.logisticsDetails.availableFrom);
        setAvailableUntil(editingListing.logisticsDetails.availableUntil);
      }
    } else {
      setCategoryId(defaultCategory);
      const matchedPartner =
        partners.find((p) =>
          defaultCategory === 'funding'
            ? p.role === 'donor'
            : defaultCategory === 'expertise'
            ? p.role === 'expert'
            : p.role === 'provider'
        ) || partners[0];
      setPartnerId(matchedPartner?.id || '');
      setTitle('');
      setDescription('');
      setRegion('East Africa');
      setCountry('');
      setSdgGoals([6]);
      setStatus('active');
      setEstimatedUnitValueUsd(defaultCategory === 'expertise' ? '180' : '1000');
      setTotalAmountUsd('100000');
      setMinContributionUsd('10000');
      setMaxContributionUsd('50000');
      setGeographicRestrictions('');
      setFundingConditions('');
      setEquipmentName('');
      setTotalQuantity('10');
      setUnitType('units');
      setCondition('new');
      setLocation('');
      setDeliveryAvailable(true);
      setSpecialization('');
      setTotalHours('80');
      setEngagementModel('hourly');
      setExperienceSummary('');
      setWorkMode('hybrid');
      setGeographicCoverage('');
      setTransportType('');
      setCapacityLabel('');
      setMaxShipmentCapacity('20');
      setMaxShipmentUnit('tons');
      setRoutes('');
      setServiceRegions('East Africa');
      setAvailableFrom('2027-01-01');
      setAvailableUntil('2027-06-30');
    }
  }, [open, editingListing, defaultCategory, partners]);

  if (!open) return null;

  const toggleSdg = (id: number) => {
    setSdgGoals((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((x) => x !== id)
          : prev
        : prev.length < 6
        ? [...prev, id]
        : prev
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');

    const payload: Record<string, unknown> = {
      title: title.trim(),
      description: description.trim(),
      region,
      country: country.trim() || region,
      sdgGoals,
      status,
      estimatedUnitValueUsd: categoryId === 'funding' ? 1 : Number(estimatedUnitValueUsd) || 0,
    };

    if (!editingListing) {
      payload.categoryId = categoryId;
      if (partnerId) payload.partnerId = partnerId;
    }

    if (categoryId === 'funding') {
      payload.fundingDetails = {
        totalAmountUsd: Number(totalAmountUsd),
        minContributionUsd: Number(minContributionUsd),
        maxContributionUsd: Number(maxContributionUsd),
        geographicRestrictions: geographicRestrictions.trim() || 'Open to eligible regions',
        fundingConditions: fundingConditions.trim(),
      };
    } else if (categoryId === 'equipment') {
      payload.equipmentDetails = {
        equipmentName: equipmentName.trim() || title.trim(),
        totalQuantity: Number(totalQuantity),
        unitType: unitType.trim(),
        condition,
        location: location.trim(),
        deliveryAvailable,
      };
    } else if (categoryId === 'expertise') {
      payload.expertiseDetails = {
        specialization: specialization.trim(),
        totalHours: Number(totalHours),
        engagementModel,
        experienceSummary: experienceSummary.trim(),
        workMode,
        geographicCoverage: geographicCoverage.trim(),
      };
    } else {
      payload.logisticsDetails = {
        transportType: transportType.trim(),
        capacityLabel: capacityLabel.trim(),
        maxShipmentCapacity: Number(maxShipmentCapacity),
        maxShipmentUnit: maxShipmentUnit.trim() || 'tons',
        routes: routes.trim(),
        serviceRegions: serviceRegions
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        availableFrom,
        availableUntil,
      };
    }

    try {
      const url = editingListing
        ? `/api/marketplace/listings/${editingListing.id}`
        : '/api/marketplace/listings';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(url, {
        method: editingListing ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save listing.');
      }
      onSaved(data.listing, data.state);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save listing.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="listing-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#e2e6ea] bg-white">
        <div className="flex items-center justify-between border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 id="listing-modal-title" className="font-display text-lg font-semibold text-[#111827]">
              {editingListing ? `Edit Listing · ${editingListing.code}` : 'Publish Resource Listing'}
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              All submitted capacities and category requirements are validated on the server.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close listing form"
            className="rounded-lg p-1.5 text-[#667085] hover:bg-[#f1f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          ) : null}

          {/* Category Selector */}
          <div>
            <span className="text-xs font-medium text-[#344054]">Resource Category</span>
            <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-[#edf0f3] p-1 sm:grid-cols-4">
              {(
                [
                  { id: 'funding', label: 'Funding' },
                  { id: 'equipment', label: 'Equipment' },
                  { id: 'expertise', label: 'Expertise' },
                  { id: 'logistics', label: 'Logistics' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={Boolean(editingListing)}
                  onClick={() => setCategoryId(c.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-70 ${
                    categoryId === c.id
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#667085] hover:text-[#111827]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {!editingListing ? (
            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Provider Partner (from Directory)</span>
              <select
                value={partnerId}
                onChange={(e) => setPartnerId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.organization} ({ROLE_LABELS[p.role]})
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-[#344054]">Listing Title</span>
              <input
                type="text"
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Modular Solar Water Pumps (Batch A)"
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="text-xs font-medium text-[#344054]">Description</span>
              <textarea
                required
                minLength={10}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Summarize specifications, readiness, and eligible deployment contexts."
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Region</span>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-[#344054]">Country / Hub</span>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g., Kenya (Nairobi Hub)"
                className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              />
            </label>
          </div>

          {/* Category-Specific Fields */}
          <div className="space-y-4 border-t border-[#eef1f4] pt-4">
            <h3 className="font-display text-sm font-semibold text-[#111827]">
              {categoryId === 'funding'
                ? 'Funding Specifications'
                : categoryId === 'equipment'
                ? 'Equipment Specifications'
                : categoryId === 'expertise'
                ? 'Technical Expertise Details'
                : 'Logistics & Transport Details'}
            </h3>

            {categoryId === 'funding' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Available Amount (USD)</span>
                  <input
                    type="number"
                    required
                    min={1}
                    value={totalAmountUsd}
                    onChange={(e) => setTotalAmountUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Min Contribution (USD)</span>
                  <input
                    type="number"
                    required
                    min={1}
                    value={minContributionUsd}
                    onChange={(e) => setMinContributionUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Max Contribution (USD)</span>
                  <input
                    type="number"
                    required
                    min={1}
                    value={maxContributionUsd}
                    onChange={(e) => setMaxContributionUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block sm:col-span-3">
                  <span className="text-xs font-medium text-[#344054]">Geographic Restrictions</span>
                  <input
                    type="text"
                    value={geographicRestrictions}
                    onChange={(e) => setGeographicRestrictions(e.target.value)}
                    placeholder="e.g., East Africa and South Asia priority"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block sm:col-span-3">
                  <span className="text-xs font-medium text-[#344054]">Funding Conditions</span>
                  <input
                    type="text"
                    required
                    value={fundingConditions}
                    onChange={(e) => setFundingConditions(e.target.value)}
                    placeholder="e.g., Milestone reporting within 90 days of disbursement"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
              </div>
            ) : null}

            {categoryId === 'equipment' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-[#344054]">Equipment Name</span>
                  <input
                    type="text"
                    required
                    value={equipmentName}
                    onChange={(e) => setEquipmentName(e.target.value)}
                    placeholder="e.g., Solar UF-400 Membrane Skid"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Condition</span>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as EquipmentCondition)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827]"
                  >
                    <option value="new">New</option>
                    <option value="refurbished">Refurbished</option>
                    <option value="good">Good (Field-Tested)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Total Quantity</span>
                  <input
                    type="number"
                    required
                    min={1}
                    step={1}
                    value={totalQuantity}
                    onChange={(e) => setTotalQuantity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Unit Type</span>
                  <input
                    type="text"
                    required
                    value={unitType}
                    onChange={(e) => setUnitType(e.target.value)}
                    placeholder="skids, kits, units"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Est. Value / Unit (USD)</span>
                  <input
                    type="number"
                    min={0}
                    value={estimatedUnitValueUsd}
                    onChange={(e) => setEstimatedUnitValueUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-[#344054]">Warehouse / Storage Location</span>
                  <input
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g., Nairobi Regional Depot, Kenya"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="flex items-center gap-2 pt-6 text-xs font-medium text-[#344054]">
                  <input
                    type="checkbox"
                    checked={deliveryAvailable}
                    onChange={(e) => setDeliveryAvailable(e.target.checked)}
                    className="h-4 w-4 accent-[#0f4c5c]"
                  />
                  Delivery available
                </label>
              </div>
            ) : null}

            {categoryId === 'expertise' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-[#344054]">Technical Specialization</span>
                  <input
                    type="text"
                    required
                    value={specialization}
                    onChange={(e) => setSpecialization(e.target.value)}
                    placeholder="e.g., Microgrid Electrical Commissioning"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Available Hours</span>
                  <input
                    type="number"
                    required
                    min={1}
                    step={1}
                    value={totalHours}
                    onChange={(e) => setTotalHours(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Engagement Model</span>
                  <select
                    value={engagementModel}
                    onChange={(e) => setEngagementModel(e.target.value as EngagementModel)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827]"
                  >
                    <option value="hourly">Hourly Availability</option>
                    <option value="total">Total Engagement Pool</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Work Mode</span>
                  <select
                    value={workMode}
                    onChange={(e) => setWorkMode(e.target.value as WorkMode)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827]"
                  >
                    <option value="remote">Remote</option>
                    <option value="onsite">On-Site</option>
                    <option value="hybrid">Hybrid (Remote + On-Site)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Est. Value / Hr (USD)</span>
                  <input
                    type="number"
                    min={0}
                    value={estimatedUnitValueUsd}
                    onChange={(e) => setEstimatedUnitValueUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block sm:col-span-3">
                  <span className="text-xs font-medium text-[#344054]">Geographic Coverage</span>
                  <input
                    type="text"
                    required
                    value={geographicCoverage}
                    onChange={(e) => setGeographicCoverage(e.target.value)}
                    placeholder="e.g., East Africa on-site; Global remote"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block sm:col-span-3">
                  <span className="text-xs font-medium text-[#344054]">Relevant Experience</span>
                  <textarea
                    required
                    rows={2}
                    value={experienceSummary}
                    onChange={(e) => setExperienceSummary(e.target.value)}
                    placeholder="Summarize certifications, completed field projects, and outcomes."
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
              </div>
            ) : null}

            {categoryId === 'logistics' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="block sm:col-span-2">
                  <span className="text-xs font-medium text-[#344054]">Vehicle / Transport Type</span>
                  <input
                    type="text"
                    required
                    value={transportType}
                    onChange={(e) => setTransportType(e.target.value)}
                    placeholder="e.g., Refrigerated Container Truck"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Est. Cost / Unit (USD)</span>
                  <input
                    type="number"
                    min={0}
                    value={estimatedUnitValueUsd}
                    onChange={(e) => setEstimatedUnitValueUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Max Shipment Capacity</span>
                  <input
                    type="number"
                    required
                    min={0.1}
                    step="0.5"
                    value={maxShipmentCapacity}
                    onChange={(e) => setMaxShipmentCapacity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-sm tabular-nums text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Capacity Unit</span>
                  <input
                    type="text"
                    required
                    value={maxShipmentUnit}
                    onChange={(e) => setMaxShipmentUnit(e.target.value)}
                    placeholder="tons, pallets, trips"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Capacity Label</span>
                  <input
                    type="text"
                    required
                    value={capacityLabel}
                    onChange={(e) => setCapacityLabel(e.target.value)}
                    placeholder="e.g., 20 tons monthly"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block sm:col-span-3">
                  <span className="text-xs font-medium text-[#344054]">Available Routes</span>
                  <input
                    type="text"
                    required
                    value={routes}
                    onChange={(e) => setRoutes(e.target.value)}
                    placeholder="e.g., Mombasa Port → Nairobi → Lodwar"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block sm:col-span-1">
                  <span className="text-xs font-medium text-[#344054]">Service Regions</span>
                  <input
                    type="text"
                    required
                    value={serviceRegions}
                    onChange={(e) => setServiceRegions(e.target.value)}
                    placeholder="East Africa, Kenya"
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Available From</span>
                  <input
                    type="date"
                    required
                    value={availableFrom}
                    onChange={(e) => setAvailableFrom(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-xs text-[#111827]"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-[#344054]">Available Until</span>
                  <input
                    type="date"
                    required
                    value={availableUntil}
                    onChange={(e) => setAvailableUntil(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 font-mono text-xs text-[#111827]"
                  />
                </label>
              </div>
            ) : null}
          </div>

          {/* Eligible SDGs */}
          <div className="border-t border-[#eef1f4] pt-4">
            <span className="text-xs font-medium text-[#344054]">
              Eligible UN SDGs (select 1–6)
            </span>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SDG_CATALOG.map((sdg) => {
                const active = sdgGoals.includes(sdg.id);
                return (
                  <button
                    key={sdg.id}
                    type="button"
                    onClick={() => toggleSdg(sdg.id)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#0f4c5c] bg-[#e6f0f2] text-[#0f4c5c]'
                        : 'border-[#e2e6ea] bg-white text-[#475467] hover:border-[#cbd2d9]'
                    }`}
                  >
                    SDG {sdg.id}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Publish status */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#eef1f4] pt-4">
            <label className="flex items-center gap-2 text-xs text-[#344054]">
              <span>Status:</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ResourceListingStatus)}
                className="rounded-lg border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs font-medium text-[#111827]"
              >
                <option value="active">Active (Published)</option>
                <option value="draft">Draft</option>
                <option value="paused">Paused</option>
                <option value="deactivated">Deactivated</option>
              </select>
            </label>

            <div className="flex items-center gap-2">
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
                {busy ? 'Saving...' : editingListing ? 'Save Changes' : 'Publish Listing'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
