<!-- 成员表：角色与状态可直接改，但每次都落到服务端并写审计 -->
<template>
  <div class="wrap">
    <table class="table">
      <thead>
        <tr><th>成员</th><th>账号</th><th>角色</th><th>状态</th><th>操作</th></tr>
      </thead>
      <tbody>
        <tr v-for="member in members" :key="member.id">
          <td>
            <span class="name">{{ member.name }}</span>
            <span class="mono">{{ member.id }}</span>
          </td>
          <td class="mono">{{ member.account }}</td>
          <td>
            <select
              class="field"
              :value="member.role"
              :disabled="busy"
              @change="emit('role', member.id, ($event.target as HTMLSelectElement).value as OrgMember['role'])"
            >
              <option v-for="role in ROLES" :key="role" :value="role">{{ ROLE_LABEL[role] }}</option>
            </select>
          </td>
          <td>
            <AppTag :tone="member.status === 'active' ? 'success' : 'warning'">
              {{ member.status === 'active' ? '在用' : '停用' }}
            </AppTag>
          </td>
          <td>
            <AppButton
              size="sm"
              variant="ghost"
              :disabled="busy"
              @click="emit('status', member.id, member.status === 'active' ? 'disabled' : 'active')"
            >
              {{ member.status === 'active' ? '停用' : '恢复' }}
            </AppButton>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="!members.length" class="empty">没有匹配的成员。</p>
  </div>
</template>

<script setup lang="ts">
import { AppButton, AppTag } from '@superedu/ui';
import type { OrgMember } from '../../../app/api-client.ts';

defineProps<{ members: OrgMember[]; busy: boolean }>();

const emit = defineEmits<{ role: [id: string, role: OrgMember['role']]; status: [id: string, status: OrgMember['status']] }>();

const ROLES: OrgMember['role'][] = ['teacher', 'student', 'org_admin', 'auditor'];
const ROLE_LABEL: Record<OrgMember['role'], string> = {
  teacher: '教师',
  student: '学生',
  org_admin: '管理员',
  auditor: '审计员',
};
</script>

<style scoped>
.wrap { overflow-x: auto; }
.table { width: 100%; border-collapse: collapse; font-size: var(--font-size-sm); }
.table th { text-align: left; padding: var(--space-2); color: var(--color-text-tertiary); font-weight: 500; border-bottom: 1px solid var(--color-border); white-space: nowrap; }
.table td { padding: var(--space-2); border-bottom: 1px solid var(--color-border); color: var(--color-text-secondary); }
.name { display: block; color: var(--color-text-primary); }
.mono { font-family: var(--font-mono); font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.field { padding: 4px var(--space-2); font-size: var(--font-size-xs); border: 1px solid var(--color-border); border-radius: var(--radius-xs); background: var(--color-surface); color: var(--color-text-primary); }
.empty { padding: var(--space-3); font-size: var(--font-size-sm); color: var(--color-text-tertiary); }
</style>
