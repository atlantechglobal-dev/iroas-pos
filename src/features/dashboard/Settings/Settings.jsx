import { useNavigate } from 'react-router-dom'
import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { useToast } from '@/shared/ui/feedback/ToastProvider'
import { MESSAGES } from '@/shared/constants/messages'
import '@/features/dashboard/Settings/Settings.css'

function Settings() {
  const navigate = useNavigate()
  const toast = useToast()
  const sections = [
    {
      label: 'Restaurant',
      items: [
        { icon: '🏬', title: 'Restaurant settings', desc: 'Hours, channels, ordering rules', route: '/restaurant-profile' },
        { icon: '👥', title: 'Users & permissions', desc: 'Invite managers and set what they can see', soon: true },
        { icon: '💳', title: 'Billing & plan', desc: 'Your plan, payments and invoices', soon: true },
      ],
    },
    {
      label: 'Workspace',
      items: [
        { icon: '🔌', title: 'Integrations', desc: 'POS, online payments, delivery apps, email and WhatsApp', route: '/integrations' },
        { icon: '🔔', title: 'Notifications', desc: 'Orders, bookings and alerts', route: '/notifications' },
        { icon: '🛡', title: 'Security', desc: 'Password, sign-in history and sessions', soon: true },
        { icon: '🔑', title: 'API keys', desc: 'For developer integrations', soon: true },
      ],
    },
    {
      label: 'Data & compliance',
      items: [
        { icon: '🗄', title: 'Backup & export', desc: 'Download your data and see backups', soon: true },
        { icon: '📋', title: 'Audit logs', desc: 'Who changed what, and when', soon: true },
        { icon: '🔏', title: 'Data privacy (POPIA)', desc: 'Guest data requests and retention', soon: true },
      ],
    },
  ]

  const handleTileClick = (item) => {
    if (item.route) navigate(item.route)
    else toast.info(MESSAGES.COMING_SOON(item.title))
  }

  return (
    <DashboardLayout pageClassName="settings-page" activeNav="settings">
      <div className="page-head">
        <div>
          <p className="eyebrow">System</p>
          <h1>Settings</h1>
          <p className="page-desc">
            Configure every corner of IROAS for your operation. Everything here is workspace-wide.
          </p>
        </div>
      </div>

      {sections.map((section) => (
        <div key={section.label} className="settings-section">
          <p className="section-label">{section.label}</p>
          <div className="settings-grid">
            {section.items.map((item) => (
              <button
                key={item.title}
                type="button"
                className="settings-tile"
                onClick={() => handleTileClick(item)}
              >
                <span className="tile-ico">{item.icon}</span>
                <span className="tile-text">
                  <strong>
                    {item.title}
                    {item.soon ? <span className="tile-soon">Coming soon</span> : null}
                  </strong>
                  <small>{item.desc}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </DashboardLayout>
  )
}

export default Settings
