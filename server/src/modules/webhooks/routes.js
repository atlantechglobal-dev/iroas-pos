import { Router } from 'express'
import { findDeliveryConnection } from '../../services/connections.js'
import { DeliveryOrderError, ingestDeliveryOrder } from '../../services/deliveryOrders.js'
import { GuestOrderError } from '../../integrations/ury/urySelfOrdering.js'

const router = Router()

router.post('/delivery/:token', async (req, res) => {
  const connection = findDeliveryConnection(req.params.token)
  if (!connection) return res.status(404).json({ success: false, error: 'Unknown webhook.' })
  if (connection.enabled !== 1) return res.status(409).json({ success: false, error: 'This delivery partner is switched off.' })
  try {
    const data = await ingestDeliveryOrder(connection, req.body || {})
    console.info(`[webhook:delivery] restaurant=${connection.restaurant_id} partner=${connection.provider} status=${data.status}`)
    res.status(data.status === 'placed' ? 200 : 202).json({ success: true, data })
  } catch (err) {
    if (err instanceof DeliveryOrderError || err instanceof GuestOrderError) {
      return res.status(err.status || 422).json({ success: false, code: err.code, error: err.message })
    }
    console.error('[webhook:delivery]', err)
    res.status(502).json({ success: false, error: 'The restaurant POS could not take this order right now.' })
  }
})

export default router
