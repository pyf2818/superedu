<!-- 专业—课程—课时四级主数据：贯通岗课赛证，一键进入教学 Agent 备课或向学生端公开 -->
<template>
  <AppPage title="专业与课程" subtitle="高职/高校「专业—课程—课时」主数据骨架，支撑岗课赛证融通与双端资源同步">
    <p v-if="msg" class="hint">{{ msg }}</p>
    <div class="cols">
      <AppCard title="专业（岗课赛证）">
        <ul class="list">
          <li v-for="m in majors" :key="m.id">
            <button type="button" class="row" :class="{ 'is-on': m.id === majorId }" @click="pickMajor(m.id)">
              <strong>{{ m.name }}</strong>
              <small>{{ m.department }}</small>
              <div class="tags">
                <AppTag v-for="c in m.certificates" :key="c" tone="primary">{{ c }}</AppTag>
                <AppTag v-for="comp in m.competitions" :key="comp" tone="warning">{{ comp }}</AppTag>
              </div>
            </button>
          </li>
        </ul>
        <form class="add" @submit.prevent="addMajor">
          <input v-model="newMajor" class="inp" placeholder="新增专业名称（如：人工智能技术应用）" />
          <AppButton size="sm" type="submit" :disabled="!newMajor.trim() || busy">添加专业</AppButton>
        </form>
      </AppCard>

      <AppCard title="课程与关联知识库">
        <ul class="list">
          <li v-for="c in scopedCourses" :key="c.id">
            <button type="button" class="row" :class="{ 'is-on': c.id === courseId }" @click="courseId = c.id">
              <strong>{{ c.name }}</strong>
              <small>{{ c.teacherName }} · {{ c.semester }}</small>
            </button>
          </li>
          <li v-if="!scopedCourses.length" class="hint">该专业下暂无课程</li>
        </ul>
        <form v-if="majorId" class="add" @submit.prevent="addCourse">
          <input v-model="newCourse" class="inp" placeholder="新增课程名称" />
          <AppButton size="sm" type="submit" :disabled="!newCourse.trim() || busy">添加课程</AppButton>
        </form>
      </AppCard>

      <AppCard title="课时单元与备课入口">
        <ul class="list">
          <li v-for="u in scopedUnits" :key="u.id" class="unit">
            <div class="unit__top">
              <strong>{{ u.title }}</strong>
              <AppTag :tone="u.publishedToStudents ? 'success' : 'neutral'">
                {{ u.publishedToStudents ? '已同步学生端' : '仅教师可见' }}
              </AppTag>
            </div>
            <small class="unit__meta">{{ u.hours }} 学时 · {{ u.objectives[0] || '按 BOPPPS 备课' }}</small>
            <div class="unit__acts">
              <AppButton size="sm" variant="primary" @click="prepareUnit(u)">进入教学备课</AppButton>
              <AppButton size="sm" variant="outline" :disabled="busy" @click="togglePublish(u)">
                {{ u.publishedToStudents ? '撤回公开' : '同步学生端' }}
              </AppButton>
            </div>
          </li>
          <li v-if="!scopedUnits.length" class="hint">该课程下暂无课时单元</li>
        </ul>
        <form v-if="courseId" class="add" @submit.prevent="addUnit">
          <input v-model="newUnit" class="inp" placeholder="新增课时单元（如：第 3 单元：指针与内存）" />
          <AppButton size="sm" type="submit" :disabled="!newUnit.trim() || busy">添加课时</AppButton>
        </form>
      </AppCard>
    </div>
  </AppPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { AppButton, AppCard, AppPage, AppTag } from '@superedu/ui';
import { api, type CourseEntity, type LessonUnitEntity, type MajorEntity } from '@superedu/sdk';

const router = useRouter();
const majors = ref<MajorEntity[]>([]);
const courses = ref<CourseEntity[]>([]);
const units = ref<LessonUnitEntity[]>([]);
const majorId = ref('');
const courseId = ref('');
const newMajor = ref('');
const newCourse = ref('');
const newUnit = ref('');
const busy = ref(false);
const msg = ref('');

const scopedCourses = computed(() => courses.value.filter((c) => !majorId.value || c.majorId === majorId.value));
const scopedUnits = computed(() => units.value.filter((u) => !courseId.value || u.courseId === courseId.value));

function pickMajor(id: string): void {
  majorId.value = id;
  courseId.value = courses.value.find((c) => c.majorId === id)?.id ?? '';
}

async function load(): Promise<void> {
  try {
    const res = await api.get<{ majors: MajorEntity[]; courses: CourseEntity[]; units: LessonUnitEntity[] }>('/curriculum');
    majors.value = res.majors;
    courses.value = res.courses;
    units.value = res.units;
    if (!majorId.value && majors.value[0]) pickMajor(majors.value[0].id);
  } catch (err) {
    msg.value = '加载课程主数据失败：' + (err as Error).message;
  }
}

async function addMajor(): Promise<void> {
  busy.value = true;
  try {
    await api.post('/curriculum/majors', { name: newMajor.value.trim(), department: '教学学院' });
    newMajor.value = '';
    await load();
  } finally { busy.value = false; }
}

async function addCourse(): Promise<void> {
  busy.value = true;
  try {
    await api.post('/curriculum/courses', { majorId: majorId.value, name: newCourse.value.trim() });
    newCourse.value = '';
    await load();
  } finally { busy.value = false; }
}

async function addUnit(): Promise<void> {
  busy.value = true;
  try {
    await api.post('/curriculum/units', { courseId: courseId.value, title: newUnit.value.trim(), hours: 2 });
    newUnit.value = '';
    await load();
  } finally { busy.value = false; }
}

async function togglePublish(unit: LessonUnitEntity): Promise<void> {
  busy.value = true;
  try {
    await api.patch('/curriculum/units/' + unit.id + '/publish', { published: !unit.publishedToStudents });
    await load();
  } finally { busy.value = false; }
}

function prepareUnit(unit: LessonUnitEntity): void {
  const crs = courses.value.find((c) => c.id === unit.courseId);
  const prompt = '为课程《' + (crs?.name ?? '专业课') + '》的「' + unit.title + '」（' + unit.hours + ' 学时）设计 BOPPPS 教案并生成可交互 HTML5 课件';
  void router.push({ path: '/teaching', query: { prompt } });
}

onMounted(() => { void load(); });
</script>

<style scoped>
.cols { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); }
@media (max-width: 1080px) { .cols { grid-template-columns: 1fr; } }
.list { display: grid; gap: 8px; margin: 0 0 12px; padding: 0; list-style: none; }
.row {
  width: 100%; display: grid; gap: 4px; padding: 10px; border-radius: var(--radius-sm);
  border: 1px solid var(--color-border); background: var(--color-surface); text-align: left; cursor: pointer;
}
.row.is-on { border-color: var(--color-primary); background: var(--color-primary-soft); }
.row small { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.tags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.unit { padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-surface); display: grid; gap: 6px; }
.unit__top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.unit__meta { font-size: var(--font-size-xs); color: var(--color-text-tertiary); }
.unit__acts { display: flex; gap: 6px; flex-wrap: wrap; }
.add { display: flex; gap: 6px; margin-top: 8px; }
.inp { flex: 1; min-width: 0; padding: 6px 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); font-size: var(--font-size-xs); }
.hint { font-size: var(--font-size-xs); color: var(--color-text-tertiary); margin-bottom: 8px; }
</style>
