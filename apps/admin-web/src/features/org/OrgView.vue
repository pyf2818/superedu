<!-- 组织与成员：三级结构 + 成员角色维护；每次写操作都由服务端写审计 -->
<template>
  <AppPage title="组织与成员" description="院系 → 专业 → 班级三级结构，成员角色与状态可维护；改动一律写入审计日志。">
    <template #actions>
      <AppButton size="sm" variant="outline" :disabled="busy" @click="refresh">刷新</AppButton>
    </template>
    <p v-if="error" class="banner">{{ error }}</p>
    <div class="cards">
      <AppCard title="组织节点">
        <p class="num">{{ summary.units }}</p>
        <p class="hint">院系 {{ counts.college }} · 专业 {{ counts.major }} · 班级 {{ counts.class }}</p>
      </AppCard>
      <AppCard title="成员">
        <p class="num">{{ summary.members }}</p>
        <p class="hint">停用 {{ summary.disabled }} 人</p>
      </AppCard>
      <AppCard title="角色分布">
        <p class="num">{{ summary.byRole.length }}</p>
        <p class="hint">{{ roleLine }}</p>
      </AppCard>
    </div>
    <div class="grid">
      <AppCard title="组织结构" description="节点层级来自服务端，新建班级需要管理角色">
        <OrgTree :units="units" :counts="memberCounts" />
        <div class="new">
          <input v-model="newClassName" class="field" placeholder="新班级名称，例如 软件2304" />
          <!-- 上级单位由管理员自己选，默认空（挂到根）：不再默认落到第一个专业下 -->
          <select v-model="newClassParent" class="field">
            <option value="">上级单位：根节点</option>
            <option v-for="u in parentUnits" :key="u.id" :value="u.id">{{ u.name }}（{{ u.kind === 'college' ? '院系' : '专业' }}）</option>
          </select>
          <AppButton size="sm" :disabled="!newClassName.trim() || busy" @click="addClass">新建班级</AppButton>
        </div>
      </AppCard>
      <AppCard title="成员目录" description="角色变更与停用都会留痕">
        <div class="search">
          <input v-model="keyword" class="field" placeholder="按姓名或账号搜索" @keyup.enter="loadMembers" />
          <AppButton size="sm" variant="soft" :disabled="busy" @click="loadMembers">搜索</AppButton>
        </div>
        <MemberTable :members="members" :busy="busy" @role="changeRole" @status="changeStatus" />
      </AppCard>
    </div>
  </AppPage>
</template><script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { AppButton, AppCard, AppPage } from '@superedu/ui';
import {
  createOrgUnit,
  fetchOrgMembers,
  fetchOrgTree,
  setMemberRole,
  setMemberStatus,
  type OrgMember,
  type OrgSummary,
  type OrgUnit,
} from '../../app/api-client.ts';
import MemberTable from './components/MemberTable.vue';
import OrgTree from './components/OrgTree.vue';

const units = ref<OrgUnit[]>([]);
const members = ref<OrgMember[]>([]);
const summary = ref<OrgSummary>({ units: 0, members: 0, byRole: [], byKind: [], disabled: 0 });
const keyword = ref('');
const newClassName = ref('');
/** 新班级的上级单位：默认空（挂根），院系与专业都可以选 */
const newClassParent = ref('');
const busy = ref(false);
const error = ref('');

const counts = computed(() => ({
  college: units.value.filter((u) => u.kind === 'college').length,
  major: units.value.filter((u) => u.kind === 'major').length,
  class: units.value.filter((u) => u.kind === 'class').length,
}));

/** 班级人数按成员归属统计；没有归属的成员不计入任何班级 */
const memberCounts = computed(() => {
  const out: Record<string, number> = {};
  for (const m of members.value) {
    if (m.unitId) out[m.unitId] = (out[m.unitId] ?? 0) + 1;
  }
  return out;
});

const roleLine = computed(() => summary.value.byRole.map((r) => r.role + ' ' + r.count).join(' · ') || '—');

async function refresh(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const [tree, list] = await Promise.all([fetchOrgTree(), fetchOrgMembers(keyword.value)]);
    units.value = tree.units;
    summary.value = tree.summary;
    members.value = list.items;
  } catch (err) {
    error.value = '读取失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

async function loadMembers(): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const list = await fetchOrgMembers(keyword.value);
    members.value = list.items;
  } catch (err) {
    error.value = '搜索失败：' + (err instanceof Error ? err.message : String(err));
  } finally {
    busy.value = false;
  }
}

/** 写操作统一出口：失败原因如实显示，成功后重新拉取（不做本地乐观更新） */
async function guard(action: () => Promise<unknown>): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    await action();
    busy.value = false;
    await refresh();
  } catch (err) {
    error.value = '操作失败：' + (err instanceof Error ? err.message : String(err));
    busy.value = false;
  }
}

/** 新建班级的可选上级：班级之上是院系或专业；class 不能作为上级 */
const parentUnits = computed(() => units.value.filter((u) => u.kind !== 'class'));

async function addClass(): Promise<void> {
  const parent = units.value.find((u) => u.id === newClassParent.value) ?? null;
  await guard(() => createOrgUnit({ name: newClassName.value.trim(), kind: 'class', parentId: parent?.id ?? null }));
  newClassName.value = '';
  newClassParent.value = '';
}

async function changeRole(id: string, role: OrgMember['role']): Promise<void> {
  await guard(() => setMemberRole(id, role));
}

async function changeStatus(id: string, status: OrgMember['status']): Promise<void> {
  await guard(() => setMemberStatus(id, status));
}

onMounted(refresh);
</script><style scoped>
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr)); gap: var(--space-4); margin-bottom: var(--space-4); }
.num { font-size: var(--font-size-2xl); font-weight: var(--font-weight-bold); }
.hint { margin-top: var(--space-1, 4px); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.grid { display: grid; gap: var(--space-4); }
.new, .search { display: flex; gap: var(--space-2); flex-wrap: wrap; margin-top: var(--space-3); }
.field { flex: 1; min-width: 140px; padding: var(--space-2); font-size: var(--font-size-xs);
  border: 1px solid var(--color-border); border-radius: var(--radius-xs); background: var(--color-surface); color: var(--color-text-primary); }
.banner { margin-bottom: var(--space-3); font-size: var(--font-size-sm); color: var(--color-danger); }
@media (min-width: 1080px) { .grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); } }
</style>