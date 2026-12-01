import { DashboardLayout } from '@/shared/ui/layout/DashboardLayout'
import { usePosResource } from '@/shared/hooks/usePosResource'
import { api } from '@/shared/lib/api'
import { PosResourceNote } from '@/features/dashboard/PosAdmin/posAdminShared'
import { ConnectionGroup } from '@/features/dashboard/Integrations/ConnectionCards'
import '@/features/dashboard/PosAdmin/PosAdmin.css'

export default function DirectoryListings() {
  const data = usePosResource(api.getConnections)
  const directory = data.data?.groups?.find((g) => g.kind === 'directory')
  const bigdot = directory?.providers.find((p) => p.id === 'bigdot')?.connection

  return (
    <DashboardLayout pageClassName="pos-admin-page" activeNav="directory-listings">
      <div className="pa-head">
        <div>
          <p className="pa-kicker">Discoverability</p>
          <h1>Directory Listings</h1>
          <p className="pa-desc">
            Get found by more guests. Connect your BigDot Global listing with its API key; more directories are on the way.
          </p>
        </div>
      </div>

      <PosResourceNote resource={data} what="directory listings" />

      {bigdot ? (
        <p className="pa-note">
          BigDot Global is connected. Your listing details are saved, and IROAS will keep the listing in sync automatically as soon as
          BigDot opens its API for listings.
        </p>
      ) : null}

      {directory ? <ConnectionGroup group={directory} onChange={data.replaceData} /> : null}
    </DashboardLayout>
  )
}
