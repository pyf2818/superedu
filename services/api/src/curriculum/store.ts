/** 高职/高校「院系—专业—课程—课时」四级主数据存储（岗课赛证骨架） */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { CourseEntity, LessonUnitEntity, MajorEntity } from '../../../../packages/sdk/src/index.ts';

export interface CurriculumState {
  majors: MajorEntity[];
  courses: CourseEntity[];
  units: LessonUnitEntity[];
}

function seedCurriculum(): CurriculumState {
  return {
    majors: [
      {
        id: 'maj-soft',
        name: '软件技术（高职专科）',
        department: '信息工程学院',
        certificates: ['1+X Web前端开发', '1+X Python程序开发'],
        competitions: ['世界职业院校技能大赛 · 软件测试赛道', '蓝桥杯全国软件大赛'],
      },
      {
        id: 'maj-auto',
        name: '机电一体化技术（高职专科）',
        department: '智能制造学院',
        certificates: ['1+X 工业机器人操作与运维'],
        competitions: ['世界职业院校技能大赛 · 工业机器人集成赛道'],
      },
    ],
    courses: [
      {
        id: 'crs-python',
        majorId: 'maj-soft',
        name: 'Python 程序设计基础',
        teacherId: 'u-teacher-001',
        teacherName: '张老师',
        semester: '2026-2027-1',
        kbBaseIds: ['kb-python'],
      },
      {
        id: 'crs-ds',
        majorId: 'maj-soft',
        name: '数据结构与算法',
        teacherId: 'u-teacher-001',
        teacherName: '张老师',
        semester: '2026-2027-1',
        kbBaseIds: ['kb-ds'],
      },
    ],
    units: [
      {
        id: 'unit-fn',
        courseId: 'crs-python',
        title: '第 4 单元：函数的定义与参数传递',
        hours: 2,
        objectives: ['理解位置参数、默认参数与可变对象传参机制', '能编写模块化函数解决实训小任务'],
        artifactIds: [],
        publishedToStudents: true,
      },
      {
        id: 'unit-tree',
        courseId: 'crs-ds',
        title: '第 6 单元：二叉树遍历与应用',
        hours: 4,
        objectives: ['掌握前序/中序/后序递归与非递归遍历过程', '能用可视化过程解释栈帧变化'],
        artifactIds: [],
        publishedToStudents: true,
      },
    ],
  };
}

export class CurriculumStore {
  private readonly file: string;
  private state: CurriculumState;

  constructor(file: string) {
    this.file = file;
    this.state = this.load();
  }

  private load(): CurriculumState {
    if (!existsSync(this.file)) {
      const init = seedCurriculum();
      this.saveState(init);
      return init;
    }
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as CurriculumState;
    } catch {
      return seedCurriculum();
    }
  }

  private saveState(next: CurriculumState): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(next, null, 2), 'utf8');
  }

  snapshot(): CurriculumState {
    return {
      majors: [...this.state.majors],
      courses: [...this.state.courses],
      units: [...this.state.units],
    };
  }

  addMajor(input: Omit<MajorEntity, 'id'>): MajorEntity {
    const item: MajorEntity = { id: 'maj-' + Date.now().toString(36), ...input };
    this.state.majors.push(item);
    this.saveState(this.state);
    return item;
  }

  addCourse(input: Omit<CourseEntity, 'id'>): CourseEntity {
    const item: CourseEntity = { id: 'crs-' + Date.now().toString(36), ...input };
    this.state.courses.push(item);
    this.saveState(this.state);
    return item;
  }

  addUnit(input: Omit<LessonUnitEntity, 'id'>): LessonUnitEntity {
    const item: LessonUnitEntity = { id: 'unit-' + Date.now().toString(36), ...input };
    this.state.units.push(item);
    this.saveState(this.state);
    return item;
  }

  setUnitPublished(unitId: string, published: boolean): LessonUnitEntity | null {
    const unit = this.state.units.find((u) => u.id === unitId);
    if (!unit) return null;
    unit.publishedToStudents = published;
    this.saveState(this.state);
    return unit;
  }
}
