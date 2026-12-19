<!--
  知识库：把原来的「资料库 + 知识库 + 产物 + 专业与课程」合成一个模块，只留这一页。
  一个入口解决四件事：
   - 上传/导入：多格式（md/txt/csv/json/html/docx/xlsx/pptx/pdf/图片/压缩包）都收，支持整文件夹上传，原字节落盘；
   - 新建：页内新建 .md/.txt 文档或 .csv/.tsv 表格，直接落盘可预览；
   - 导出与删除：任意条目按原件下载；删除进回收站，可还原或彻底删除；
   - 检索：纯文本与 Office 文档抽取正文后可「加入检索库」，抽不到的（如 PDF）如实说明。
-->
<template>
  <div class="kb" :style="{ '--kb-rail-width': railWidth + 'px' }">
    <aside class="kb__rail">
      <p class="kb__railtitle">知识库</p>
      <button v-for="item in SECTIONS" :key="item.key" type="button" class="kb__nav"
        :class="{ 'is-on': section === item.key }" @click="section = item.key">
        <AppIcon :name="item.icon" :size="14" />
        <span class="kb__navlabel">{{ item.label }}</span>
        <span v-if="countOf(item.key) >= 0" class="kb__count">{{ countOf(item.key) }}</span>
      </button>
      <div class="kb__railacts">
        <button type="button" class="kb__btn kb__btn--primary" :disabled="busy" @click="pickFiles">
          <AppIcon name="plus" :size="13" /> 上传资料
        </button>
        <button type="button" class="kb__btn" :disabled="busy" @click="pickFolder">
          <AppIcon name="folder" :size="13" /> 上传文件夹
        </button>
        <button type="button" class="kb__btn" :disabled="busy" @click="openCreate">
          <AppIcon name="nib" :size="13" /> 新建文件
        </button>
        <button type="button" class="kb__btn" :disabled="busy" @click="load">刷新</button>
      </div>
      <input ref="fileInput" type="file" multiple class="kb__file" :accept="ACCEPT" @change="onFiles" />
      <input ref="folderInput" type="file" multiple webkitdirectory class="kb__file" @change="onFiles" />
      <p class="kb__railnote">支持 {{ ACCEPT_TEXT }}，可选整个文件夹；同名文件不覆盖，自动加序号。</p>
    </aside>

    <!-- 分区栏把手放在最外层网格上：aside 自己会裁剪溢出内容，放在里面拖不到 -->
    <PaneResizeHandle
      v-model:width="railWidth"
      class="kb__handle"
      storage-key="superedu:kb-rail-width"
      :min="160"
      :max="340"
      :initial="196"
      edge="right"
      placement="manual"
      label="调整知识库分区栏宽度"
    />

    <main class="kb__main">
      <header class="kb__head">
        <div>
          <h1 class="kb__title">{{ title }}</h1>
          <p class="kb__sub">{{ subtitle }}</p>
        </div>
        <p v-if="message" class="kb__msg" :class="{ 'kb__msg--bad': messageBad }">{{ message }}</p>
      </header>

      <div v-if="section === 'curriculum'" class="kb__panel">
        <CurriculumPanel />
      </div>

      <!-- 知识图谱：关联星图 / 主题簇两态，节点静止、光点沿关联流动；点节点右侧出窗口看全文 -->
      <div v-else-if="section === 'graph'" class="kb__graph">
        <KnowledgeGraph class="kb__graphcv" :nodes="graphNodes" :links="graphLinks" :loading="graphLoading" @pick="onGraphPick" @reload="buildGraph" />
      </div>

      <template v-else>
        <!-- 新建文件：页内表单，Electron 下 window.prompt 不可用，也不该把人踢去任务页 -->
        <form v-if="creating" class="kb__create" @submit.prevent="submitCreate">
          <input ref="createInput" v-model="newName" class="kb__search"
            placeholder="文件名，如 课程讲义.md；.md / .txt 为文档，.csv / .tsv 为表格" />
          <button type="submit" class="kb__btn kb__btn--primary" :disabled="busy || !newName.trim()">创建</button>
          <button type="button" class="kb__btn" :disabled="busy" @click="cancelCreate">取消</button>
        </form>

        <div class="kb__tools">
          <input v-model="keyword" class="kb__search" placeholder="搜索文件名或摘要" />
          <span class="kb__hint">{{ filtered.length }} 份{{ keyword ? '（筛选中）' : '' }}</span>
        </div>

        <p v-if="loading" class="kb__state">读取中…</p>
        <p v-else-if="error" class="kb__state kb__state--bad">{{ error }}</p>
        <p v-else-if="!filtered.length" class="kb__state">{{ emptyText }}</p>

        <ul v-else class="kb__list">
          <li v-for="item in filtered" :key="item.id" class="kb__row" :class="{ 'is-on': current?.id === item.id }">
            <button type="button" class="kb__pick" :disabled="section === 'trash'" @click="open(item)">
              <span class="kb__ext" :class="'kb__ext--' + toneOf(item)">{{ extLabel(item.name) }}</span>
              <span class="kb__rowtext">
                <span class="kb__name">{{ item.name }}</span>
                <span class="kb__meta">
                  {{ item.id.startsWith('artifacts:') ? 'Agent 产物' : '我上传的' }} · {{ sizeText(item.size) }} · {{ timeText(item.updatedAt) }}
                  <span v-if="section !== 'trash' && indexed.has(item.name)" class="kb__badge">已入检索</span>
                </span>
              </span>
            </button>
            <span class="kb__rowacts">
              <template v-if="section === 'trash'">
                <button type="button" class="kb__link" :disabled="busy" @click="restore(item)">还原</button>
                <button type="button" class="kb__link kb__link--danger" :disabled="busy" @click="purge(item)">彻底删除</button>
              </template>
              <template v-else>
                <a class="kb__link" :href="exportUrl(item.id)" download>导出</a>
                <button type="button" class="kb__link" :disabled="busy" @click="index(item)">加入检索</button>
                <button type="button" class="kb__link kb__link--danger" :disabled="busy" @click="remove(item)">删除</button>
              </template>
            </span>
          </li>
        </ul>
      </template>
    </main>

    <!-- 预览：右侧抽屉窗口，盖在列表上，不把正文挤成一列；内容给全文 -->
    <FilePreviewDrawer :item="current" :busy="busy" @close="current = null" @index="index" />
  </div>
</template>

<script setup lang="ts">
import { AppIcon, PaneResizeHandle, usePaneResize } from '@superedu/ui';
import { libraryExportUrl, type LibraryItem } from '../../app/api-library.ts';
import CurriculumPanel from './CurriculumPanel.vue';
import { SECTIONS } from './kb-sections.ts';
import KnowledgeGraph from './graph/KnowledgeGraph.vue';
import FilePreviewDrawer from './FilePreviewDrawer.vue';
import { useKbHub } from './useKbHub.ts';

const {
  indexed, section, keyword, loading, busy, error, message, messageBad, current, creating, newName,
  createInput, fileInput, folderInput, graphNodes, graphLinks, graphLoading, filtered, title, subtitle, emptyText,
  ACCEPT, ACCEPT_TEXT, countOf, load, pickFiles, pickFolder, onFiles, openCreate, cancelCreate,
  submitCreate, open, remove, restore, purge, buildGraph, onGraphPick, index,
} = useKbHub();

/** 左侧分区栏宽度：可拖拽，记得住 */
const { width: railWidth } = usePaneResize({
  storageKey: 'superedu:kb-rail-width',
  min: 160,
  max: 340,
  initial: 196,
  edge: 'right',
});

function extLabel(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase().slice(0, 4) : 'file';
}

function toneOf(item: LibraryItem): string {
  const ext = extLabel(item.name);
  if (['pdf'].includes(ext)) return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return 'img';
  if (['docx', 'xlsx', 'pptx'].includes(ext)) return 'office';
  return 'text';
}

function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + 'MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + 'KB';
  return bytes + 'B';
}

function timeText(at: number): string {
  if (!at) return '—';
  const d = new Date(at);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function exportUrl(id: string): string {
  return libraryExportUrl(id);
}
</script>

<style src="./kb.css"></style>
