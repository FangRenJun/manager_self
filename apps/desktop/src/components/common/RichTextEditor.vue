<script setup lang="ts">
import { EditorContent, useEditor } from '@tiptap/vue-3'
import Image from '@tiptap/extension-image'
import StarterKit from '@tiptap/starter-kit'
import { NButton, NSpace } from 'naive-ui'
import { watch } from 'vue'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ (event: 'update:modelValue', value: string): void }>()

// Link 与 Underline 由 StarterKit 3.x 内置提供，配置通过 StarterKit.configure 传入
const editor = useEditor({
  content: props.modelValue,
  extensions: [
    StarterKit.configure({
      link: { openOnClick: false, autolink: true },
    }),
    Image.configure({ inline: false }),
  ],
  onUpdate: ({ editor: instance }) => emit('update:modelValue', instance.getHTML()),
})

watch(
  () => props.modelValue,
  (value) => {
    if (editor.value && value !== editor.value.getHTML()) editor.value.commands.setContent(value, { emitUpdate: false })
  },
)

function setLink(): void {
  const previous = editor.value?.getAttributes('link').href as string | undefined
  const url = window.prompt('链接地址', previous ?? 'https://')
  if (!url) return
  editor.value?.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
}

function addImage(): void {
  const url = window.prompt('图片地址', 'https://')
  if (!url) return
  editor.value?.chain().focus().setImage({ src: url }).run()
}
</script>

<template>
  <div class="rounded border border-neutral-200">
    <NSpace :size="4" class="border-b border-neutral-200 p-1">
      <NButton size="tiny" :type="editor?.isActive('bold') ? 'primary' : 'default'" @click="editor?.chain().focus().toggleBold().run()">B</NButton>
      <NButton size="tiny" :type="editor?.isActive('italic') ? 'primary' : 'default'" @click="editor?.chain().focus().toggleItalic().run()">I</NButton>
      <NButton size="tiny" :type="editor?.isActive('underline') ? 'primary' : 'default'" @click="editor?.chain().focus().toggleUnderline().run()">U</NButton>
      <NButton size="tiny" :type="editor?.isActive('bulletList') ? 'primary' : 'default'" @click="editor?.chain().focus().toggleBulletList().run()">• 列表</NButton>
      <NButton size="tiny" @click="setLink">链接</NButton>
      <NButton size="tiny" @click="addImage">图片</NButton>
    </NSpace>
    <EditorContent :editor="editor" class="rte-content prose prose-sm max-w-none p-2" />
  </div>
</template>

<style scoped>
/* PC：300px 高，可纵向拉伸；≤768px 视为移动端：600px、禁止拉伸 */
.rte-content {
  height: 300px;
  overflow-y: auto;
  resize: vertical;
}

.rte-content :deep(.tiptap) {
  min-height: 100%;
}

@media (max-width: 768px) {
  .rte-content {
    height: 600px;
    resize: none;
  }
}
</style>
