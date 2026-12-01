import { useState, useEffect, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '@/shared/lib/api'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useAuth } from '@/shared/hooks/useAuth'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { TenantReviewDrawer } from '@/shared/ui/admin/TenantReviewDrawer'
import { ROUTES } from '@/shared/constants/routes'
import '@/features/dashboard/Dashboard/Dashboard.css'
import '@/features/platform-admin/PlatformAdmin/PlatformAdmin.css'
import '@/features/platform-admin/PlatformAdmin/PlatformAdminExtra.css'

const EMPTY_STATS = {
  activeTenants: 0,
  onboardingTenants: 0,
  pendingApprovals: 0,
  pendingAccountApprovals: 0,
  rejectedTenants: 0,
  totalTenants: 0,
  identityPending: 0,
}

const STATUS_PILL = {
  live: { label: 'Live', className: 'status-ready' },
  pending_approval: { label: 'Awaiting', className: 'status-preparing' },
  onboarding: { label: 'Onboarding', className: 'status-new' },
  rejected: { label: 'Rejected', className: 'status-completed' },
}

function formatRelative(iso) {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const diff = Date.now() - then
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} hr ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const RECENT_STATUS = {
  live: ['Live', 'active-status'],
  onboarding: ['In setup', 'trial-status'],
  pending_approval: ['Awaiting', 'past-status'],
  rejected: ['Rejected', 'suspended-status'],
  suspended: ['Suspended', 'suspended-status'],
}

function PlatformAdmin() {
  const toast = useToast()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [stats, setStats] = useState(null)
  const [health, setHealth] = useState(null)
  const [tenants, setTenants] = useState([])
  const [pending, setPending] = useState([])
  const [feed, setFeed] = useState([])
  const [loading, setLoading] = useState(true)
  const [reviewTenantId, setReviewTenantId] = useState(null)

  const load = () => {
    setLoading(true)
    Promise.all([
      api.adminStats(),
      api.adminHealth().catch(() => null),
      api.adminTenants('', ''),
      api.adminTenants('', 'pending_approval'),
      api.adminFeed(8).catch(() => ({ items: [] })),
    ])
      .then(([statsData, healthData, allTenants, pendingTenants, feedData]) => {
        setStats(statsData)
        setHealth(healthData)
        setTenants(allTenants?.tenants || [])
        setPending(
          (pendingTenants?.tenants || []).filter((t) => t.awaitingAccountApproval),
        )
        setFeed(feedData?.items || [])
      })
      .catch(() => {
        setStats(EMPTY_STATS)
        setTenants([])
        setPending([])
        toast.error('Unable to load dashboard.')
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
  }, [])

  const displayStats = stats || EMPTY_STATS
  const firstName = (user?.name || 'Admin').split(' ')[0]
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const todayLabel = new Date()
    .toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
    .toUpperCase()

  const planMix = useMemo(() => {
    const counts = { starter: 0, growth: 0, enterprise: 0, other: 0 }
    for (const t of tenants) {
      const key = String(t.plan || 'starter').toLowerCase()
      if (key.includes('enter')) counts.enterprise += 1
      else if (key.includes('growth') || key === 'pro') counts.growth += 1
      else if (key.includes('start')) counts.starter += 1
      else counts.other += 1
    }
    const total = Math.max(tenants.length, 1)
    return [
      { name: 'Starter', count: counts.starter, pct: Math.round((counts.starter / total) * 100) },
      { name: 'Growth', count: counts.growth, pct: Math.round((counts.growth / total) * 100) },
      { name: 'Enterprise', count: counts.enterprise, pct: Math.round((counts.enterprise / total) * 100) },
    ]
  }, [tenants])

  const topLive = useMemo(() => {
    return tenants
      .filter((t) => t.status === 'live')
      .slice(0, 4)
      .map((t, i) => ({
        rank: String(i + 1).padStart(2, '0'),
        name: t.name || 'Untitled',
        tag: t.plan || 'Starter',
        meta: [t.city, t.owner_email].filter(Boolean).join(' · ') || 'Live tenant',
        id: t.id,
      }))
  }, [tenants])

  const attention = useMemo(() => {
    const items = []
    if ((displayStats.pendingAccountApprovals || 0) > 0) {
      items.push({
        name: 'Account approvals',
        meta: `${displayStats.pendingAccountApprovals} new signups waiting`,
        level: 'Critical',
        levelClass: 'level-critical',
        to: ROUTES.PLATFORM_ACCOUNT_APPROVE,
      })
    }
    const pay = (health?.checks || []).find((c) => c.key === 'payment')
    if (pay && !pay.ok) {
      items.push({
        name: 'Payment settings',
        meta: 'Launch payments not configured',
        level: 'Watch',
        levelClass: 'level-watch',
        to: ROUTES.PLATFORM_SETTINGS_PAYMENT,
      })
    }
    const email = (health?.checks || []).find((c) => c.key === 'email')
    if (email && !email.ok) {
      items.push({
        name: 'Email settings',
        meta: 'Transactional email not configured',
        level: 'Watch',
        levelClass: 'level-watch',
        to: ROUTES.PLATFORM_SETTINGS_EMAIL,
      })
    }
    if (!items.length) {
      items.push({
        name: 'All clear',
        meta: 'No critical platform alerts right now',
        level: 'Watch',
        levelClass: 'level-watch',
        to: ROUTES.PLATFORM_NOTIFICATIONS,
      })
    }
    return items.slice(0, 4)
  }, [displayStats, health])

  const recentTenants = useMemo(
    () => [...tenants].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 6),
    [tenants],
  )

  const statusCounts = useMemo(
    () => ({
      live: tenants.filter((t) => t.status === 'live').length,
      pending: tenants.filter((t) => t.status === 'pending_approval').length,
      onboarding: tenants.filter((t) => t.status === 'onboarding').length,
      other: tenants.filter((t) => !['live', 'pending_approval', 'onboarding'].includes(t.status))
        .length,
    }),
    [tenants],
  )

  return (
    <DashboardLayout
      pageClassName="dashboard-page platform-admin-page"
      activeNav="platform-admin"
      variant="admin"
      adminSubtitle={loading ? 'Loading…' : `${displayStats.totalTenants || 0} tenants`}
      searchPlaceholder="Search tenants, owners, plans…"
    >
      <div className="page-head">
        <div>
          <p className="eyebrow">PLATFORM · {todayLabel}</p>
          <h1>
            {greeting}, {firstName}
          </h1>
          <p className="page-desc">
            Here&apos;s how the IROAS platform is doing right now — tenants, approvals, and
            system health.
          </p>
        </div>

        <div className="head-actions">
          <Link className="btn btn-outline" to={ROUTES.PLATFORM_SETTINGS}>
            Settings
          </Link>
          <Link className="btn btn-dark" to={ROUTES.PLATFORM_ACCOUNT_APPROVE}>
            ✦ Account approve
            {(displayStats.pendingAccountApprovals || 0) > 0
              ? ` (${displayStats.pendingAccountApprovals})`
              : ''}
          </Link>
        </div>
      </div>

      <div className="stat-cards">
        <Link
          className="stat-card is-clickable"
          to={`${ROUTES.PLATFORM_CUSTOMERS}?status=live`}
          aria-label="Live tenants"
        >
          <div className="stat-top">
            <span className="stat-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l1.5-5h15L21 9" /><path d="M4 9v11h16V9" /><path d="M9 20v-6h6v6" /></svg></span>
            <span className="trend up">Live</span>
          </div>
          <div className="stat-number">{loading ? '—' : displayStats.activeTenants}</div>
          <p className="stat-sub">Live tenants</p>
          <p className="stat-foot">Published & taking customers</p>
        </Link>

        <Link
          className="stat-card is-clickable"
          to={ROUTES.PLATFORM_CUSTOMER_ONBOARDING}
          aria-label="In onboarding"
        >
          <div className="stat-top">
            <span className="stat-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></span>
            <span className="trend up">Setup</span>
          </div>
          <div className="stat-number">{loading ? '—' : displayStats.onboardingTenants}</div>
          <p className="stat-sub">In onboarding</p>
          <p className="stat-foot">Still completing the wizard</p>
        </Link>

        <button
          type="button"
          className="stat-card is-clickable"
          onClick={() => navigate(ROUTES.PLATFORM_ACCOUNT_APPROVE)}
        >
          <div className="stat-top">
            <span className="stat-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-6 7-6s7 2 7 6" /><path d="M19 8v6M16 11h6" /></svg></span>
            <span className="trend up">Signups</span>
          </div>
          <div className="stat-number">
            {loading ? '—' : displayStats.pendingAccountApprovals ?? 0}
          </div>
          <p className="stat-sub">Account approve</p>
          <p className="stat-foot">New Create Account requests</p>
        </button>

        <Link
          className="stat-card is-clickable"
          to={`${ROUTES.PLATFORM_CUSTOMERS}?status=rejected`}
          aria-label="Rejected"
        >
          <div className="stat-top">
            <span className="stat-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></svg></span>
            <span className="trend down">{displayStats.rejectedTenants ? 'Sent back' : 'Clear'}</span>
          </div>
          <div className="stat-number">{loading ? '—' : displayStats.rejectedTenants ?? 0}</div>
          <p className="stat-sub">Rejected</p>
          <p className="stat-foot">Need owner changes</p>
        </Link>
      </div>

      <div className="two-col-row">
        <section className="card is-hoverable">
          <div className="card-head">
            <div>
              <h2>Account approvals</h2>
              <span>New Create Account signups waiting for review</span>
            </div>
            <button
              className="link-btn"
              type="button"
              onClick={() => navigate(ROUTES.PLATFORM_ACCOUNT_APPROVE)}
            >
              View all
            </button>
          </div>

          <ul className="order-list">
            {pending.slice(0, 5).map((tenant) => {
              const pill = STATUS_PILL[tenant.status] || STATUS_PILL.onboarding
              return (
                <li
                  key={tenant.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setReviewTenantId(tenant.id)}
                >
                  <span className="order-id">
                    {(tenant.name || 'T').charAt(0).toUpperCase()}
                  </span>
                  <div className="order-main">
                    <div className="order-top">
                      <span className={`status-pill ${pill.className}`}>{pill.label}</span>
                    </div>
                    <p>
                      {tenant.name || 'Untitled'} · {tenant.owner_name || tenant.owner_email || '—'}
                    </p>
                  </div>
                  <div className="order-side">
                    <strong>{tenant.plan || 'Starter'}</strong>
                    <small>{formatRelative(tenant.submitted_at)}</small>
                  </div>
                </li>
              )
            })}
            {!loading && pending.length === 0 ? (
              <li>
                <div className="order-main">
                  <div className="order-top">
                    <span className="status-pill status-ready">Clear</span>
                  </div>
                  <p>No applications awaiting approval.</p>
                </div>
              </li>
            ) : null}
          </ul>
        </section>

        <section className="card is-hoverable">
          <div className="card-head">
            <div>
              <h2>Platform activity</h2>
              <span>
                {feed.length ? `${feed.length} recent events` : 'No recent events yet'}
              </span>
            </div>
            <button
              className="link-btn"
              type="button"
              onClick={() => navigate(ROUTES.PLATFORM_NOTIFICATIONS)}
            >
              All
            </button>
          </div>

          <ul className="reservation-list">
            {feed.length === 0 && !loading ? (
              <li>
                <div className="reservation-main">
                  <strong>No activity yet</strong>
                  <p>Approvals, identity updates, and operator actions show here.</p>
                </div>
              </li>
            ) : null}
            {feed.slice(0, 5).map((item) => (
              <li key={item.id}>
                <span className="party-count">
                  {item.type === 'approval' ? 'A' : item.type === 'identity' ? 'I' : '·'}
                </span>
                <div className="reservation-main">
                  <strong>{item.title}</strong>
                  <p>{item.body || 'Platform event'}</p>
                </div>
                <div className="reservation-side">
                  <strong>{formatRelative(item.createdAt)}</strong>
                  <small>{String(item.type || 'event').toUpperCase()}</small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="two-col-row">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Live tenants</h2>
              <span>Recently published businesses</span>
            </div>
            <button
              className="link-btn"
              type="button"
              onClick={() => navigate(ROUTES.PLATFORM_CUSTOMERS)}
            >
              Directory
            </button>
          </div>

          <ul className="menu-list">
            {topLive.map((item) => (
              <li
                key={item.id}
                style={{ cursor: 'pointer' }}
                onClick={() => setReviewTenantId(item.id)}
              >
                <span className="rank-badge">{item.rank}</span>
                <div className="menu-main">
                  <div className="menu-top">
                    <strong>{item.name}</strong>
                    <span className="tag-pill">{item.tag}</span>
                  </div>
                  <p>{item.meta}</p>
                </div>
                <span className="menu-trend up">Live</span>
              </li>
            ))}
            {!loading && topLive.length === 0 ? (
              <li>
                <div className="menu-main">
                  <div className="menu-top">
                    <strong>No live tenants yet</strong>
                  </div>
                  <p>Approved restaurants will appear here.</p>
                </div>
              </li>
            ) : null}
          </ul>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2>System health</h2>
              <span>Platform services</span>
            </div>
            <button
              className="link-btn"
              type="button"
              onClick={() => navigate(ROUTES.PLATFORM_SETTINGS)}
            >
              Settings
            </button>
          </div>

          <ul className="staff-list">
            {(health?.checks || []).map((check) => (
              <li key={check.key}>
                <span className="staff-avatar">{check.label.charAt(0)}</span>
                <div className="staff-main">
                  <strong>{check.label}</strong>
                  <p>{check.status}</p>
                </div>
                <div className="staff-status">
                  <span className={`status-dot ${check.ok ? 'green' : 'yellow'}`} />
                  {check.ok ? 'Healthy' : 'Needs setup'}
                </div>
              </li>
            ))}
            {!loading && !(health?.checks || []).length ? (
              <li>
                <div className="staff-main">
                  <strong>Health unavailable</strong>
                  <p>Could not load platform checks.</p>
                </div>
              </li>
            ) : null}
          </ul>

          <div className="staff-footer">
            <span>
              Total tenants: <strong>{displayStats.totalTenants || 0}</strong>
            </span>
            <span>
              Rejected: <strong>{displayStats.rejectedTenants || 0}</strong>
            </span>
          </div>
        </section>
      </div>

      <div className="three-col-row">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Plan mix</h2>
              <span>Share across tenants</span>
            </div>
          </div>
          <div className="channel-mix">
            {planMix.map((row) => (
              <div key={row.name}>
                <div className="channel-labels">
                  <span>{row.name}</span>
                  <span>
                    {row.count} · {row.pct}%
                  </span>
                </div>
                <div className="channel-track">
                  <div className="channel-fill" style={{ width: `${row.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2>Needs attention</h2>
              <span>Auto-flagged from platform status</span>
            </div>
          </div>
          <ul className="stock-list">
            {attention.map((item) => (
              <li
                key={item.name}
                style={{ cursor: 'pointer' }}
                onClick={() => navigate(item.to)}
              >
                <div>
                  <strong>{item.name}</strong>
                  <p>{item.meta}</p>
                </div>
                <span className={`level-pill ${item.levelClass}`}>{item.level}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2>Newest businesses</h2>
              <span>
                {statusCounts.live} live · {statusCounts.onboarding} in setup · {statusCounts.pending} awaiting
              </span>
            </div>
          </div>
          {recentTenants.length ? (
            <ul className="pa-recent-list">
              {recentTenants.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setReviewTenantId(t.id)}>
                    <span className="pa-recent-name">
                      <strong>{t.name || 'Untitled business'}</strong>
                      <small>{t.owner_email || '—'}</small>
                    </span>
                    <span className={`status ${RECENT_STATUS[t.status]?.[1] || 'trial-status'}`}>{RECENT_STATUS[t.status]?.[0] || t.status}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="stat-foot" style={{ padding: '8px 0' }}>No businesses yet.</p>
          )}
        </section>
      </div>

      {reviewTenantId ? (
        <TenantReviewDrawer
          tenantId={reviewTenantId}
          onClose={() => setReviewTenantId(null)}
          onChanged={load}
        />
      ) : null}
    </DashboardLayout>
  )
}

export default PlatformAdmin
