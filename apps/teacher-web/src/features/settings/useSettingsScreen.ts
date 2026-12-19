/**
 * 设置窗口的数据与动作：页面只负责摆放，读写与「谁先刷新」都在这里收口。
 * 口径：偏好永远以服务端返回为准；保存失败不改本地状态，避免界面显示「已保存」其实没落盘。
 */
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  auth, diagnoseSystem, fetchHealth, fetchPrefs, fetchPrefsVersions, roleLabel, rollbackPrefs, savePrefs,
  sessionBadge, setImageKey, setModelKey, testImageModel, testModel, testRouteModel, wallpaperCss,
  type DiagReport, type HealthInfo, type ModelCapability, type ModelStatus, type PrefsVersionView,
  type SessionRecord, type SettingsPatch, type UserPrefs,
} from '@superedu/sdk';
import { applyWallpaper, useTheme, type SettingsContext, type ThemeMode } from '@superedu/ui';
import { session, signOut } from '../../app/auth.ts';

export function useSettingsScreen() {
  const router = useRouter();
  const prefs = ref<UserPrefs | null>(null);
  const status = ref<ModelStatus>({ activeLabel: '-', applied: true, savedProfile: false, hint: '' });
  const versions = ref<PrefsVersionView[]>([]);
  const sessions = ref<SessionRecord[]>([]);
  const health = ref<HealthInfo | null>(null);
  const busy = ref(false);
  const notice = ref('');
  const testText = ref('');
  const imageTestText = ref('');
  const routeTestText = ref<Record<string, string>>({});
  const diagnostics = ref<DiagReport | null>(null);
  const diagnosing = ref(false);
  const { mode, resolved, setMode } = useTheme();

  /** 壁纸立刻生效：不用等重启，也不用刷新页面 */
  function paintWallpaper(next: UserPrefs): void {
    const wall = next.appearance?.wallpaper;
    applyWallpaper({ css: wallpaperCss(wall), dim: wall?.dim ?? 0 });
  }

  const account = computed(() => ({
    name: session.value?.name ?? '未登录',
    account: session.value?.account ?? '-',
    roleLabel: roleLabel(session.value?.role ?? 'teacher'),
    orgName: session.value?.orgName ?? '',
    badge: sessionBadge(session.value),
  }));

  const ctx = computed<SettingsContext | null>(() => (prefs.value
    ? {
        prefs: prefs.value, status: status.value, themeMode: mode.value, resolved: resolved.value,
        busy: busy.value, testText: testText.value, imageTestText: imageTestText.value, versions: versions.value,
        account: account.value, sessions: sessions.value, health: health.value, notice: notice.value,
        routeTestText: routeTestText.value, diagnostics: diagnostics.value, diagnosing: diagnosing.value,
      }
    : null));

  async function load(): Promise<void> {
    const data = await fetchPrefs();
    prefs.value = data.prefs;
    status.value = data.status;
    // 不在加载时用服务端偏好覆盖本机主题：顶栏切的主题只写本机，打开设置不该变脸
    paintWallpaper(data.prefs);
    await Promise.all([loadVersions(), loadSessions(), loadHealth()]);
  }

  async function loadVersions(): Promise<void> {
    try { versions.value = (await fetchPrefsVersions()).versions; } catch { versions.value = []; }
  }

  async function loadSessions(): Promise<void> {
    try { sessions.value = (await auth.sessions()).items; } catch { sessions.value = []; }
  }

  async function loadHealth(): Promise<void> {
    try { health.value = await fetchHealth(); } catch { health.value = null; }
  }

  onMounted(() => { load().catch((err: Error) => { notice.value = '读取设置失败：' + err.message; }); });

  async function save(patch: SettingsPatch): Promise<void> {
    busy.value = true;
    try {
      const data = await savePrefs(patch);
      prefs.value = data.prefs;
      status.value = data.status;
      notice.value = '已保存 ' + describe(patch);
      paintWallpaper(data.prefs);
      await loadVersions();
    } catch (err) {
      notice.value = '保存失败：' + (err as Error).message;
    } finally {
      busy.value = false;
    }
  }

  async function changeTheme(next: ThemeMode): Promise<void> {
    setMode(next);
    await save({ theme: next });
  }

  async function changeKey(payload: { action: 'set' | 'clear'; apiKey?: string }): Promise<void> {
    busy.value = true;
    try {
      const data = await setModelKey(payload.action, payload.apiKey);
      if (prefs.value) prefs.value = { ...prefs.value, model: data.model };
      status.value = data.status;
      notice.value = payload.action === 'set' ? '密钥已保存（只上行，界面只见掩码）' : '密钥已删除';
      await loadVersions();
    } catch (err) {
      notice.value = '密钥操作失败：' + (err as Error).message;
    } finally {
      busy.value = false;
    }
  }

  async function test(): Promise<void> {
    busy.value = true;
    testText.value = '正在发起 1 token 探针…';
    try {
      const { result } = await testModel();
      testText.value = result.status === 'ok'
        ? '连通性正常（' + (result.latencyMs ?? 0) + ' ms）'
        : result.detail;
    } catch (err) {
      testText.value = '测试失败：' + (err as Error).message;
    } finally {
      busy.value = false;
    }
  }

  /** 生图密钥：与对话密钥同一套规则（只上行），但键位分开存 */
  async function changeImageKey(payload: { action: 'set' | 'clear'; apiKey?: string }): Promise<void> {
    busy.value = true;
    try {
      const data = await setImageKey(payload.action, payload.apiKey);
      prefs.value = data.prefs;
      status.value = data.status;
      notice.value = payload.action === 'set' ? '生图密钥已保存' : '生图密钥已删除';
      await loadVersions();
    } catch (err) {
      notice.value = '生图密钥操作失败：' + (err as Error).message;
    } finally {
      busy.value = false;
    }
  }

  /** 生图探针只验证连通性，不真实出图，避免产生计费 */
  async function testImage(): Promise<void> {
    busy.value = true;
    imageTestText.value = '正在探测生图接口…';
    try {
      const { result } = await testImageModel();
      imageTestText.value = result.status === 'ok'
        ? '生图接口连通（' + (result.latencyMs ?? 0) + ' ms）'
        : result.detail;
    } catch (err) {
      imageTestText.value = '生图测试失败：' + (err as Error).message;
    } finally {
      busy.value = false;
    }
  }

  async function rollback(version: number): Promise<void> {
    busy.value = true;
    try {
      const data = await rollbackPrefs(version);
      prefs.value = data.prefs;
      setMode(data.prefs.theme);
      paintWallpaper(data.prefs);
      notice.value = data.from ? '已回滚到 v' + data.from.version + '（密钥不参与回滚）' : '已回滚';
      await Promise.all([loadVersions(), loadHealth()]);
    } catch (err) {
      notice.value = '回滚失败：' + (err as Error).message;
    } finally {
      busy.value = false;
    }
  }

  /** 能力位连通性：探的是该能力位实际会走的模型，结论按能力位分开存 */
  async function testRoute(capability: ModelCapability): Promise<void> {
    busy.value = true;
    try {
      const { result, target, note } = await testRouteModel(capability);
      const text = result.status === 'ok'
        ? '连通性正常（' + (result.latencyMs ?? 0) + ' ms）· ' + target
        : result.detail;
      routeTestText.value = { ...routeTestText.value, [capability]: text + '（' + note + '）' };
    } catch (err) {
      routeTestText.value = { ...routeTestText.value, [capability]: '测试失败：' + (err as Error).message };
    } finally {
      busy.value = false;
    }
  }

  /** 系统自检：只读检查，逐项给结论与下一步 */
  async function diagnose(): Promise<void> {
    diagnosing.value = true;
    notice.value = '正在自检…';
    try {
      diagnostics.value = await diagnoseSystem();
      notice.value = '自检完成：正常 ' + diagnostics.value.summary.ok + ' · 提醒 ' + diagnostics.value.summary.warn + ' · 异常 ' + diagnostics.value.summary.error;
    } catch (err) {
      notice.value = '自检失败：' + (err as Error).message;
    } finally {
      diagnosing.value = false;
    }
  }

  async function logoutAll(): Promise<void> {
    busy.value = true;
    try {
      const data = await auth.logoutAll(true);
      notice.value = '已吊销 ' + data.revoked + ' 个其它会话，当前窗口保持登录';
      await loadSessions();
    } catch (err) {
      notice.value = '吊销失败：' + (err as Error).message;
    } finally {
      busy.value = false;
    }
  }

  async function leave(): Promise<void> {
    await signOut();
    await router.replace('/');
  }

  /** 关闭：优先回到来处；直接打开设置窗口时回首页，避免把用户留在空历史里 */
  function close(): void {
    if (window.history.length > 1) router.back();
    else router.replace('/');
  }

  /** 真·独立窗口：同一个会话 Cookie，改的是同一份偏好 */
  function openWindow(): void {
    const base = window.location.origin + window.location.pathname;
    window.open(base + '#/settings', 'superedu-settings', 'width=1120,height=820');
  }

  return { ctx, save, changeTheme, changeKey, test, changeImageKey, testImage, rollback, logoutAll, leave, close, openWindow, testRoute, diagnose };
}

/** 保存提示只说改了什么，不把整个偏好倒出来 */
function describe(patch: SettingsPatch): string {
  const parts: string[] = [];
  if (patch.theme) parts.push('主题');
  if (patch.model) parts.push('模型配置');
  if (patch.image) parts.push('生图模型');
  if (patch.workbench) parts.push('工作台偏好');
  if (patch.notifications) parts.push('通知');
  if (patch.privacy) parts.push('隐私');
  if (patch.appearance) parts.push('壁纸');
  if (patch.routing) parts.push('能力位路由');
  if (patch.profile) parts.push('画像');
  return parts.length ? parts.join(' / ') : '偏好';
}