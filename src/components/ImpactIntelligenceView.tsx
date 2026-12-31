import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  formatNumber,
  formatRelativeDate,
  formatUsd,
  GAP_TYPE_LABELS,
  ROLE_LABELS,
} from '../sdgCatalog';
import type {
  AppState,
  ContributionVerification,
  GapType,
  ImpactDashboardSummary,
  PartnerReliabilityReport,
  ProjectImpactReport,
  VerificationEvidenceType,
  VerificationStatus,
} from '../types';

interface ImpactIntelligenceViewProps {
  state: AppState;
  initialProjectId?: string;
  initialTab?: 'overview' | 'verifications' | 'reports' | 'reliability';
  initialCollaborationId?: string;
  onRefreshState: (next: AppState) => void;
  onOpenProject?: (projectId: string) => void;
  onOpenCollaboration?: (collaborationId: string) => void;
}

type ImpactTab = 'overview' | 'verifications' | 'reports' | 'reliability';

const STATUS_META: Record<
  VerificationStatus,
  { label: string; textClass: string }
> = {
  not_submitted: { label: 'Not Submitted', textClass: 'text-[#667085]' },
  submitted: { label: 'Submitted', textClass: 'text-[#0f4c5c] font-semibold' },
  under_review: { label: 'Under Review', textClass: 'text-[#b45309] font-semibold' },
  partially_verified: { label: 'Partially Verified', textClass: 'text-[#b45309] font-semibold' },
  verified: { label: 'Verified', textClass: 'text-[#15803d] font-semibold' },
  rejected: { label: 'Rejected', textClass: 'text-[#b91c1c] font-semibold' },
  disputed: { label: 'Disputed', textClass: 'text-[#b91c1c] font-semibold' },
};

const EVIDENCE_TYPE_LABELS: Record<VerificationEvidenceType, string> = {
  delivery_confirmation: 'Delivery Confirmation',
  photograph: 'Field Photograph',
  supporting_document: 'Supporting Document',
  service_report: 'Service Completion Report',
  reference_link: 'Reference Record',
};

function formatContributionMeasure(
  type: GapType,
  amountUsd: number,
  hours: number,
  quantity: number,
  unit: string
): string {
  if (type === 'funding') return formatUsd(amountUsd);
  if (type === 'expertise') return `${hours.toLocaleString()} hrs (${formatUsd(amountUsd)})`;
  return `${quantity.toLocaleString()} ${unit} (${formatUsd(amountUsd)})`;
}

export function ImpactIntelligenceView({
  state,
  initialProjectId,
  initialTab,
  initialCollaborationId,
  onRefreshState,
  onOpenProject,
  onOpenCollaboration,
}: ImpactIntelligenceViewProps) {
  const [tab, setTab] = useState<ImpactTab>(initialTab || 'overview');
  const [summary, setSummary] = useState<ImpactDashboardSummary | null>(null);
  const [reliabilities, setReliabilities] = useState<PartnerReliabilityReport[]>([]);
  const [reportProjectId, setReportProjectId] = useState<string>(
    initialProjectId || state.projects[0]?.id || ''
  );
  const [projectReport, setProjectReport] = useState<ProjectImpactReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  // Verification Queue filters & selection
  const [statusFilter, setStatusFilter] = useState<'all' | VerificationStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | GapType>('all');
  const [collabFilterId, setCollabFilterId] = useState<string>(initialCollaborationId || '');
  const [selectedVerId, setSelectedVerId] = useState<string>(
    state.verifications?.[0]?.id || ''
  );

  // Evidence submission form state
  const [showEvidenceForm, setShowEvidenceForm] = useState(false);
  const [evKind, setEvKind] = useState<'link' | 'file'>('link');
  const [evType, setEvType] = useState<VerificationEvidenceType>('delivery_confirmation');
  const [evVisibility, setEvVisibility] = useState<'shared' | 'private'>('shared');
  const [evTitle, setEvTitle] = useState('');
  const [evDescription, setEvDescription] = useState('');
  const [evRef, setEvRef] = useState('');
  const [evUrl, setEvUrl] = useState('');
  const [evFile, setEvFile] = useState<{
    name: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [evDeliveredUsd, setEvDeliveredUsd] = useState('');
  const [evDeliveredHours, setEvDeliveredHours] = useState('');
  const [evDeliveredQty, setEvDeliveredQty] = useState('');
  const [evCompletionDate, setEvCompletionDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [evDelayReason, setEvDelayReason] = useState('');

  // Review action state
  const [reviewNote, setReviewNote] = useState('');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewVerifiedUsd, setReviewVerifiedUsd] = useState('');
  const [reviewVerifiedHours, setReviewVerifiedHours] = useState('');
  const [reviewVerifiedQty, setReviewVerifiedQty] = useState('');
  const [reviewBeneficiaries, setReviewBeneficiaries] = useState('');
  const [reviewBeneficiaryNote, setReviewBeneficiaryNote] = useState('');
  const [reviewExemptDelay, setReviewExemptDelay] = useState(false);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialProjectId && state.projects.some((p) => p.id === initialProjectId)) {
      setReportProjectId(initialProjectId);
    }
  }, [initialProjectId, state.projects]);

  useEffect(() => {
    if (initialCollaborationId) {
      setCollabFilterId(initialCollaborationId);
    }
  }, [initialCollaborationId]);

  const loadAnalytics = async () => {
    try {
      const [sumRes, relRes] = await Promise.all([
        fetch('/api/impact/summary'),
        fetch('/api/impact/partners/reliability'),
      ]);
      if (sumRes.ok) {
        setSummary(await sumRes.json());
      }
      if (relRes.ok) {
        const data = await relRes.json();
        setReliabilities(Array.isArray(data.partners) ? data.partners : []);
      }
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [state.verifications, state.projects, state.collaborations]);

  useEffect(() => {
    if (!reportProjectId) return;
    setReportLoading(true);
    fetch(`/api/impact/projects/${reportProjectId}/report`)
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as ProjectImpactReport;
      })
      .then((data) => setProjectReport(data))
      .finally(() => setReportLoading(false));
  }, [reportProjectId, state.verifications, state.collaborations, state.projects]);

  const verifications = state.verifications || [];

  const filteredVerifications = useMemo(() => {
    return verifications.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (typeFilter !== 'all' && v.contributionType !== typeFilter) return false;
      if (collabFilterId && v.collaborationId !== collabFilterId) return false;
      return true;
    });
  }, [verifications, statusFilter, typeFilter, collabFilterId]);

  const activeVerification: ContributionVerification | undefined =
    filteredVerifications.find((v) => v.id === selectedVerId) ||
    filteredVerifications[0];

  useEffect(() => {
    if (!activeVerification) return;
    setReviewVerifiedUsd(
      String(activeVerification.deliveredAmountUsd || activeVerification.committedAmountUsd || 0)
    );
    setReviewVerifiedHours(
      String(activeVerification.deliveredHours || activeVerification.committedHours || 0)
    );
    setReviewVerifiedQty(
      String(activeVerification.deliveredQuantity || activeVerification.committedQuantity || 0)
    );
    setReviewBeneficiaries(
      activeVerification.beneficiariesSupportedVerified
        ? String(activeVerification.beneficiariesSupportedVerified)
        : ''
    );
    setReviewBeneficiaryNote(activeVerification.beneficiaryEvidenceNote || '');
    setReviewExemptDelay(activeVerification.externalDelayExempt);
    setEvDeliveredUsd(String(activeVerification.deliveredAmountUsd || activeVerification.committedAmountUsd || 0));
    setEvDeliveredHours(String(activeVerification.deliveredHours || activeVerification.committedHours || 0));
    setEvDeliveredQty(String(activeVerification.deliveredQuantity || activeVerification.committedQuantity || 0));
    setEvDelayReason(activeVerification.delayReason || '');
    setReviewNote('');
    setReviewReason('');
  }, [activeVerification?.id]);

  const handleFileChange = (file: File | undefined) => {
    if (!file) {
      setEvFile(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setNotice({ kind: 'error', message: 'Selected file exceeds the 5 MB upload limit.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      setEvFile({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64: result,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitEvidence = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeVerification) return;
    setBusy(true);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        kind: evKind,
        evidenceType: evType,
        visibility: evVisibility,
        title: evTitle.trim(),
        description: evDescription.trim(),
        referenceInfo: evRef.trim(),
        actualCompletionDate: evCompletionDate,
        delayReason: evDelayReason.trim(),
        deliveredAmountUsd: Number(evDeliveredUsd) || 0,
        deliveredHours: Number(evDeliveredHours) || 0,
        deliveredQuantity: Number(evDeliveredQty) || 0,
      };
      if (evKind === 'link') {
        payload.url = evUrl.trim();
      } else if (evFile) {
        payload.originalFilename = evFile.name;
        payload.mimeType = evFile.mimeType;
        payload.contentBase64 = evFile.base64;
      }
      const res = await fetch(`/api/verifications/${activeVerification.id}/evidence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: 'error', message: data.error || 'Could not submit evidence.' });
        return;
      }
      if (data.state) onRefreshState(data.state);
      setEvTitle('');
      setEvDescription('');
      setEvRef('');
      setEvUrl('');
      setEvFile(null);
      setShowEvidenceForm(false);
      setNotice({
        kind: 'success',
        message: `Evidence submitted for ${activeVerification.code}. Awaiting independent coordinator review.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to submit evidence.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReviewAction = async (
    action: 'start_review' | 'verify' | 'partially_verify' | 'reject' | 'request_more_evidence' | 'dispute'
  ) => {
    if (!activeVerification) return;
    setBusy(true);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        action,
        note: reviewNote.trim(),
        reason: reviewReason.trim(),
        externalDelayExempt: reviewExemptDelay,
      };
      if (action === 'verify' || action === 'partially_verify') {
        payload.verifiedAmountUsd = Number(reviewVerifiedUsd) || 0;
        payload.verifiedHours = Number(reviewVerifiedHours) || 0;
        payload.verifiedQuantity = Number(reviewVerifiedQty) || 0;
        if (reviewBeneficiaries.trim() !== '') {
          payload.beneficiariesSupportedVerified = Math.max(0, Number(reviewBeneficiaries) || 0);
          payload.beneficiaryEvidenceNote = reviewBeneficiaryNote.trim();
        }
      }
      const res = await fetch(`/api/verifications/${activeVerification.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: 'error', message: data.error || 'Review action rejected.' });
        return;
      }
      if (data.state) onRefreshState(data.state);
      setReviewNote('');
      setReviewReason('');
      setNotice({
        kind: 'success',
        message: `Updated ${activeVerification.code} via "${action.replace(/_/g, ' ')}". Audit log recorded.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to submit verification review.',
      });
    } finally {
      setBusy(false);
    }
  };

  const sdgChartData = useMemo(() => {
    if (!summary) return [];
    return summary.sdgDistribution.map((s) => ({
      sdg: `SDG ${s.sdgId}`,
      Promised: Math.round(s.promisedUsd / 1000),
      Committed: Math.round(s.committedUsd / 1000),
      Delivered: Math.round(s.deliveredUsd / 1000),
      Verified: Math.round(s.verifiedUsd / 1000),
    }));
  }, [summary]);

  return (
    <div className="space-y-6">
      {/* Top Header & Segmented Tab Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#667085]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#0f4c5c]" />
            <span>Evidence-Backed Accountability</span>
            <span aria-hidden="true">·</span>
            <span>Promised → Committed → Delivered → Independently Verified</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#111827]">
            Verification &amp; Impact Intelligence
          </h1>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-[#e2e6ea] bg-[#f1f3f5] p-1">
          {(
            [
              { id: 'overview', label: 'Impact Dashboard' },
              { id: 'verifications', label: `Verification Queue (${verifications.length})` },
              { id: 'reports', label: 'Project Reports' },
              { id: 'reliability', label: 'Partner Reliability' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#667085] hover:text-[#111827]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {notice ? (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            notice.kind === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
          }`}
        >
          {notice.message}
        </div>
      ) : null}

      {/* TAB 1: IMPACT DASHBOARD */}
      {tab === 'overview' ? (
        !summary ? (
          <div className="h-64 animate-pulse rounded-xl border border-[#e2e6ea] bg-white" />
        ) : (
          <div className="space-y-6">
            {/* Primary 4-Column KPI Strip distinguishing Committed vs Verified */}
            <section className="grid grid-cols-1 divide-y divide-[#e2e6ea] rounded-xl border border-[#e2e6ea] bg-white sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
              <div className="p-5">
                <p className="text-xs font-medium text-[#667085]">Projects Supported</p>
                <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#111827]">
                  {summary.totalProjectsSupported}
                </p>
                <p className="mt-1 text-xs text-[#475467]">
                  {summary.activeCollaborations} active collaborations
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-[#667085]">Funding: Committed vs Verified</p>
                <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#15803d]">
                  {formatUsd(summary.totalVerifiedFundingUsd, true)}
                </p>
                <p className="mt-1 text-xs tabular-nums text-[#475467]">
                  Verified of {formatUsd(summary.totalCommittedFundingUsd, true)} committed
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-[#667085]">Project Fulfilment Rate</p>
                <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#0f4c5c]">
                  {summary.projectFulfilmentRatePct}%
                </p>
                <p className="mt-1 text-xs tabular-nums text-[#475467]">
                  {formatUsd(summary.totalVerifiedResourceUsd, true)} verified ·{' '}
                  {summary.committedCoverageRatePct}% committed
                </p>
              </div>
              <div className="p-5">
                <p className="text-xs font-medium text-[#667085]">Verified Beneficiaries Reached</p>
                <p className="mt-2 font-display text-3xl font-semibold tabular-nums text-[#111827]">
                  {summary.hasVerifiedBeneficiaryData && summary.beneficiariesVerifiedTotal !== null
                    ? formatNumber(summary.beneficiariesVerifiedTotal)
                    : 'Not verified'}
                </p>
                <p className="mt-1 text-xs tabular-nums text-[#667085]">
                  {formatNumber(summary.beneficiariesSelfReportedTotal, true)} reported ·{' '}
                  {formatNumber(summary.beneficiariesTargetTotal, true)} target
                </p>
              </div>
            </section>

            {/* Resource Category Breakdown: Equipment / Expertise / Logistics / Funding */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#e2e6ea] bg-white p-5">
                <p className="text-xs font-medium text-[#667085]">Funding Grants</p>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono text-lg font-semibold tabular-nums text-[#15803d]">
                    {formatUsd(summary.totalVerifiedFundingUsd, true)}
                  </span>
                  <span className="text-[11px] text-[#667085]">Verified</span>
                </div>
                <p className="mt-1 text-xs tabular-nums text-[#475467]">
                  {formatUsd(summary.totalCommittedFundingUsd, true)} committed
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e6ea] bg-white p-5">
                <p className="text-xs font-medium text-[#667085]">Equipment Delivered</p>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono text-lg font-semibold tabular-nums text-[#15803d]">
                    {summary.equipmentVerifiedQty.toLocaleString()} units
                  </span>
                  <span className="text-[11px] text-[#667085]">Verified</span>
                </div>
                <p className="mt-1 text-xs tabular-nums text-[#475467]">
                  {summary.equipmentDeliveredQty.toLocaleString()} units delivered (
                  {formatUsd(summary.equipmentVerifiedUsd, true)} verified)
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e6ea] bg-white p-5">
                <p className="text-xs font-medium text-[#667085]">Technical Expertise</p>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono text-lg font-semibold tabular-nums text-[#15803d]">
                    {summary.expertHoursVerified.toLocaleString()} hrs
                  </span>
                  <span className="text-[11px] text-[#667085]">Verified</span>
                </div>
                <p className="mt-1 text-xs tabular-nums text-[#475467]">
                  {summary.expertHoursDelivered.toLocaleString()} delivered ·{' '}
                  {summary.expertHoursCommitted.toLocaleString()} committed
                </p>
              </div>
              <div className="rounded-xl border border-[#e2e6ea] bg-white p-5">
                <p className="text-xs font-medium text-[#667085]">Logistics Contributions</p>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono text-lg font-semibold tabular-nums text-[#15803d]">
                    {summary.logisticsVerifiedCount}
                  </span>
                  <span className="text-[11px] text-[#667085]">Verified runs</span>
                </div>
                <p className="mt-1 text-xs tabular-nums text-[#475467]">
                  {summary.logisticsCompletedCount} completed · {summary.logisticsCommittedCount}{' '}
                  committed
                </p>
              </div>
            </section>

            {/* SDG-Wise Distribution Chart */}
            <section className="rounded-xl border border-[#e2e6ea] bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#111827]">
                    SDG Contribution Funnel ($k USD)
                  </h2>
                  <p className="mt-0.5 text-xs text-[#667085]">
                    Side-by-side comparison of promised gap targets, committed resources, reported deliveries, and independently verified outcomes.
                  </p>
                </div>
              </div>
              <div className="mt-5 h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sdgChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eceff3" vertical={false} />
                    <XAxis
                      dataKey="sdg"
                      tick={{ fontSize: 12, fill: '#475467' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: '#667085' }}
                      axisLine={false}
                      tickLine={false}
                      unit="k"
                    />
                    <Tooltip
                      formatter={(val: unknown) => [`$${val}k`, '']}
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #e2e6ea',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="Promised" fill="#cbd5e1" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Committed" fill="#0f4c5c" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Delivered" fill="#d97706" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Verified" fill="#15803d" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Verification Pipeline Counts + Recent Auditable Trail */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 xl:col-span-5">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  Verification Pipeline Breakdown
                </h2>
                <p className="mt-0.5 text-xs text-[#667085]">
                  Every committed contribution moves through independent review.
                </p>
                <dl className="mt-4 divide-y divide-[#eef1f4] text-sm">
                  {(
                    [
                      'not_submitted',
                      'submitted',
                      'under_review',
                      'partially_verified',
                      'verified',
                      'rejected',
                      'disputed',
                    ] as VerificationStatus[]
                  ).map((st) => (
                    <div key={st} className="flex items-center justify-between py-2.5">
                      <dt className={`text-xs ${STATUS_META[st].textClass}`}>
                        {STATUS_META[st].label}
                      </dt>
                      <dd className="flex items-center gap-3">
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#111827]">
                          {summary.verificationCounts[st] || 0}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setStatusFilter(st);
                            setTab('verifications');
                          }}
                          className="text-[11px] font-medium text-[#0f4c5c] hover:underline"
                        >
                          Inspect
                        </button>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 xl:col-span-7">
                <h2 className="font-display text-base font-semibold text-[#111827]">
                  Recent Verification Audit Trail
                </h2>
                <p className="mt-0.5 text-xs text-[#667085]">
                  Immutable log of evidence submissions, reviews, rejections, and verified approvals.
                </p>
                <ul className="mt-4 divide-y divide-[#eef1f4]">
                  {summary.recentAuditTrail.slice(0, 7).map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-start justify-between gap-4 py-3 first:pt-1"
                    >
                      <div className="min-w-0">
                        <div className="text-xs text-[#667085]">
                          <span className="font-mono font-semibold text-[#111827]">
                            {entry.verificationCode}
                          </span>{' '}
                          · {entry.partnerName} · {entry.action.replace(/_/g, ' ')}
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-[#344054]">
                          {entry.note}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#667085]">
                        {formatRelativeDate(entry.timestamp)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        )
      ) : null}

      {/* TAB 2: VERIFICATION QUEUE */}
      {tab === 'verifications' ? (
        <div className="space-y-4">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e2e6ea] bg-white p-4">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | VerificationStatus)}
              aria-label="Filter by verification status"
              className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
            >
              <option value="all">All Statuses</option>
              {(Object.keys(STATUS_META) as VerificationStatus[]).map((st) => (
                <option key={st} value={st}>
                  {STATUS_META[st].label}
                </option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | GapType)}
              aria-label="Filter by contribution category"
              className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] focus:border-[#0f4c5c] focus:outline-none"
            >
              <option value="all">All Categories</option>
              {(Object.keys(GAP_TYPE_LABELS) as GapType[]).map((t) => (
                <option key={t} value={t}>
                  {GAP_TYPE_LABELS[t]}
                </option>
              ))}
            </select>

            {collabFilterId ? (
              <button
                type="button"
                onClick={() => setCollabFilterId('')}
                className="text-xs font-semibold text-[#0f4c5c] hover:underline"
              >
                Clear collaboration filter
              </button>
            ) : null}

            <span className="ml-auto text-xs text-[#667085]">
              {filteredVerifications.length} record{filteredVerifications.length === 1 ? '' : 's'} ·
              Independent review required (no AI auto-verification)
            </span>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Queue List */}
            <div className="space-y-2.5 lg:col-span-5">
              {filteredVerifications.length === 0 ? (
                <div className="rounded-xl border border-[#e2e6ea] bg-white p-8 text-center text-xs text-[#667085]">
                  No verification records match these filters.
                </div>
              ) : (
                filteredVerifications.map((rec) => {
                  const active = activeVerification?.id === rec.id;
                  const meta = STATUS_META[rec.status];
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => {
                        setSelectedVerId(rec.id);
                        setShowEvidenceForm(false);
                        setNotice(null);
                      }}
                      className={`w-full rounded-xl border p-4 text-left transition-colors ${
                        active
                          ? 'border-[#0f4c5c] bg-[#f4f9fa]'
                          : 'border-[#e2e6ea] bg-white hover:bg-[#fafbfc]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono font-semibold text-[#475467]">
                          {rec.code} · {rec.collaborationCode}
                        </span>
                        <span className={meta.textClass}>{meta.label}</span>
                      </div>
                      <h3 className="mt-1 font-display text-sm font-semibold text-[#111827]">
                        {rec.partnerName}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#475467]">{rec.projectTitle}</p>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#667085]">
                        <span>{GAP_TYPE_LABELS[rec.contributionType]} · {rec.committedLabel}</span>
                        <span className="inline-flex items-center gap-1 font-mono">
                          {rec.locked ? <Lock className="h-3 w-3 text-[#15803d]" /> : null}
                          {rec.evidence.length} ev
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Detail & Workflow Panel */}
            <div className="lg:col-span-7">
              {!activeVerification ? (
                <div className="rounded-xl border border-[#e2e6ea] bg-white p-8 text-center text-sm text-[#667085]">
                  Select a verification record to inspect evidence and audit history.
                </div>
              ) : (
                <div className="space-y-5 rounded-xl border border-[#e2e6ea] bg-white p-6">
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#eef1f4] pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#667085]">
                        <span className="font-mono font-semibold text-[#111827]">
                          {activeVerification.code}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{GAP_TYPE_LABELS[activeVerification.contributionType]}</span>
                        <span aria-hidden="true">·</span>
                        <span className={STATUS_META[activeVerification.status].textClass}>
                          {STATUS_META[activeVerification.status].label}
                        </span>
                        {activeVerification.locked ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#15803d]">
                            <Lock className="h-3 w-3" /> Locked Verified Record
                          </span>
                        ) : null}
                      </div>
                      <h2 className="mt-1 font-display text-lg font-semibold text-[#111827]">
                        {activeVerification.partnerName} — {activeVerification.committedLabel}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#475467]">
                        Project:{' '}
                        {onOpenProject ? (
                          <button
                            type="button"
                            onClick={() => onOpenProject(activeVerification.projectId)}
                            className="font-medium text-[#0f4c5c] hover:underline"
                          >
                            {activeVerification.projectTitle}
                          </button>
                        ) : (
                          activeVerification.projectTitle
                        )}{' '}
                        · Collaboration:{' '}
                        {onOpenCollaboration ? (
                          <button
                            type="button"
                            onClick={() => onOpenCollaboration(activeVerification.collaborationId)}
                            className="font-mono font-medium text-[#0f4c5c] hover:underline"
                          >
                            {activeVerification.collaborationCode}
                          </button>
                        ) : (
                          activeVerification.collaborationCode
                        )}
                      </p>
                    </div>
                    {!activeVerification.locked ? (
                      <button
                        type="button"
                        onClick={() => setShowEvidenceForm((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f4c5c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0a3642] whitespace-nowrap"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Submit Evidence
                      </button>
                    ) : null}
                  </div>

                  {/* Promised / Committed vs Delivered vs Verified Comparison */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-[#e2e6ea] bg-[#fafbfc] p-3">
                      <div className="text-[11px] font-medium text-[#667085]">Original Commitment</div>
                      <div className="mt-1 font-mono text-xs font-semibold text-[#111827]">
                        {formatContributionMeasure(
                          activeVerification.contributionType,
                          activeVerification.committedAmountUsd,
                          activeVerification.committedHours,
                          activeVerification.committedQuantity,
                          activeVerification.unit
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-[#667085]">
                        Due: {activeVerification.expectedDeliveryDate}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#e2e6ea] bg-[#fafbfc] p-3">
                      <div className="text-[11px] font-medium text-[#667085]">Reported Delivered</div>
                      <div className="mt-1 font-mono text-xs font-semibold text-[#b45309]">
                        {formatContributionMeasure(
                          activeVerification.contributionType,
                          activeVerification.deliveredAmountUsd,
                          activeVerification.deliveredHours,
                          activeVerification.deliveredQuantity,
                          activeVerification.unit
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-[#667085]">
                        Completed: {activeVerification.actualCompletionDate || 'Pending'}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] p-3">
                      <div className="text-[11px] font-medium text-[#166534]">Independently Verified</div>
                      <div className="mt-1 font-mono text-xs font-semibold text-[#15803d]">
                        {formatContributionMeasure(
                          activeVerification.contributionType,
                          activeVerification.verifiedAmountUsd,
                          activeVerification.verifiedHours,
                          activeVerification.verifiedQuantity,
                          activeVerification.unit
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-[#166534]">
                        {activeVerification.verifiedByName
                          ? `By ${activeVerification.verifiedByName}`
                          : 'Not yet verified'}
                      </div>
                    </div>
                  </div>

                  {activeVerification.delayReason ? (
                    <div className="flex items-start gap-2 rounded-lg border border-[#fde68a] bg-[#fffbeb] px-3 py-2 text-xs text-[#92400e]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        <strong>Delay note:</strong> {activeVerification.delayReason}{' '}
                        {activeVerification.externalDelayExempt
                          ? '(Marked external/exempt — excluded from reliability penalty)'
                          : ''}
                      </span>
                    </div>
                  ) : null}

                  {activeVerification.rejectionReason ? (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      <strong>Rejection reason:</strong> {activeVerification.rejectionReason}
                    </div>
                  ) : null}

                  {activeVerification.disputeReason ? (
                    <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                      <strong>Dispute note:</strong> {activeVerification.disputeReason}
                    </div>
                  ) : null}

                  {/* Evidence Submission Form */}
                  {showEvidenceForm && !activeVerification.locked ? (
                    <form
                      onSubmit={handleSubmitEvidence}
                      className="space-y-3 rounded-lg border border-[#0f4c5c]/30 bg-[#f4f9fa] p-4 text-xs"
                    >
                      <div className="font-semibold text-[#0f4c5c]">
                        Submit Partner Delivery Evidence
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <label className="block">
                          <span className="font-medium text-[#344054]">Attachment Type</span>
                          <select
                            value={evKind}
                            onChange={(e) => setEvKind(e.target.value as 'link' | 'file')}
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5"
                          >
                            <option value="link">External Reference Link</option>
                            <option value="file">File Upload (max 5 MB)</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="font-medium text-[#344054]">Evidence Category</span>
                          <select
                            value={evType}
                            onChange={(e) => setEvType(e.target.value as VerificationEvidenceType)}
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5"
                          >
                            {Object.entries(EVIDENCE_TYPE_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="font-medium text-[#344054]">Visibility</span>
                          <select
                            value={evVisibility}
                            onChange={(e) => setEvVisibility(e.target.value as 'shared' | 'private')}
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5"
                          >
                            <option value="shared">Shared (NGO &amp; Partners)</option>
                            <option value="private">Private (Verifier &amp; Owner Only)</option>
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block">
                          <span className="font-medium text-[#344054]">Title *</span>
                          <input
                            required
                            value={evTitle}
                            onChange={(e) => setEvTitle(e.target.value)}
                            placeholder="e.g. Signed delivery manifest"
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2.5 py-1.5"
                          />
                        </label>
                        <label className="block">
                          <span className="font-medium text-[#344054]">Reference / Serial #</span>
                          <input
                            value={evRef}
                            onChange={(e) => setEvRef(e.target.value)}
                            placeholder="e.g. WT-2026-8812"
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2.5 py-1.5"
                          />
                        </label>
                      </div>

                      {evKind === 'link' ? (
                        <label className="block">
                          <span className="font-medium text-[#344054]">Reference URL (http/https) *</span>
                          <input
                            required
                            type="url"
                            value={evUrl}
                            onChange={(e) => setEvUrl(e.target.value)}
                            placeholder="https://..."
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2.5 py-1.5"
                          />
                        </label>
                      ) : (
                        <label className="block">
                          <span className="font-medium text-[#344054]">
                            File (PDF, Image, TXT, CSV, JSON, Office — max 5 MB) *
                          </span>
                          <input
                            required
                            type="file"
                            onChange={(e) => handleFileChange(e.target.files?.[0])}
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1"
                          />
                        </label>
                      )}

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <label className="block">
                          <span className="font-medium text-[#344054]">Delivered USD</span>
                          <input
                            type="number"
                            min={0}
                            value={evDeliveredUsd}
                            onChange={(e) => setEvDeliveredUsd(e.target.value)}
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5 font-mono"
                          />
                        </label>
                        {activeVerification.contributionType === 'expertise' ? (
                          <label className="block">
                            <span className="font-medium text-[#344054]">Actual Hours</span>
                            <input
                              type="number"
                              min={0}
                              value={evDeliveredHours}
                              onChange={(e) => setEvDeliveredHours(e.target.value)}
                              className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5 font-mono"
                            />
                          </label>
                        ) : (
                          <label className="block">
                            <span className="font-medium text-[#344054]">
                              Delivered Qty ({activeVerification.unit})
                            </span>
                            <input
                              type="number"
                              min={0}
                              value={evDeliveredQty}
                              onChange={(e) => setEvDeliveredQty(e.target.value)}
                              className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5 font-mono"
                            />
                          </label>
                        )}
                        <label className="block">
                          <span className="font-medium text-[#344054]">Completion Date</span>
                          <input
                            type="date"
                            value={evCompletionDate}
                            onChange={(e) => setEvCompletionDate(e.target.value)}
                            className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5"
                          />
                        </label>
                      </div>

                      <label className="block">
                        <span className="font-medium text-[#344054]">Description / Delay Reason</span>
                        <input
                          value={evDescription}
                          onChange={(e) => setEvDescription(e.target.value)}
                          placeholder="Notes confirming handover condition or shipment details"
                          className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2.5 py-1.5"
                        />
                      </label>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowEvidenceForm(false)}
                          className="rounded border border-[#cbd2d9] bg-white px-3 py-1.5 font-medium text-[#475467]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={busy}
                          className="rounded bg-[#0f4c5c] px-3 py-1.5 font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50"
                        >
                          {busy ? 'Submitting...' : 'Submit for Review'}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {/* Submitted Evidence List */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[#111827]">
                      Attached Evidence ({activeVerification.evidence.length})
                    </h3>
                    {activeVerification.evidence.length === 0 ? (
                      <p className="text-xs text-[#667085]">
                        No delivery evidence submitted yet. Verification requires at least one attachment or reference record.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {activeVerification.evidence.map((ev) => (
                          <li
                            key={ev.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e2e6ea] bg-[#fafbfc] px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2 font-medium text-[#111827]">
                                <span>{ev.title}</span>
                                <span className="text-[11px] font-normal text-[#667085]">
                                  · {EVIDENCE_TYPE_LABELS[ev.evidenceType]}
                                </span>
                                {ev.visibility === 'private' ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#b45309]">
                                    <Lock className="h-3 w-3" /> Private
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-[11px] text-[#667085]">
                                {ev.referenceInfo ? `Ref: ${ev.referenceInfo} · ` : ''}
                                {ev.description || 'Submitted supporting evidence.'} · by{' '}
                                {ev.submittedByName}
                              </p>
                            </div>
                            {ev.kind === 'file' ? (
                              <a
                                href={`/api/verifications/${activeVerification.id}/evidence/${ev.id}/file`}
                                className="inline-flex items-center gap-1 font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Download
                              </a>
                            ) : ev.url ? (
                              <a
                                href={ev.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#0f4c5c] hover:underline whitespace-nowrap"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Open link
                              </a>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Independent Verification Review Panel */}
                  <div className="space-y-3 border-t border-[#eef1f4] pt-4 text-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="flex items-center gap-1.5 font-semibold text-[#111827]">
                        <FileCheck2 className="h-4 w-4 text-[#0f4c5c]" />
                        Coordinator Independent Review
                      </h3>
                      <span className="text-[11px] text-[#667085]">
                        AI cannot auto-verify contributions
                      </span>
                    </div>

                    {activeVerification.locked ? (
                      <div className="space-y-2 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] p-3">
                        <p className="text-[#166534]">
                          This record is independently verified and locked against silent overwrites.
                          To contest it, record a formal dispute reason below.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <input
                            value={reviewReason}
                            onChange={(e) => setReviewReason(e.target.value)}
                            placeholder="Reason for formal dispute..."
                            className="flex-1 rounded border border-[#cbd2d9] bg-white px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={busy || reviewReason.trim().length < 3}
                            onClick={() => handleReviewAction('dispute')}
                            className="rounded border border-[#b91c1c] bg-white px-3 py-1.5 font-semibold text-[#b91c1c] hover:bg-red-50 disabled:opacity-50"
                          >
                            Open Dispute
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-lg border border-[#e2e6ea] bg-[#fafbfc] p-4">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <label className="block">
                            <span className="font-medium text-[#344054]">Verified USD</span>
                            <input
                              type="number"
                              min={0}
                              value={reviewVerifiedUsd}
                              onChange={(e) => setReviewVerifiedUsd(e.target.value)}
                              className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5 font-mono"
                            />
                          </label>
                          {activeVerification.contributionType === 'expertise' ? (
                            <label className="block">
                              <span className="font-medium text-[#344054]">Verified Hours</span>
                              <input
                                type="number"
                                min={0}
                                value={reviewVerifiedHours}
                                onChange={(e) => setReviewVerifiedHours(e.target.value)}
                                className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5 font-mono"
                              />
                            </label>
                          ) : (
                            <label className="block">
                              <span className="font-medium text-[#344054]">
                                Verified Qty ({activeVerification.unit})
                              </span>
                              <input
                                type="number"
                                min={0}
                                value={reviewVerifiedQty}
                                onChange={(e) => setReviewVerifiedQty(e.target.value)}
                                className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5 font-mono"
                              />
                            </label>
                          )}
                          <label className="block">
                            <span className="font-medium text-[#344054]">Verified Beneficiaries</span>
                            <input
                              type="number"
                              min={0}
                              placeholder="Only if evidenced"
                              value={reviewBeneficiaries}
                              onChange={(e) => setReviewBeneficiaries(e.target.value)}
                              className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2 py-1.5 font-mono"
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <label className="block">
                            <span className="font-medium text-[#344054]">Review Note</span>
                            <input
                              value={reviewNote}
                              onChange={(e) => setReviewNote(e.target.value)}
                              placeholder="Verification findings or follow-up details"
                              className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2.5 py-1.5"
                            />
                          </label>
                          <label className="block">
                            <span className="font-medium text-[#344054]">Reject / Dispute Reason</span>
                            <input
                              value={reviewReason}
                              onChange={(e) => setReviewReason(e.target.value)}
                              placeholder="Required if rejecting or disputing"
                              className="mt-1 w-full rounded border border-[#cbd2d9] bg-white px-2.5 py-1.5"
                            />
                          </label>
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-[#475467]">
                          <input
                            type="checkbox"
                            checked={reviewExemptDelay}
                            onChange={(e) => setReviewExemptDelay(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[#0f4c5c]"
                          />
                          <span>
                            External / force-majeure delay (exclude from partner on-time penalty)
                          </span>
                        </label>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {activeVerification.status === 'submitted' ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleReviewAction('start_review')}
                              className="rounded border border-[#cbd2d9] bg-white px-3 py-1.5 font-medium text-[#111827] hover:bg-[#f1f3f5]"
                            >
                              Start Review
                            </button>
                          ) : null}
                          <button
                            type="button"
                            disabled={busy || activeVerification.evidence.length === 0}
                            onClick={() => handleReviewAction('verify')}
                            className="inline-flex items-center gap-1 rounded bg-[#15803d] px-3 py-1.5 font-semibold text-white hover:bg-[#166534] disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve &amp; Verify
                          </button>
                          <button
                            type="button"
                            disabled={busy || activeVerification.evidence.length === 0}
                            onClick={() => handleReviewAction('partially_verify')}
                            className="rounded border border-[#b45309] bg-white px-3 py-1.5 font-semibold text-[#b45309] hover:bg-[#fffbeb] disabled:opacity-50"
                          >
                            Partially Verify
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReviewAction('request_more_evidence')}
                            className="rounded border border-[#cbd2d9] bg-white px-3 py-1.5 font-medium text-[#344054] hover:bg-[#f1f3f5]"
                          >
                            Request More Evidence
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleReviewAction('reject')}
                            className="rounded border border-[#b91c1c] bg-white px-3 py-1.5 font-semibold text-[#b91c1c] hover:bg-red-50 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Auditable History */}
                  <div className="border-t border-[#eef1f4] pt-4">
                    <h3 className="text-xs font-semibold text-[#111827]">
                      Audit History ({activeVerification.auditLog.length})
                    </h3>
                    <ul className="mt-2 space-y-2">
                      {activeVerification.auditLog.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex flex-wrap items-start justify-between gap-2 border-l-2 border-[#e2e6ea] pl-3 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-[#111827]">
                              {entry.action.replace(/_/g, ' ')}
                            </span>{' '}
                            <span className="text-[#667085]">by {entry.actorName}</span>
                            <p className="mt-0.5 text-[#475467]">{entry.note}</p>
                          </div>
                          <span className="font-mono text-[11px] text-[#667085]">
                            {formatRelativeDate(entry.timestamp)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: PROJECT IMPACT REPORTS */}
      {tab === 'reports' ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e2e6ea] bg-white p-4">
            <label className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-[#344054]">Select Project Report:</span>
              <select
                value={reportProjectId}
                onChange={(e) => setReportProjectId(e.target.value)}
                className="rounded-lg border border-[#cbd2d9] bg-white px-3 py-1.5 text-sm font-medium text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
              >
                {state.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.country})
                  </option>
                ))}
              </select>
            </label>
            {projectReport ? (
              <span className="font-mono text-[11px] text-[#667085]">
                Generated {formatRelativeDate(projectReport.generatedAt)} · {projectReport.projectCode}
              </span>
            ) : null}
          </div>

          {reportLoading || !projectReport ? (
            <div className="h-64 animate-pulse rounded-xl border border-[#e2e6ea] bg-white" />
          ) : (
            <div className="space-y-5">
              {/* Totals Strip */}
              <section className="grid grid-cols-2 divide-y divide-[#e2e6ea] rounded-xl border border-[#e2e6ea] bg-white lg:grid-cols-5 lg:divide-x lg:divide-y-0">
                <div className="p-4">
                  <div className="text-[11px] text-[#667085]">Original Gap Target</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#111827]">
                    {formatUsd(projectReport.totals.gapsEstimatedUsd)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-[#667085]">Committed</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0f4c5c]">
                    {formatUsd(projectReport.totals.committedUsd)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-[#667085]">Reported Delivered</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#b45309]">
                    {formatUsd(projectReport.totals.deliveredUsd)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-[#166534]">Independently Verified</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#15803d]">
                    {formatUsd(projectReport.totals.verifiedUsd)}
                  </div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-[#667085]">Remaining Shortage</div>
                  <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#b91c1c]">
                    {formatUsd(projectReport.totals.remainingShortageUsd)}
                  </div>
                </div>
              </section>

              {/* Original Resource Gaps Table */}
              <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
                <div className="border-b border-[#e2e6ea] px-6 py-4">
                  <h2 className="font-display text-base font-semibold text-[#111827]">
                    Resource Gaps: Promised vs Committed vs Delivered vs Verified
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] text-[#667085]">
                        <th className="px-6 py-3 font-medium">Resource Gap</th>
                        <th className="px-4 py-3 text-right font-medium">Estimated</th>
                        <th className="px-4 py-3 text-right font-medium">Committed</th>
                        <th className="px-4 py-3 text-right font-medium">Delivered</th>
                        <th className="px-4 py-3 text-right font-medium">Verified</th>
                        <th className="px-6 py-3 text-right font-medium">Remaining</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef1f4]">
                      {projectReport.originalGaps.map((g) => (
                        <tr key={g.gapId}>
                          <td className="px-6 py-3">
                            <div className="font-medium text-[#111827]">{g.title}</div>
                            <div className="text-[11px] text-[#667085]">
                              {GAP_TYPE_LABELS[g.type]} · {g.severity} priority
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatUsd(g.estimatedUsd)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[#0f4c5c]">
                            {formatUsd(g.committedUsd)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-[#b45309]">
                            {formatUsd(g.deliveredUsd)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#15803d]">
                            {formatUsd(g.verifiedUsd)}
                          </td>
                          <td className="px-6 py-3 text-right font-mono tabular-nums text-[#b91c1c]">
                            {formatUsd(g.remainingShortageUsd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Beneficiary Outcomes + Participating Organizations */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                <section className="rounded-xl border border-[#e2e6ea] bg-white p-6 lg:col-span-5">
                  <h2 className="font-display text-base font-semibold text-[#111827]">
                    Beneficiary Outcomes
                  </h2>
                  <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                    <div className="rounded-lg bg-[#fafbfc] p-3">
                      <div className="text-[11px] text-[#667085]">Target</div>
                      <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                        {formatNumber(projectReport.beneficiaryOutcomes.target)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#fafbfc] p-3">
                      <div className="text-[11px] text-[#667085]">Reported</div>
                      <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#b45309]">
                        {formatNumber(projectReport.beneficiaryOutcomes.reportedReached)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#f0fdf4] p-3">
                      <div className="text-[11px] text-[#166534]">Verified</div>
                      <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-[#15803d]">
                        {projectReport.beneficiaryOutcomes.hasVerifiedEvidence &&
                        projectReport.beneficiaryOutcomes.verifiedReached !== null
                          ? formatNumber(projectReport.beneficiaryOutcomes.verifiedReached)
                          : '—'}
                      </div>
                    </div>
                  </div>
                  {projectReport.beneficiaryOutcomes.hasVerifiedEvidence ? (
                    <ul className="mt-4 space-y-2 text-xs">
                      {projectReport.beneficiaryOutcomes.evidenceNotes.map((n, i) => (
                        <li key={i} className="rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] p-3">
                          <div className="font-semibold text-[#166534]">
                            {n.count.toLocaleString()} verified beneficiaries · {n.verificationCode}
                          </div>
                          <div className="mt-0.5 text-[#344054]">{n.note}</div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-4 text-xs text-[#667085]">
                      No independently verified beneficiary counts submitted with evidence for this project yet. Reported counts are excluded from verified impact.
                    </p>
                  )}

                  <div className="mt-5 border-t border-[#eef1f4] pt-4">
                    <h3 className="text-xs font-semibold text-[#111827]">SDG Alignment</h3>
                    <div className="mt-2 space-y-2">
                      {projectReport.sdgAlignment.map((s) => (
                        <div key={s.sdgId} className="text-xs">
                          <span className="font-semibold" style={{ color: s.color }}>
                            SDG {s.sdgId}: {s.shortName}
                          </span>
                          <span className="text-[#667085]"> — {s.description}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                <section className="space-y-5 lg:col-span-7">
                  <div className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
                    <div className="border-b border-[#e2e6ea] px-6 py-4">
                      <h2 className="font-display text-base font-semibold text-[#111827]">
                        Participating Organizations
                      </h2>
                    </div>
                    {projectReport.participatingOrganizations.length === 0 ? (
                      <div className="p-6 text-xs text-[#667085]">
                        No committed contributions logged for this project yet.
                      </div>
                    ) : (
                      <table className="w-full border-collapse text-left text-xs">
                        <tbody className="divide-y divide-[#eef1f4]">
                          {projectReport.participatingOrganizations.map((org, i) => (
                            <tr key={`${org.partnerId}-${i}`}>
                              <td className="px-6 py-3">
                                <div className="font-medium text-[#111827]">{org.name}</div>
                                <div className="text-[11px] text-[#667085]">
                                  {org.organization} · {ROLE_LABELS[org.role]}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-[#475467]">{org.committedLabel}</td>
                              <td className={`px-6 py-3 text-right ${STATUS_META[org.verificationStatus].textClass}`}>
                                {STATUS_META[org.verificationStatus].label}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
                    <div className="border-b border-[#e2e6ea] px-6 py-4">
                      <h2 className="font-display text-base font-semibold text-[#111827]">
                        Completed Milestones ({projectReport.completedMilestones.length})
                      </h2>
                    </div>
                    {projectReport.completedMilestones.length === 0 ? (
                      <div className="p-6 text-xs text-[#667085]">
                        No completed milestones recorded yet.
                      </div>
                    ) : (
                      <ul className="divide-y divide-[#eef1f4] text-xs">
                        {projectReport.completedMilestones.map((m, i) => (
                          <li key={i} className="flex items-center justify-between gap-3 px-6 py-3">
                            <div>
                              <div className="font-medium text-[#111827]">{m.title}</div>
                              <div className="text-[11px] text-[#667085]">
                                {m.assignedTo} · {m.source} milestone · Due {m.dueDate}
                              </div>
                            </div>
                            <span
                              className={
                                m.hasEvidence
                                  ? 'font-semibold text-[#15803d]'
                                  : 'text-[#667085]'
                              }
                            >
                              {m.hasEvidence ? 'Evidenced' : 'Self-reported'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 4: PARTNER RELIABILITY */}
      {tab === 'reliability' ? (
        <div className="space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-[#e2e6ea] bg-[#f4f9fa] px-5 py-4 text-xs text-[#344054]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#0f4c5c]" />
            <div>
              <p className="font-semibold text-[#0f4c5c]">
                Transparent Evidence-Based Reliability Formula
              </p>
              <p className="mt-1">
                <strong>Score =</strong> Verified Completion Rate (40%) + On-Time Delivery Rate
                (30%, external/force-majeure delays excluded) + Fulfilment Accuracy (30%). Partners
                with fewer than <strong>2 independently evaluated verification records</strong> are
                marked <em>Insufficient history</em> instead of receiving an unsupported score.
              </p>
            </div>
          </div>

          <section className="overflow-hidden rounded-xl border border-[#e2e6ea] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#e2e6ea] bg-[#fafbfc] text-[#667085]">
                    <th className="px-6 py-3 font-medium">Partner</th>
                    <th className="px-4 py-3 text-right font-medium">Score</th>
                    <th className="px-4 py-3 font-medium">Assessment</th>
                    <th className="px-4 py-3 text-right font-medium">Completion</th>
                    <th className="px-4 py-3 text-right font-medium">On-Time</th>
                    <th className="px-4 py-3 text-right font-medium">Accuracy</th>
                    <th className="px-6 py-3 text-right font-medium">Records</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef1f4]">
                  {reliabilities.map((r) => (
                    <tr key={r.partnerId} className="hover:bg-[#fafbfc]">
                      <td className="px-6 py-3.5">
                        <div className="font-medium text-[#111827]">{r.partnerName}</div>
                        <div className="text-[11px] text-[#667085]">
                          {r.organization} · {ROLE_LABELS[r.role]}
                        </div>
                        {r.metrics.exemptExternalDelayCount > 0 ? (
                          <div className="mt-0.5 text-[11px] text-[#b45309]">
                            {r.metrics.exemptExternalDelayCount} external delay exempt
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums">
                        {r.hasSufficientHistory && r.reliabilityScore !== null ? (
                          <span className="text-[#0f4c5c]">{r.reliabilityScore}%</span>
                        ) : (
                          <span className="text-[#98a2b3]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={
                            r.statusLabel === 'Verified Reliable'
                              ? 'font-semibold text-[#15803d]'
                              : r.statusLabel === 'Developing'
                              ? 'font-semibold text-[#b45309]'
                              : r.statusLabel === 'Needs Attention'
                              ? 'font-semibold text-[#b91c1c]'
                              : 'text-[#667085]'
                          }
                        >
                          {r.statusLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#344054]">
                        {r.metrics.verifiedCompletionRate !== null
                          ? `${r.metrics.verifiedCompletionRate}%`
                          : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#344054]">
                        {r.metrics.onTimeDeliveryRate !== null
                          ? `${r.metrics.onTimeDeliveryRate}%`
                          : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#344054]">
                        {r.metrics.fulfilmentAccuracyPct !== null
                          ? `${r.metrics.fulfilmentAccuracyPct}%`
                          : '—'}
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#667085]">
                        {r.metrics.verifiedCount}v / {r.metrics.partiallyVerifiedCount}p /{' '}
                        {r.metrics.inFlightCount} active
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
