import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import '@/shared/ui/ComingSoon.css'

export function ComingSoon({ eyebrow, title, description, pageClassName, activeNav, intro, features = [], footnote }) {
  return (
    <DashboardLayout pageClassName={`${pageClassName || ''} coming-soon-page`} activeNav={activeNav}>
      <div className="cs-head">
        <p className="cs-eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        {description ? <p className="cs-desc">{description}</p> : null}
      </div>
      <section className="cs-banner" aria-label={`${title} is coming soon`}>
        <span className="cs-badge">Coming Soon</span>
        <h2>{title} is on its way</h2>
        {intro ? <p>{intro}</p> : <p>This section will show your real data once it is connected.</p>}
      </section>
      {features.length ? (
        <section className="cs-features">
          <h3>What you will be able to do</h3>
          <ul>
            {features.map((feature) => (
              <li key={feature.title}>
                <strong>{feature.title}</strong>
                <span>{feature.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {footnote ? <p className="cs-footnote">{footnote}</p> : null}
    </DashboardLayout>
  )
}
