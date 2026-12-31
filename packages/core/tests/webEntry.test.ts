import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import * as rootEntry from '../src/index'
import * as webEntry from '../src/web'
import { computeChecksum, setDefaultSha256, sha256Hex } from '../src/pack/checksum'
import { nodeSha256 } from '../src/pack/checksum-node'
import { webSha256 } from '../src/pack/checksum-web'

const SRC_DIR = resolve(__dirname, '../src')

const IMPORT_PATTERN = /(?:^|[^\w$])(?:import|export)\s+(?:[^'"()]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g

interface GraphScan {
  visited: Set<string>
  nodeSpecifiers: Array<{ file: string; specifier: string }>
}

/** 注释里也会出现 `import 'node:crypto'` 字样，扫描前先剥掉注释。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function resolveLocal(fromFile: string, specifier: string): string | null {
  const base = resolve(dirname(fromFile), specifier)
  const candidates = [`${base}.ts`, join(base, 'index.ts'), base]
  return candidates.find((candidate) => existsSync(candidate) && candidate.endsWith('.ts')) ?? null
}

/** 静态遍历导入图：只关心相对导入（`node:` 与第三方包分别断言）。 */
function scanGraph(entry: string): GraphScan {
  const visited = new Set<string>()
  const nodeSpecifiers: Array<{ file: string; specifier: string }> = []
  const queue = [entry]

  while (queue.length > 0) {
    const file = queue.pop() as string
    if (visited.has(file)) continue
    visited.add(file)

    const source = stripComments(readFileSync(file, 'utf8'))
    for (const match of source.matchAll(IMPORT_PATTERN)) {
      const specifier = match[1] ?? match[2]
      if (!specifier) continue
      if (specifier.startsWith('node:')) {
        nodeSpecifiers.push({ file: file.replace(/\\/g, '/'), specifier })
        continue
      }
      if (!specifier.startsWith('.')) continue
      const target = resolveLocal(file, specifier)
      if (target) queue.push(target)
    }
  }

  return { visited, nodeSpecifiers }
}

describe('T166 web 入口打包边界', () => {
  it('@allegro/core/web 导入图不含任何 node: 依赖，也不可达 checksum-node', () => {
    const scan = scanGraph(join(SRC_DIR, 'web.ts'))

    expect(scan.nodeSpecifiers).toEqual([])
    const reached = [...scan.visited].map((file) => file.replace(/\\/g, '/'))
    expect(reached.some((file) => file.endsWith('/pack/checksum-node.ts'))).toBe(false)
    // pack 其余模块（read/write/checksum）本身无 Node 依赖，仍可复用
    expect(reached.some((file) => file.endsWith('/pack/checksum-web.ts'))).toBe(true)
    expect(reached.some((file) => file.endsWith('/pack/pack-reader.ts'))).toBe(true)
  })

  it('根入口 @allegro/core 可达 checksum-node，且 node:crypto 只出现在该文件', () => {
    const scan = scanGraph(join(SRC_DIR, 'index.ts'))
    const reached = [...scan.visited].map((file) => file.replace(/\\/g, '/'))

    expect(reached.some((file) => file.endsWith('/pack/checksum-node.ts'))).toBe(true)
    expect(scan.nodeSpecifiers).toEqual([
      { file: reached.find((file) => file.endsWith('/pack/checksum-node.ts')), specifier: 'node:crypto' },
    ])
  })

  it('web 入口不导出 nodeSha256，导出 webSha256 与注入点；根入口导出 nodeSha256', () => {
    expect('nodeSha256' in webEntry).toBe(false)
    expect(typeof webEntry.webSha256).toBe('function')
    expect(typeof webEntry.setDefaultSha256).toBe('function')
    expect(typeof rootEntry.nodeSha256).toBe('function')
  })
})

describe('T167 webSha256 与 node:crypto 等价', () => {
  const vectors: Array<{ label: string; bytes: Uint8Array }> = [
    { label: '空输入', bytes: new Uint8Array(0) },
    { label: '短字符串 abc', bytes: new TextEncoder().encode('abc') },
    { label: '波兰语 UTF-8', bytes: new TextEncoder().encode('Zestaw ąćęłńóśźż ĄĆĘŁŃÓŚŹŻ') },
    { label: '块边界 55 字节', bytes: new Uint8Array(55).fill(0x61) },
    { label: '块边界 56 字节', bytes: new Uint8Array(56).fill(0x62) },
    { label: '跨多块 4096 字节', bytes: Uint8Array.from({ length: 4096 }, (_, index) => index % 256) },
  ]

  for (const vector of vectors) {
    it(`${vector.label} 与 node:crypto 一致`, () => {
      const expected = createHash('sha256').update(vector.bytes).digest('hex')
      expect(webSha256(vector.bytes)).toBe(expected)
      expect(webSha256(vector.bytes)).toBe(nodeSha256(vector.bytes))
    })
  }

  it('computeChecksum 注入 webSha256 与默认 node 实现输出一致', () => {
    const data = new TextEncoder().encode('{"products":[{"product_id":"prd_1"}]}')
    const assets = [
      { path: 'ast_2.png', bytes: new Uint8Array([2, 0, 9]) },
      { path: 'ast_1.png', bytes: new Uint8Array([1, 0, 9]) },
    ]

    const byNode = computeChecksum({ data, assets })
    const byWeb = computeChecksum({ data, assets, hashFn: webSha256 })
    expect(byWeb).toBe(byNode)
    expect(byWeb).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('T168 未注入 sha256 时显式报错', () => {
  afterEach(() => {
    setDefaultSha256(nodeSha256)
  })

  it('清空默认实现后 computeChecksum/sha256Hex 抛错，注入 webSha256 后恢复可用', () => {
    setDefaultSha256(null)
    expect(() => computeChecksum({ data: new Uint8Array([1]), assets: [] })).toThrow(/未注入 sha256/)
    expect(() => sha256Hex('abc')).toThrow(/未注入 sha256/)

    setDefaultSha256(webSha256)
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(computeChecksum({ data: new Uint8Array([1]), assets: [], hashFn: nodeSha256 })).toMatch(/^[0-9a-f]{64}$/)
  })
})
