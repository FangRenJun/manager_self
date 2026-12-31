// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import type { Editor } from '@tiptap/vue-3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import RichTextEditor from '../src/components/common/RichTextEditor.vue'

let warnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  warnSpy.mockRestore()
  document.body.innerHTML = ''
})

function mountEditor(modelValue = '<p>abc</p>') {
  const wrapper = mount(RichTextEditor, { props: { modelValue }, attachTo: document.body })
  const state = (wrapper.vm as unknown as { $: { setupState: Record<string, unknown> } }).$.setupState
  const candidate = state.editor as { value?: Editor } | Editor
  const editor = (candidate as { value?: Editor }).value ?? (candidate as Editor)
  return { wrapper, editor }
}

describe('RichTextEditor 扩展注册', () => {
  it('不再出现 Duplicate extension names 警告', () => {
    const { wrapper } = mountEditor()
    const duplicates = warnSpy.mock.calls.filter((args) => String(args[0]).includes('Duplicate extension'))
    expect(duplicates).toEqual([])
    wrapper.unmount()
  })

  it('link / underline 由 StarterKit 各注册一次，image 仍然注册', () => {
    const { wrapper, editor } = mountEditor()
    const names = editor.extensionManager.extensions.map((extension) => extension.name)
    expect(names.filter((name) => name === 'link')).toHaveLength(1)
    expect(names.filter((name) => name === 'underline')).toHaveLength(1)
    expect(names).toContain('image')
    wrapper.unmount()
  })

  it('StarterKit 的 link 配置仍然生效（openOnClick=false）', () => {
    const { wrapper, editor } = mountEditor()
    const link = editor.extensionManager.extensions.find((extension) => extension.name === 'link')
    expect(link?.options.openOnClick).toBe(false)
    wrapper.unmount()
  })
})

describe('RichTextEditor 工具栏', () => {
  it('下划线与链接按钮存在', () => {
    const { wrapper } = mountEditor()
    const labels = wrapper.findAll('button').map((node) => node.text())
    expect(labels).toEqual(expect.arrayContaining(['B', 'I', 'U', '• 列表', '链接', '图片']))
    wrapper.unmount()
  })

  it('下划线与链接命令可调用并写入 HTML', () => {
    const { wrapper, editor } = mountEditor()
    editor.commands.setContent('<p>abc</p>')
    editor.commands.selectAll()
    editor.commands.toggleUnderline()
    expect(editor.getHTML()).toContain('<u>')

    editor.commands.selectAll()
    editor.chain().setLink({ href: 'https://example.com' }).run()
    expect(editor.getHTML()).toContain('https://example.com')
    wrapper.unmount()
  })
})
