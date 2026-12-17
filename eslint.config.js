import js from '@eslint/js';
import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

/** 平台工程规则：可读性上限 + 结构约束，防止巨型文件与巨型组件回溯。 */
export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '.tmp/**', 'temp/**', 'release/**', '.omc/**', 'packages/design-tokens/generated/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/essential'],
  {
    // .vue 内的 <script lang="ts"> 交给 TS 解析器
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser, extraFileExtensions: ['.vue'] } },
  },
  {
    files: ['**/*.{ts,vue,mjs,js}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { window: 'readonly', document: 'readonly', localStorage: 'readonly', console: 'readonly' },
    },
    rules: {
      // —— 防巨型文件：单文件 300 行、单函数 60 行的硬上限 ——
      'max-lines': ['error', { max: 300, skipBlankLines: false, skipComments: false }],
      'max-lines-per-function': ['warn', { max: 60, skipBlankLines: true, skipComments: true }],
      'max-depth': ['error', 4],
      'complexity': ['warn', 12],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'error',
      // 该规则需要 type-aware linting（projectService），M2 引入后再开启为 error
      '@typescript-eslint/consistent-type-imports': 'off',
      'vue/multi-word-component-names': 'off',
      // 纯排版规则交给编辑器/后续 Prettier，避免与紧凑写法互相打架
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-self-closing': 'off',
      'vue/attributes-order': 'off',
      'vue/component-api-style': ['error', ['script-setup']],
      'vue/block-order': ['error', { order: ['template', 'script', 'style'] }],
    },
  },
  {
    // Node 侧脚本（工具链与部署启动器）：允许 node 全局变量，体积上限放宽
    files: ['tools/**/*.mjs', 'tools/**/*.js', 'tools/**/*.cjs', 'deploy/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly', console: 'readonly', Buffer: 'readonly',
        // CommonJS 夹具（如 tools/fixtures/model-stub.cjs）要 module/require；mjs 里的 Buffer 也要认
        module: 'readonly', require: 'readonly', __dirname: 'readonly', __filename: 'readonly',
        setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
        URL: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly',
      },
    },
    rules: { 'max-lines': ['error', { max: 450 }] },
  },
  {
    // tools/scaffold 为一次性脚手架生成器，生成结构后即冻结，豁免体积限制
    files: ['tools/scaffold/**/*.mjs'],
    rules: { 'max-lines': 'off' },
  },
  {
    // Electron 桌面壳：CommonJS 入口，允许 require/module/__dirname/process
    files: ['desktop/**/*.cjs', 'desktop/**/*.mjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: {
        process: 'readonly', console: 'readonly', Buffer: 'readonly', require: 'readonly',
        module: 'readonly', exports: 'writable', __dirname: 'readonly', __filename: 'readonly',
        setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
        URL: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly', fetch: 'readonly',
      },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
      'max-lines': ['error', { max: 380 }],
    },
  },
];
