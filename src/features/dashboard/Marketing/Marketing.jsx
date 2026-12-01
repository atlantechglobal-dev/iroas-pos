import { ComingSoon } from '@/shared/ui/ComingSoon'
import '@/features/dashboard/Marketing/Marketing.css'

const FEATURES = [
  { title: 'Campaigns', text: 'Send WhatsApp, SMS and email campaigns to your guests in a few clicks.' },
  { title: 'Coupons and promo codes', text: 'Create deals that work on your website, table QR and in the POS.' },
  { title: 'Win-back reminders', text: 'Automatically invite guests who have not visited for a while.' },
  { title: 'Birthday and loyalty offers', text: 'Reward regulars with personal offers on their special days.' },
  { title: 'Audience groups', text: 'Target guests by visits, spend or favourite dishes, using your real POS data.' },
  { title: 'Results you can see', text: 'Track how many guests came back and what each campaign earned.' },
]

export default function Marketing() {
  return (
    <ComingSoon
      pageClassName="marketing-page"
      activeNav="marketing"
      eyebrow="Growth"
      title="Marketing"
      description="Bring guests back and fill quiet tables."
      intro="Marketing management is coming to IROAS soon. You will be able to plan campaigns, send offers and reminders to your guests, and see which promotions bring people back, all from this panel and using the customer and order data already in your POS. No extra tools and no spreadsheets."
      features={FEATURES}
      footnote="We will let you know as soon as Marketing is ready for your restaurant."
    />
  )
}
