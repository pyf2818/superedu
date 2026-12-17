<!-- 用对话的方式把「一句话需求」变成技能或工作流草稿，确认后写进对应库 -->
<template>
  <div class="sb" role="dialog" aria-label="构建技能或工作流" @click.self="emit('close')">
    <div class="sb__box">
      <header class="sb__head">
        <strong>{{ mode === 'skill' ? '对话构建技能' : '对话构建工作流' }}</strong>
        <button type="button" class="sb__x" title="关闭" @click="emit('close')">×</button>
      </header>

      <div class="sb__chat">
        <p v-for="m in messages" :key="m.id" class="sb__msg" :class="'sb__msg--' + m.who">{{ m.text }}</p>
      </div>

      <div class="sb__ask">
        <input
          v-model="goal"
          class="sb__input"
          :placeholder="mode === 'skill' ? '比如：帮我把家长会发言稿改成 5 分钟口播版' : '比如：导学案 → 课堂练习 → 课后作业，三步走'"
          @keydown.enter.prevent="draftIt"
        />
        <button type="button" class="sb__btn" :disabled="!goal.trim()" @click="draftIt">整理成草稿</button>
      </div>

      <div v-if="draft" class="sb__form">
        <label class="sb__f"><span>名称</span><input v-model="draft.name" class="sb__input" /></label>
        <label v-if="mode === 'skill'" class="sb__f"><span>说明</span><input v-model="draft.desc" class="sb__input" /></label>
        <label v-if="mode === 'skill'" class="sb__f"><span>调用指令</span><textarea v-model="draft.prompt" class="sb__area" rows="3" /></label>
        <template v-else>
          <label class="sb__f"><span>目标</span><input v-model="draft.goal" class="sb__input" /></label>
          <label class="sb__f"><span>步骤（一行一步）</span><textarea v-model="draft.steps" class="sb__area" rows="4" /></label>
        </template>
        <button type="button" class="sb__btn sb__btn--primary" @click="save">保存到{{ mode === 'skill' ? '技能库' : '工作流库' }}</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { addSkill, addWorkflow, type MindAgentId } from './agent-mind.ts';

const props = defineProps<{ agentId: MindAgentId; mode: 'skill' | 'workflow' }>();
const emit = defineEmits<{ close: []; saved: [name: string] }>();

interface Msg { id: number; who: 'user' | 'ai'; text: string }
const messages = ref<Msg[]>([]);
const goal = ref('');
const draft = ref<{ name: string; desc: string; prompt: string; goal: string; steps: string } | null>(null);
let seq = 0;

function say(who: 'user' | 'ai', text: string): void {
  messages.value.push({ id: ++seq, who, text });
}

/** 没接大模型也能用：按规则把一句话拆成名称/说明/指令（或步骤），再由人改 */
function draftIt(): void {
  const text = goal.value.trim();
  if (!text) return;
  say('user', text);
  const name = text.replace(/^(帮我|请|把|将|给)/, '').slice(0, 14) || '未命名';
  if (props.mode === 'skill') {
    draft.value = { name, desc: text, prompt: '按下面要求完成，并先说明你的做法：' + text, goal: '', steps: '' };
    say('ai', '草稿已生成：技能「' + name + '」。可以改名称、说明和调用指令，确认后点保存。');
  } else {
    const parts = text.split(/[→\->,，、;；\n]/).map((s) => s.trim()).filter(Boolean);
    const steps = parts.length >= 2 ? parts : ['明确目标与产出', '收集所需材料', '产出初稿', '检查并交付'];
    draft.value = { name, desc: '', prompt: '', goal: text, steps: steps.join('\n') };
    say('ai', '草稿已生成：工作流「' + name + '」，拆成 ' + steps.length + ' 步。可以调整步骤，确认后点保存。');
  }
}

function save(): void {
  const d = draft.value;
  if (!d) return;
  if (props.mode === 'skill') {
    const skill = addSkill(props.agentId, { name: d.name.trim() || '未命名技能', desc: d.desc.trim(), prompt: d.prompt.trim() || d.desc.trim() });
    emit('saved', skill.name);
  } else {
    const steps = d.steps.split('\n').map((s) => s.trim()).filter(Boolean);
    const wf = addWorkflow(props.agentId, { name: d.name.trim() || '未命名工作流', goal: d.goal.trim(), steps });
    emit('saved', wf.name);
  }
  emit('close');
}
</script>

<style scoped>
.sb { position: fixed; inset: 0; z-index: 96; display: grid; place-items: center; padding: 20px; background: var(--color-mask); }
.sb__box {
  width: min(560px, 100%); max-height: 86vh; overflow: auto; display: grid; gap: 10px; padding: 14px 16px;
  border: 1px solid var(--color-border); border-radius: var(--radius-lg); background: var(--color-bg-elevated); box-shadow: var(--shadow-pop);
}
.sb__head { display: flex; align-items: center; justify-content: space-between; font-size: var(--font-size-sm); }
.sb__x { padding: 0 6px; font-size: 18px; line-height: 1; color: var(--color-text-tertiary); background: transparent; border: 0; cursor: pointer; }
.sb__chat { display: grid; gap: 6px; max-height: 180px; overflow: auto; }
.sb__msg { margin: 0; padding: 8px 10px; border-radius: var(--radius-sm); font-size: var(--font-size-xs); line-height: 1.6; }
.sb__msg--user { justify-self: end; max-width: 86%; background: var(--color-surface-hover); color: var(--color-text-primary); }
.sb__msg--ai { justify-self: start; max-width: 92%; background: var(--color-bg); color: var(--color-text-secondary); }
.sb__ask { display: flex; gap: 8px; }
.sb__input, .sb__area {
  width: 100%; padding: 7px 9px; font: inherit; font-size: var(--font-size-xs); color: var(--color-text-primary);
  background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
}
.sb__area { resize: vertical; line-height: 1.6; }
.sb__form { display: grid; gap: 8px; padding-top: 8px; border-top: 1px dashed var(--color-border); }
.sb__f { display: grid; gap: 4px; font-size: 11px; color: var(--color-text-tertiary); }
.sb__btn {
  flex: none; padding: 7px 12px; font-size: var(--font-size-xs); color: var(--color-text-primary);
  background: var(--color-surface-hover); border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
}
.sb__btn:disabled { opacity: .5; cursor: default; }
.sb__btn--primary { background: var(--color-primary); border-color: var(--color-primary); color: #fff; }
</style>