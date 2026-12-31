/**
 * Ionic 组件在 jsdom 测试中的替身映射。
 *
 * 真实运行时用 `@ionic/vue`（web components）；测试环境只验证页面逻辑与文案，
 * 用原生标签替身可以让既有断言（`findAll('button')` 按文本点击、`findAll('input')`
 * 按索引 setValue、`wrapper.text()` 文案）保持可用。
 */
import type { ComponentOptions } from 'vue'

/** 纯容器：透传默认插槽。 */
function slot(tag: string): ComponentOptions {
  return { template: `<${tag}><slot /></${tag}>` }
}

const inputStub: ComponentOptions = {
  props: ['modelValue', 'placeholder', 'maxlength', 'inputmode', 'label', 'labelPlacement'],
  emits: ['update:modelValue'],
  template:
    '<label>{{ label }}<input :value="modelValue ?? \'\'" :placeholder="placeholder" :maxlength="maxlength" :inputmode="inputmode" @input="$emit(\'update:modelValue\', $event.target.value)" /></label>',
}

const textareaStub: ComponentOptions = {
  props: ['modelValue', 'placeholder', 'label', 'labelPlacement'],
  emits: ['update:modelValue'],
  template:
    '<label>{{ label }}<textarea :value="modelValue ?? \'\'" :placeholder="placeholder" @input="$emit(\'update:modelValue\', $event.target.value)"></textarea></label>',
}

export const ionicStubs: Record<string, ComponentOptions> = {
  IonApp: slot('div'),
  IonPage: slot('div'),
  IonContent: slot('div'),
  IonHeader: slot('header'),
  IonToolbar: slot('div'),
  IonTitle: slot('span'),
  IonButtons: slot('div'),
  IonBackButton: slot('a'),
  IonCard: slot('div'),
  IonCardHeader: slot('div'),
  IonCardTitle: slot('span'),
  IonCardSubtitle: slot('span'),
  IonCardContent: slot('div'),
  IonList: slot('div'),
  IonItem: slot('div'),
  IonLabel: slot('label'),
  IonNote: slot('span'),
  IonBadge: slot('span'),
  IonChip: slot('span'),
  IonGrid: slot('div'),
  IonRow: slot('div'),
  IonCol: slot('div'),
  IonSpinner: slot('span'),
  IonRouterOutlet: slot('div'),
  IonButton: {
    props: ['disabled', 'buttonType'],
    template:
      '<button :disabled="disabled" :type="buttonType || \'button\'"><slot /></button>',
  },
  IonInput: inputStub,
  IonTextarea: textareaStub,
  IonSelect: {
    props: ['modelValue', 'placeholder'],
    emits: ['update:modelValue'],
    template:
      '<select :value="modelValue ?? \'\'" @change="$emit(\'update:modelValue\', $event.target.value)"><slot /></select>',
  },
  IonSelectOption: {
    props: ['value'],
    template: '<option :value="value"><slot /></option>',
  },
  IonCheckbox: {
    props: ['checked', 'label'],
    emits: ['update:checked'],
    template:
      '<label><input type="checkbox" :checked="checked" @change="$emit(\'update:checked\', $event.target.checked)" /><slot />{{ label }}</label>',
  },
}
