<!-- 专业与课程：并进知识库后仍保留「专业 → 课程 → 课时」的维护与发布开关，不再单开一个页面 -->
<template>
  <div class="cur">
    <p v-if="message" class="cur__msg" :class="{ 'cur__msg--bad': messageBad }">{{ message }}</p>
    <div class="cur__bar">
      <button v-for="kind in KINDS" :key="kind" type="button" class="cur__btn"
        :class="{ 'is-on': creating === kind }" :disabled="busy || !canOpen(kind)" @click="openForm(kind)">
        + 新建{{ KIND_LABEL[kind] }}
      </button>
      <span class="cur__hint">{{ majors.length }} 个专业 · {{ courses.length }} 门课程 · {{ units.length }} 个课时</span>
    </div>

    <!-- 新建走页面内表单：弹窗只有名称一项，挂错专业/课程后还没法改 -->
    <form v-if="creating" class="cur__form" @submit.prevent="submit" @keydown.esc="closeForm">
      <p class="cur__formtitle">{{ KIND_LABEL[creating] }}信息</p>
      <div class="cur__fields">
        <input v-model="form.name" class="cur__input cur__input--grow" :placeholder="placeholderOf(creating)" autofocus />
        <input v-if="creating === 'major'" v-model="form.department" class="cur__input" placeholder="院系（如：信息工程学院）" />
        <select v-if="creating === 'course'" v-model="form.majorId" class="cur__input" aria-label="所属专业">
          <option v-for="major in majors" :key="major.id" :value="major.id">{{ major.name }}</option>
        </select>
        <select v-if="creating === 'unit'" v-model="form.courseId" class="cur__input" aria-label="所属课程">
          <option v-for="course in courses" :key="course.id" :value="course.id">{{ courseLabel(course) }}</option>
        </select>
        <input v-if="creating === 'unit'" v-model.number="form.hours" class="cur__input cur__input--num"
          type="number" min="1" max="200" aria-label="学时" />
      </div>
      <label v-if="creating === 'unit'" class="cur__check">
        <input v-model="form.published" type="checkbox" /> 创建后立即发布给学生
      </label>
      <div class="cur__formacts">
        <button type="submit" class="cur__btn cur__btn--primary" :disabled="busy || !canSubmit">创建</button>
        <button type="button" class="cur__btn" :disabled="busy" @click="closeForm">取消</button>
      </div>
    </form>

    <p v-if="loading" class="cur__msg">读取中…</p>
    <p v-else-if="!majors.length" class="cur__msg">还没有专业。先建一个专业，再往下挂课程与课时。</p>

    <ul v-else class="cur__list">
      <li v-for="major in majors" :key="major.id" class="cur__major">
        <div class="cur__mrow">
          <strong>{{ major.name }}</strong>
          <span class="cur__meta">{{ major.department || '未填院系' }}</span>
        </div>
        <ul class="cur__courses">
          <li v-for="course in coursesOf(major.id)" :key="course.id" class="cur__course">
            <div class="cur__crow">
              <span>{{ course.name }}</span>
              <span class="cur__meta">{{ unitsOf(course.id).length }} 个课时</span>
            </div>
            <ul class="cur__units">
              <li v-for="unit in unitsOf(course.id)" :key="unit.id" class="cur__unit">
                <span class="cur__uname">{{ unit.title }}</span>
                <span class="cur__meta">{{ unit.hours }} 学时</span>
                <button type="button" class="cur__toggle" :class="{ 'is-on': unit.publishedToStudents }"
                  :disabled="busy" @click="toggle(unit)">
                  {{ unit.publishedToStudents ? '已发布' : '未发布' }}
                </button>
              </li>
            </ul>
            <p v-if="!unitsOf(course.id).length" class="cur__empty">这门课还没有课时</p>
          </li>
        </ul>
        <p v-if="!coursesOf(major.id).length" class="cur__empty">这个专业还没有课程</p>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { api } from '@superedu/sdk';

interface MajorEntity { id: string; name: string; department?: string }
interface CourseEntity { id: string; majorId: string; name: string }
interface LessonUnitEntity { id: string; courseId: string; title: string; hours: number; publishedToStudents?: boolean }

type CreateKind = 'major' | 'course' | 'unit';
const KINDS: CreateKind[] = ['major', 'course', 'unit'];
const KIND_LABEL: Record<CreateKind, string> = { major: '专业', course: '课程', unit: '课时' };

const majors = ref<MajorEntity[]>([]);
const courses = ref<CourseEntity[]>([]);
const units = ref<LessonUnitEntity[]>([]);
const loading = ref(false);
const busy = ref(false);
const message = ref('');
const messageBad = ref(false);
const creating = ref<CreateKind | null>(null);
const form = reactive({
  name: '',
  department: '信息工程学院',
  majorId: '',
  courseId: '',
  hours: 2,
  published: false,
});

const coursesOf = (majorId: string) => courses.value.filter((c) => c.majorId === majorId);
const unitsOf = (courseId: string) => units.value.filter((u) => u.courseId === courseId);
const courseLabel = (course: CourseEntity) => {
  const major = majors.value.find((m) => m.id === course.majorId);
  return major ? major.name + ' · ' + course.name : course.name;
};
const canOpen = (kind: CreateKind) => kind === 'major' || (kind === 'course' && majors.value.length > 0) || (kind === 'unit' && courses.value.length > 0);
const canSubmit = computed(() => {
  if (!form.name.trim()) return false;
  if (creating.value === 'course' && !form.majorId) return false;
  if (creating.value === 'unit' && !form.courseId) return false;
  return true;
});

function placeholderOf(kind: CreateKind): string {
  if (kind === 'major') return '专业名称（例如：软件技术）';
  if (kind === 'course') return '课程名称（例如：数据库应用技术）';
  return '课时标题（例如：数据库基本概念）';
}

async function load(): Promise<void> {
  loading.value = true;
  try {
    const res = await api.get<{ majors: MajorEntity[]; courses: CourseEntity[]; units: LessonUnitEntity[] }>('/curriculum');
    majors.value = res.majors ?? [];
    courses.value = res.courses ?? [];
    units.value = res.units ?? [];
  } catch (err) {
    message.value = '读取专业与课程失败：' + (err instanceof Error ? err.message : String(err));
    messageBad.value = true;
  } finally {
    loading.value = false;
  }
}

function openForm(kind: CreateKind): void {
  if (!canOpen(kind)) return;
  creating.value = kind;
  message.value = '';
  messageBad.value = false;
  form.name = '';
  form.department = '信息工程学院';
  form.majorId = majors.value[0]?.id ?? '';
  form.courseId = courses.value[0]?.id ?? '';
  form.hours = 2;
  form.published = false;
}

function closeForm(): void {
  if (busy.value) return;
  creating.value = null;
}

function bodyOf(kind: CreateKind): Record<string, unknown> {
  if (kind === 'major') return { name: form.name.trim(), department: form.department.trim() || '信息工程学院' };
  if (kind === 'course') return { majorId: form.majorId, name: form.name.trim() };
  const hours = Number(form.hours);
  return {
    courseId: form.courseId,
    title: form.name.trim(),
    hours: Number.isFinite(hours) && hours > 0 ? hours : 2,
    publishedToStudents: form.published,
  };
}

async function submit(): Promise<void> {
  const kind = creating.value;
  if (!kind || !canSubmit.value || busy.value) return;
  const name = form.name.trim();
  busy.value = true;
  message.value = '';
  messageBad.value = false;
  try {
    await api.post('/curriculum/' + kind + 's', bodyOf(kind));
    await load();
    message.value = '已新建' + KIND_LABEL[kind] + '「' + name + '」';
    creating.value = null;
  } catch (err) {
    message.value = '新建' + KIND_LABEL[kind] + '失败：' + (err instanceof Error ? err.message : String(err));
    messageBad.value = true;
  } finally {
    busy.value = false;
  }
}

async function toggle(unit: LessonUnitEntity): Promise<void> {
  busy.value = true;
  message.value = '';
  messageBad.value = false;
  try {
    await api.patch('/curriculum/units/' + unit.id + '/publish', { published: !unit.publishedToStudents });
    await load();
    message.value = unit.publishedToStudents ? '已收回发布' : '已发布给学生';
  } catch (err) {
    message.value = '切换发布状态失败：' + (err instanceof Error ? err.message : String(err));
    messageBad.value = true;
  } finally {
    busy.value = false;
  }
}

onMounted(() => { void load(); });
</script>

<style scoped>
.cur { display: grid; gap: 8px; }
.cur__msg { margin: 0; font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.cur__msg--bad { color: var(--color-danger); }
.cur__bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cur__btn {
  padding: 5px 10px; font-size: var(--font-size-xs); color: var(--color-text-primary);
  background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm); cursor: pointer;
}
.cur__btn:hover:not(:disabled), .cur__btn.is-on { border-color: var(--color-primary); color: var(--color-primary); }
.cur__btn--primary { color: #fff; background: var(--color-primary); border-color: var(--color-primary); }
.cur__btn--primary:hover:not(:disabled) { color: #fff; background: var(--color-primary-hover); border-color: var(--color-primary-hover); }
.cur__btn:disabled { opacity: .5; cursor: not-allowed; }
.cur__hint { font-size: 11px; color: var(--color-text-tertiary); }
.cur__form {
  display: grid; gap: 8px; padding: 10px;
  border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface);
}
.cur__formtitle { margin: 0; font-size: var(--font-size-xs); font-weight: var(--font-weight-semibold); }
.cur__fields { display: flex; flex-wrap: wrap; gap: 6px; }
.cur__input {
  min-width: 0; padding: 6px 8px; font-size: var(--font-size-xs); color: var(--color-text-primary);
  background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
}
.cur__input--grow { flex: 1 1 200px; }
.cur__input--num { width: 82px; }
.cur__check { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--color-text-secondary); }
.cur__formacts { display: flex; gap: 6px; }
.cur__list { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.cur__major { padding: 10px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-bg); }
.cur__mrow { display: flex; align-items: baseline; gap: 8px; }
.cur__courses { display: grid; gap: 6px; margin: 8px 0 0; padding: 0 0 0 10px; list-style: none; border-left: 2px solid var(--color-border); }
.cur__crow { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: var(--font-size-xs); }
.cur__units { display: grid; gap: 4px; margin: 6px 0 0; padding: 0 0 0 10px; list-style: none; }
.cur__unit { display: flex; align-items: center; gap: 8px; font-size: var(--font-size-xs); }
.cur__uname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cur__meta { font-size: 11px; color: var(--color-text-tertiary); }
.cur__toggle {
  padding: 2px 8px; font-size: 11px; border-radius: 999px; cursor: pointer;
  color: var(--color-text-tertiary); background: transparent; border: 1px solid var(--color-border);
}
.cur__toggle.is-on { color: var(--color-primary); border-color: var(--color-primary); background: var(--color-primary-soft); }
.cur__empty { margin: 4px 0 0; font-size: 11px; color: var(--color-text-tertiary); }
</style>
