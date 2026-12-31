import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ROLE_LABELS } from '../sdgCatalog';
import type { AppState, AuthAccountSummary, AuthUser, StakeholderRole } from '../types';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (token: string, user: AuthUser, nextState?: AppState) => void;
}

type AuthTab = 'login' | 'claim' | 'register' | 'admin';

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [accounts, setAccounts] = useState<AuthAccountSummary[]>([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  // Admin status
  const [adminEnvConfigured, setAdminEnvConfigured] = useState(false);
  const [adminClaimed, setAdminClaimed] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [loadingAdminStatus, setLoadingAdminStatus] = useState(false);

  // Login / Claim fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Register fields
  const [regName, setRegName] = useState('');
  const [regOrg, setRegOrg] = useState('');
  const [regRole, setRegRole] = useState<StakeholderRole>('provider');
  const [regRegion, setRegRegion] = useState('East Africa');
  const [regCountry, setRegCountry] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setLoadingAccounts(true);
    fetch('/api/auth/accounts')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.accounts)) {
          setAccounts(d.accounts);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingAccounts(false));

    setLoadingAdminStatus(true);
    fetch('/api/auth/admin/status')
      .then((r) => r.json())
      .then((d) => {
        setAdminEnvConfigured(Boolean(d.envConfigured));
        setAdminClaimed(Boolean(d.claimed));
      })
      .catch(() => {})
      .finally(() => setLoadingAdminStatus(false));
  }, [open]);

  if (!open) return null;

  const unclaimed = accounts.filter((a) => !a.claimed);
  const adminNeedsSetup = !adminEnvConfigured && !adminClaimed;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (tab === 'admin') {
        const endpoint = adminNeedsSetup ? '/api/auth/admin/setup' : '/api/auth/admin/login';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: adminPassword }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Administrator sign-in failed.');
        }
        onAuthenticated(data.token, data.user);
        setAdminPassword('');
        onClose();
        return;
      }

      if (tab === 'login') {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.needsClaim) {
            setTab('claim');
          }
          throw new Error(data.error || 'Sign-in failed.');
        }
        onAuthenticated(data.token, data.user);
        setPassword('');
        onClose();
        return;
      }

      if (tab === 'claim') {
        const res = await fetch('/api/auth/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not activate account.');
        }
        onAuthenticated(data.token, data.user);
        setPassword('');
        onClose();
        return;
      }

      // Register
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          name: regName,
          organization: regOrg,
          role: regRole,
          region: regRegion,
          country: regCountry || regRegion,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Registration failed.');
      }
      onAuthenticated(data.token, data.user, data.state);
      setPassword('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f172a]/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#e2e6ea] bg-white">
        <div className="flex items-center justify-between border-b border-[#e2e6ea] px-6 py-4">
          <div>
            <h2 id="auth-modal-title" className="font-display text-lg font-semibold text-[#111827]">
              Fieldbridge Sign In
            </h2>
            <p className="mt-0.5 text-xs text-[#667085]">
              Session tokens are kept in memory only and verified on the server.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="rounded-lg p-1.5 text-[#667085] hover:bg-[#f1f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#edf0f3] p-1">
            {(
              [
                { id: 'login', label: 'Sign In' },
                { id: 'claim', label: 'Activate' },
                { id: 'register', label: 'Register' },
                { id: 'admin', label: 'Admin' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError('');
                }}
                className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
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

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          ) : null}

          {tab === 'admin' ? (
            <div className="space-y-3">
              {loadingAdminStatus ? (
                <div className="h-16 animate-pulse rounded-lg bg-[#f1f3f5]" />
              ) : (
                <>
                  <p className="text-xs leading-relaxed text-[#475467]">
                    {adminNeedsSetup
                      ? 'No ADMIN_PASSCODE environment secret is set. Initialize the administrator password once to review all collaborations across the network.'
                      : adminEnvConfigured
                      ? 'Sign in using the ADMIN_PASSCODE configured in your server environment secrets.'
                      : 'Sign in with your initialized administrator password to review all collaborations.'}
                  </p>
                  <label className="block">
                    <span className="text-xs font-medium text-[#344054]">
                      {adminNeedsSetup
                        ? 'Create Administrator Password (min. 8 characters)'
                        : 'Administrator Password'}
                    </span>
                    <input
                      type="password"
                      required
                      minLength={adminNeedsSetup ? 8 : 1}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder={adminNeedsSetup ? 'At least 8 characters' : 'Enter admin passcode'}
                      className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                    />
                  </label>
                </>
              )}
            </div>
          ) : (
            <>
              {tab === 'claim' ? (
                <div className="space-y-2">
                  <p className="text-xs leading-relaxed text-[#475467]">
                    Select any seeded Directory partner or NGO lead below to set its initial password once and sign in immediately.
                  </p>
                  {loadingAccounts ? (
                    <div className="h-16 animate-pulse rounded-lg bg-[#f1f3f5]" />
                  ) : unclaimed.length === 0 ? (
                    <p className="text-xs text-[#667085]">
                      All seeded accounts have been activated. Use Sign In or Register.
                    </p>
                  ) : (
                    <label className="block">
                      <span className="text-xs font-medium text-[#344054]">Unactivated Directory Account</span>
                      <select
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                      >
                        <option value="">Choose an account...</option>
                        {unclaimed.map((acc) => (
                          <option key={acc.id} value={acc.email}>
                            {acc.name} — {ROLE_LABELS[acc.role]} ({acc.email})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              ) : null}

              {tab === 'register' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-medium text-[#344054]">Full Name</span>
                    <input
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="e.g., Clara Lindholm"
                      className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-[#344054]">Organization</span>
                    <input
                      type="text"
                      required
                      value={regOrg}
                      onChange={(e) => setRegOrg(e.target.value)}
                      placeholder="e.g., Horizon Relief Logistics"
                      className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-[#344054]">Stakeholder Role</span>
                    <select
                      value={regRole}
                      onChange={(e) => setRegRole(e.target.value as StakeholderRole)}
                      className="mt-1 w-full rounded-lg border border-[#cbd2d9] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                    >
                      <option value="donor">Donor</option>
                      <option value="provider">Resource Provider (Equipment / Logistics)</option>
                      <option value="expert">Technical Expert</option>
                      <option value="ngo">NGO Lead (Coordinate Projects)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-[#344054]">Primary Region</span>
                    <input
                      type="text"
                      value={regRegion}
                      onChange={(e) => setRegRegion(e.target.value)}
                      placeholder="East Africa"
                      className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="text-xs font-medium text-[#344054]">Country / Operating Hub</span>
                    <input
                      type="text"
                      value={regCountry}
                      onChange={(e) => setRegCountry(e.target.value)}
                      placeholder="e.g., Kenya"
                      className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                    />
                  </label>
                </div>
              ) : null}

              <label className="block">
                <span className="text-xs font-medium text-[#344054]">Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@organization.org"
                  className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-[#344054]">
                  {tab === 'login' ? 'Password' : 'Choose Password (min. 8 characters)'}
                </span>
                <input
                  type="password"
                  required
                  minLength={tab === 'login' ? 1 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'login' ? 'Enter password' : 'At least 8 characters'}
                  className="mt-1 w-full rounded-lg border border-[#cbd2d9] px-3 py-2 text-sm text-[#111827] focus:border-[#0f4c5c] focus:outline-none"
                />
              </label>

              {tab === 'login' && accounts.some((a) => !a.claimed) ? (
                <p className="text-[11px] text-[#667085]">
                  First time signing in with a seeded partner or NGO account? Switch to{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setTab('claim');
                      setError('');
                    }}
                    className="font-semibold text-[#0f4c5c] hover:underline"
                  >
                    Activate
                  </button>{' '}
                  to set a password.
                </p>
              ) : null}
            </>
          )}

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
              disabled={busy || (tab === 'admin' && loadingAdminStatus)}
              className="rounded-lg bg-[#0f4c5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0a3642] disabled:opacity-50 whitespace-nowrap"
            >
              {busy
                ? 'Please wait...'
                : tab === 'admin'
                ? adminNeedsSetup
                  ? 'Initialize & Sign In'
                  : 'Sign In as Admin'
                : tab === 'login'
                ? 'Sign In'
                : tab === 'claim'
                ? 'Activate & Sign In'
                : 'Create Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
