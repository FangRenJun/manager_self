import { ipcMain } from 'electron'

import {
  addAsset,
  removeAsset,
  reorderAssets,
  setThumbnail,
  updateAssetFlags,
} from '../services/assetWriteService'
import type { AssetContext } from '../services/assetWriteService'
import { wrap } from './result'

const DEVICE_ID = 'dev_desktop_01'

export function registerAssetIpc(getCtx: () => AssetContext): void {
  ipcMain.handle(
    'assets:add',
    (
      _event,
      payload: { productId: string; sourcePath?: string | null; url?: string | null; isAiGenerated: boolean; needsAiWatermark: boolean },
    ) => wrap(() => addAsset(getCtx(), payload, DEVICE_ID)),
  )

  ipcMain.handle('assets:remove', (_event, payload: { assetId: string }) =>
    wrap(() => removeAsset(getCtx(), payload.assetId, DEVICE_ID)),
  )

  ipcMain.handle(
    'assets:reorder',
    (_event, payload: { productId: string; orderedAssetIds: string[] }) =>
      wrap(() => reorderAssets(getCtx(), payload.productId, payload.orderedAssetIds, DEVICE_ID)),
  )

  ipcMain.handle('assets:setThumbnail', (_event, payload: { assetId: string }) =>
    wrap(() => setThumbnail(getCtx(), payload.assetId, DEVICE_ID)),
  )

  ipcMain.handle(
    'assets:updateFlags',
    (_event, payload: { assetId: string; isAiGenerated: boolean; needsAiWatermark: boolean }) =>
      wrap(() =>
        updateAssetFlags(
          getCtx(),
          payload.assetId,
          { isAiGenerated: payload.isAiGenerated, needsAiWatermark: payload.needsAiWatermark },
          DEVICE_ID,
        ),
      ),
  )
}
