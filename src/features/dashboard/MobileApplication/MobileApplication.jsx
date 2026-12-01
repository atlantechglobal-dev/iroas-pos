import { ComingSoon } from '@/shared/ui/ComingSoon'

const FEATURES = [
  { title: 'Your own branded app', text: 'Your logo, colours and name on the App Store and Google Play.' },
  { title: 'Order and pay in the app', text: 'Guests browse your live menu, order for pickup or delivery, and pay online.' },
  { title: 'Table bookings', text: 'Guests book a table and get reminders before they arrive.' },
  { title: 'Push notifications', text: 'Tell guests about specials and new dishes straight on their phone.' },
  { title: 'Loyalty in their pocket', text: 'Guests see their points and rewards every time they open the app.' },
  { title: 'Always in sync', text: 'Menu, prices, stock and opening hours come from your POS, so nothing is typed twice.' },
]

export default function MobileApplication() {
  return (
    <ComingSoon
      pageClassName="mobile-app-page"
      activeNav="mobile-app"
      eyebrow="Growth"
      title="Mobile Application"
      description="Your restaurant on your guests’ home screen."
      intro="Your own restaurant app is coming soon. IROAS will build a branded iOS and Android app for your restaurant, connected to the same menu, orders and bookings you already manage here. Guests will be able to order, pay, book a table and collect rewards from their phone, while everything lands in your POS like any other order."
      features={FEATURES}
      footnote="We will let you know as soon as mobile apps are available for your restaurant."
    />
  )
}
