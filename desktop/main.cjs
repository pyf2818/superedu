/**
 * SuperEdu 教学工作站 · Electron 桌面主进程
 * 一个安装包内置：后端接口子进程 + 教师端 / 学生端 / 管理端三套前端产物。
 * 菜单「工作端」或启动页可随时切换；三端用独立主机名隔离 Cookie，互不串登录态。
 */
'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { createStaticServer } = require('./static-server.cjs');

const ROLES = ['teacher', 'student', 'admin'];
const ROLE_LABEL = { teacher: '教师端', student: '学生端', admin: '管理端' };

let mainWindow = null;
let apiChild = null;
let staticServer = null;
let webBase = null;
let logFile = '';
let prefsFile = '';

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const net = require('node:net');
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolvePort(port));
    });
  });
}

function log(line) {
  const text = '[desktop] ' + line;
  console.log(text);
  if (!logFile) return;
  try {
    appendFileSync(logFile, new Date().toISOString() + ' ' + text + '\n');
  } catch {
    /* 日志写失败不影响运行 */
  }
}

function readPrefs() {
  try {
    return JSON.parse(readFileSync(prefsFile, 'utf8'));
  } catch {
    return {};
  }
}

function savePrefs(patch) {
  try {
    writeFileSync(prefsFile, JSON.stringify({ ...readPrefs(), ...patch }, null, 2));
  } catch {
    /* 偏好写失败不影响运行 */
  }
}

function workspaceDir() {
  if (process.env.SUPEREDU_WORKSPACE) return process.env.SUPEREDU_WORKSPACE;
  if (!app.isPackaged) return join(app.getAppPath(), '.superedu-workspace');
  const dir = join(app.getPath('userData'), 'workspace');
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function waitHealth(port, child, timeoutMs = 40000) {
  const started = Date.now();
  let exited = null;
  let spawnError = '';
  child.once('exit', (code) => {
    exited = code;
  });
  child.once('error', (err) => {
    spawnError = err.message;
  });
  while (Date.now() - started < timeoutMs) {
    if (spawnError) return { ok: false, reason: '后端进程无法启动：' + spawnError };
    if (exited !== null) return { ok: false, reason: '后端进程已退出（code=' + exited + '）' };
    try {
      const res = await fetch('http://127.0.0.1:' + port + '/api/v1/health');
      if (res.ok) return { ok: true, health: await res.json() };
    } catch {
      /* 尚未就绪 */
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return { ok: false, reason: '后端在 ' + Math.round(timeoutMs / 1000) + ' 秒内未就绪' };
}

function startApi(apiPort, workspace) {
  // 打包版后端源码在 app.asar.unpacked 的真实目录里：子进程 cwd 不能用 asar 虚拟路径
  const appRoot = app.isPackaged
    ? app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked')
    : app.getAppPath();
  const serverScript = join(appRoot, 'services', 'api', 'src', 'server.ts');
  if (!existsSync(serverScript)) {
    return { ok: false, reason: '缺少后端源码：' + serverScript };
  }
  log('启动后端：script=' + serverScript + ' cwd=' + appRoot);
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    SUPEREDU_PORT: String(apiPort),
    SUPEREDU_HOST: '127.0.0.1',
    SUPEREDU_WORKSPACE: workspace,
    SUPEREDU_DESKTOP: '1',
  };
  apiChild = spawn(process.execPath, [serverScript], {
    cwd: appRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const pipe = (chunk) => {
    for (const row of chunk.toString('utf8').split(/\r?\n/)) {
      if (row.trim()) log(row);
    }
  };
  apiChild.stdout.on('data', pipe);
  apiChild.stderr.on('data', pipe);
  return { ok: true };
}

function stopApi() {
  if (!apiChild) return;
  try {
    apiChild.kill();
  } catch {
    /* 已退出 */
  }
  apiChild = null;
}

function allowedOrigins() {
  return ROLES.map((role) => webBase[role]);
}

function showLauncher() {
  if (!mainWindow) return;
  mainWindow.setTitle('SuperEdu 教学工作站');
  void mainWindow.loadFile(join(__dirname, 'launcher.html'));
}

function loadRole(role) {
  if (!ROLES.includes(role) || !mainWindow) return false;
  savePrefs({ lastRole: role });
  void mainWindow.loadURL(webBase[role] + '/');
  return true;
}

function buildMenu() {
  const template = [
    {
      label: '工作端',
      submenu: [
        ...ROLES.map((role, index) => ({
          label: ROLE_LABEL[role],
          accelerator: 'CmdOrCtrl+' + (index + 1),
          click: () => loadRole(role),
        })),
        { type: 'separator' },
        { label: '返回工作端选择', accelerator: 'CmdOrCtrl+0', click: () => showLauncher() },
        { type: 'separator' },
        { label: '退出', role: 'quit' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '刷新', role: 'reload' },
        { label: '强制刷新', role: 'forceReload' },
        { type: 'separator' },
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
        { label: '实际大小', role: 'resetZoom' },
        { label: '全屏', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: '开发者工具', role: 'toggleDevTools' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于 SuperEdu 教学工作站',
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: '关于',
              message: 'SuperEdu 教学工作站',
              detail:
                '版本 ' + app.getVersion() + '\n' +
                '教师端 · 学生端 · 管理端 与后端服务一体化桌面应用\n' +
                '数据目录：' + workspaceDir() + '\n' +
                '日志：' + logFile,
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#f6f7f5',
    title: 'SuperEdu 教学工作站',
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());

  // 站外链接一律交给系统浏览器；窗口内只允许在本应用的三端 origin 与启动页之间跳转
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !allowedOrigins().some((o) => url.startsWith(o))) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const ok = allowedOrigins().some((o) => url === o || url.startsWith(o + '/')) || url.startsWith('file://');
    if (!ok) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  ipcMain.handle('desktop:switch', (_event, role) => loadRole(String(role)));
  ipcMain.handle('desktop:launcher', () => {
    showLauncher();
    return true;
  });
  ipcMain.handle('desktop:origins', () => ({ ...webBase }));
}

async function boot() {
  const userData = app.getPath('userData');
  mkdirSync(join(userData, 'logs'), { recursive: true });
  logFile = join(userData, 'logs', 'desktop.log');
  prefsFile = join(userData, 'desktop-prefs.json');
  log('启动：electron=' + process.versions.electron + ' node=' + process.versions.node + ' packaged=' + app.isPackaged);

  const workspace = workspaceDir();
  const apiPort = await getFreePort();
  const started = startApi(apiPort, workspace);
  if (!started.ok) {
    log('启动失败：' + started.reason);
    dialog.showErrorBox('SuperEdu 无法启动', started.reason);
    app.quit();
    return;
  }
  const health = await waitHealth(apiPort, apiChild);
  if (!health.ok) {
    log('后端启动失败：' + health.reason);
    const tail = existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n').slice(-12).join('\n') : '';
    stopApi();
    dialog.showErrorBox('SuperEdu 后端启动失败', health.reason + '\n\n' + tail + '\n\n完整日志：' + logFile);
    app.quit();
    return;
  }
  log('后端就绪 port=' + apiPort + ' workspace=' + workspace + ' model=' + health.health?.model);

  const appsRoot = join(app.getAppPath(), 'apps');
  staticServer = await createStaticServer({ appsRoot, apiPort });
  const webPort = staticServer.port;
  webBase = {
    teacher: 'http://127.0.0.1:' + webPort,
    student: 'http://localhost:' + webPort,
    admin: 'http://[::1]:' + webPort,
  };
  log('前端服务 port=' + webPort + ' ' + JSON.stringify(webBase));

  buildMenu();
  createWindow();

  const lastRole = readPrefs().lastRole;
  if (ROLES.includes(lastRole)) loadRole(lastRole);
  else showLauncher();

  if (process.env.SUPEREDU_DESKTOP_DEBUG === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.on('window-all-closed', () => {
    app.quit();
  });
  app.on('before-quit', () => {
    stopApi();
    if (staticServer) void staticServer.close();
  });
  app.whenReady().then(boot).catch((err) => {
    log('启动异常：' + (err instanceof Error ? (err.stack || err.message) : String(err)));
    dialog.showErrorBox('SuperEdu 启动异常', err instanceof Error ? (err.stack || err.message) : String(err));
    app.quit();
  });
}
