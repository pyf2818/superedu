/**
 * Electron 打包配置：教师端 / 学生端 / 管理端 + 后端运行时打进同一个安装包。
 * 用法：npm run desktop:build（会先构建三端产物，再出 NSIS 安装包到 release/）。
 */
module.exports = {
  appId: 'cn.superedu.workstation',
  productName: 'SuperEdu 教学工作站',
  copyright: 'SuperEdu',
  directories: {
    output: 'release',
    buildResources: 'desktop/build',
  },
  files: [
    'desktop/**/*',
    '!desktop/build/*.ps1',
    'apps/teacher-web/dist/**/*',
    'apps/student-web/dist/**/*',
    'apps/admin-web/dist/**/*',
    'services/api/src/**/*',
    'services/render/src/**/*',
    'services/local-agent/src/**/*',
    'agent-runtime/src/**/*',
    'packages/sdk/src/**/*',
    'package.json',
    '!node_modules/**/*',
  ],
  asar: true,
  // 后端用 Electron 内置 Node 直接启动 TS 源码（Node 24 原生类型擦除）；解包成真实文件，避开 asar 内加载器限制
  asarUnpack: ['services/**', 'agent-runtime/**', 'packages/sdk/src/**'],
  npmRebuild: false,
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'desktop/build/icon.png',
    artifactName: 'SuperEdu-Setup-${version}.${ext}',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'SuperEdu 教学工作站',
    installerLanguages: ['zh_CN'],
    language: '2052',
    deleteAppDataOnUninstall: false,
  },
};
