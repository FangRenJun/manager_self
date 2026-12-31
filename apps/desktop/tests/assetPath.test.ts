import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { resolveAssetPath } from '../electron/protocol/asset-path'

const userDataDir = resolve('C:/Users/dev/AppData/Roaming/Allegro Workbench')
const assetsDir = join(userDataDir, 'assets')

describe('resolveAssetPath', () => {
  it('放行 assets 下的相对路径', () => {
    const target = resolveAssetPath(userDataDir, assetsDir, '/assets/prod_1/ast_1.png')
    expect(target).toBe(join(assetsDir, 'prod_1', 'ast_1.png'))
  })

  it('拒绝 ../ 穿越', () => {
    expect(resolveAssetPath(userDataDir, assetsDir, '/assets/../../allegro.sqlite')).toBeNull()
  })

  it('拒绝 URL 编码穿越与空字节', () => {
    expect(resolveAssetPath(userDataDir, assetsDir, '/assets/%2e%2e/%2e%2e/secret.txt')).toBeNull()
    expect(resolveAssetPath(userDataDir, assetsDir, '/assets/a%00.png')).toBeNull()
  })

  it('拒绝 assets 目录之外的路径与目录本身', () => {
    expect(resolveAssetPath(userDataDir, assetsDir, '/allegro.sqlite')).toBeNull()
    expect(resolveAssetPath(userDataDir, assetsDir, '/assets')).toBeNull()
  })
})
