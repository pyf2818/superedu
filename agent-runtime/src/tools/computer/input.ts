/**
 * 真实键鼠输入通道（Windows，写操作）。
 *
 * 与 desktop.ts 的分工：desktop 只「看」（读窗口、截屏），本文件才「动」（移动、点击、键入、滚轮）。
 * 因此本文件产出的动作全部是 L2 以上，只能由「逐次授权」的调用方使用：
 * 本地代理（services/local-agent）收到一次性 nonce 后才调用，内核工具不得直接调这里。
 *
 * 为什么不用原生依赖：真正发消息的是 user32 的 SendInput / SetCursorPos，
 * 由 PowerShell 现场 Add-Type 编译一小段 C# 调用，离线包不必带 exe，也不引入 npm 原生模块。
 * 中文输入走 KEYEVENTF_UNICODE（按字符发 unicode 扫描码），不依赖输入法与剪贴板。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type InputKind = 'move' | 'click' | 'type' | 'key' | 'wheel';

export const INPUT_KINDS: InputKind[] = ['move', 'click', 'type', 'key', 'wheel'];

/** 这些键/组合即使拿到授权也不做：系统级热键与注销锁屏不属于教学操作 */
export const BLOCKED_KEYS = ['win', 'lwin', 'rwin', 'alt+f4', 'alt+tab', 'ctrl+shift+esc', 'ctrl+alt+del', 'power', 'sleep'];

/** 允许发送的按键（不支持的一律拒绝，不做「猜一个差不多的」） */
const VK: Record<string, number> = {
  enter: 13, tab: 9, esc: 27, escape: 27, space: 32, backspace: 8, delete: 46,
  up: 38, down: 40, left: 37, right: 39, home: 36, end: 35, pageup: 33, pagedown: 34,
  ctrl: 17, shift: 16, alt: 18,
};

export interface InputAction {
  kind: InputKind;
  x?: number;
  y?: number;
  text?: string;
  key?: string;
  button?: 'left' | 'right';
  amount?: number;
}

export interface InputResult {
  ok: boolean;
  action: string;
  detail: string;
  /** 执行后的前台窗口标题：让调用方前后对照，确认动作落在预期窗口 */
  foreground?: string;
  error?: string;
}

const MAX_TEXT = 2000;
const MAX_COORD = 20000;

/** 参数校验：先说不合法，再谈执行；返回拒绝原因而不是抛异常 */
export function validateInput(action: InputAction): { ok: true } | { ok: false; reason: string; code: string } {
  if (!INPUT_KINDS.includes(action.kind)) return { ok: false, code: 'bad_kind', reason: '不支持的动作类型：' + String(action.kind) };
  if (action.kind === 'move' || action.kind === 'click') {
    const { x, y } = action;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, code: 'bad_coord', reason: '需要整数坐标 x / y' };
    if ((x as number) < 0 || (y as number) < 0 || (x as number) > MAX_COORD || (y as number) > MAX_COORD) {
      return { ok: false, code: 'bad_coord', reason: '坐标超出可操作范围（0–' + MAX_COORD + '）' };
    }
  }
  if (action.kind === 'type') {
    const text = action.text ?? '';
    if (!text) return { ok: false, code: 'bad_text', reason: '需要 text' };
    if (text.length > MAX_TEXT) return { ok: false, code: 'bad_text', reason: '单次键入不超过 ' + MAX_TEXT + ' 字符' };
  }
  if (action.kind === 'key') {
    const key = (action.key ?? '').trim().toLowerCase();
    if (BLOCKED_KEYS.includes(key)) return { ok: false, code: 'blocked_key', reason: '系统级热键永久禁止：' + key };
    if (!(key in VK)) return { ok: false, code: 'unknown_key', reason: '不支持的按键：' + (key || '（空）') + '（可用 ' + Object.keys(VK).join('/') + '）' };
  }
  if (action.kind === 'wheel') {
    const amount = action.amount;
    if (!Number.isInteger(amount) || (amount as number) === 0 || Math.abs(amount as number) > 1200) {
      return { ok: false, code: 'bad_amount', reason: '滚轮量需为 -1200～1200 之间的非零整数' };
    }
  }
  return { ok: true };
}

export function describeInput(action: InputAction): string {
  if (action.kind === 'move') return '把鼠标移到 (' + action.x + ', ' + action.y + ')';
  if (action.kind === 'click') return (action.button === 'right' ? '右键' : '左键') + '点击 (' + action.x + ', ' + action.y + ')';
  if (action.kind === 'type') return '键入「' + String(action.text ?? '').slice(0, 40) + '」' + (String(action.text ?? '').length > 40 ? '…' : '');
  if (action.kind === 'key') return '按键 ' + action.key;
  return '滚轮 ' + action.amount;
}

const CS = `
using System;
using System.Runtime.InteropServices;
public class FxInput {
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy, data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public int flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct IU { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] struct IN { public int type; public IU u; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, IN[] p, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  const int MOUSE = 0, KEY = 1;
  static int Size { get { return Marshal.SizeOf(typeof(IN)); } }
  public static void Move(int x, int y) { if (!SetCursorPos(x, y)) throw new Exception("SetCursorPos failed"); }
  static void Mouse(int flags, int data) { var a = new IN[1]; a[0].type = MOUSE; a[0].u.mi.flags = flags; a[0].u.mi.data = data; SendInput(1, a, Size); }
  public static void Click(string b) { if (b == "right") { Mouse(0x0008, 0); Mouse(0x0010, 0); } else { Mouse(0x0002, 0); Mouse(0x0004, 0); } }
  public static void Wheel(int d) { Mouse(0x0800, d); }
  public static void Key(int vk) { var a = new IN[2]; a[0].type = KEY; a[0].u.ki.vk = (ushort)vk; a[0].u.ki.flags = 0; a[1] = a[0]; a[1].u.ki.flags = 0x0002; SendInput(2, a, Size); }
  public static void Type(string text) {
    foreach (char c in text) {
      var a = new IN[2];
      a[0].type = KEY; a[0].u.ki.scan = c; a[0].u.ki.flags = 0x0004;
      a[1] = a[0]; a[1].u.ki.flags = 0x0004 | 0x0002;
      SendInput(2, a, Size);
      System.Threading.Thread.Sleep(8);
    }
  }
}
`;

function psQuote(text: string): string {
  return "'" + text.replace(/'/g, "''") + "'";
}

function buildScript(action: InputAction, textFile: string): string {
  const head = "$ErrorActionPreference = 'Stop'\nAdd-Type -TypeDefinition @'\n" + CS + "\n'@\n";
  if (action.kind === 'move') return head + '[FxInput]::Move(' + action.x + ', ' + action.y + ')\n"moved"';
  if (action.kind === 'click') return head + '[FxInput]::Move(' + action.x + ', ' + action.y + ')\n[FxInput]::Click(' + psQuote(action.button === 'right' ? 'right' : 'left') + ')\n"clicked"';
  if (action.kind === 'wheel') return head + '[FxInput]::Wheel(' + action.amount + ')\n"wheeled"';
  if (action.kind === 'key') return head + '[FxInput]::Key(' + VK[(action.key ?? '').toLowerCase()] + ')\n"keyed"';
  return head + '$t = [System.IO.File]::ReadAllText(' + psQuote(textFile) + ', [System.Text.Encoding]::UTF8)\n[FxInput]::Type($t)\n"typed ' + String(action.text ?? '').length + '"';
}

/** 前台窗口标题：执行前后各读一次，作为「动作落在哪个窗口」的证据 */
const FOREGROUND = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class FxFore {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder t, int c);
  public static string Get() { var sb = new StringBuilder(512); GetWindowText(GetForegroundWindow(), sb, 512); return sb.ToString(); }
}
"@
[FxFore]::Get()
`;

/** 真实执行一次输入动作。任何异常都转成 ok=false，不吞掉、不假装成功 */
export function runInput(action: InputAction): InputResult {
  const checked = validateInput(action);
  const label = describeInput(action);
  if (!checked.ok) return { ok: false, action: label, detail: checked.reason, error: checked.code };
  if (process.platform !== 'win32') return { ok: false, action: label, detail: '当前只在 Windows 上接入键鼠通道', error: 'unsupported_platform' };
  let textFile = '';
  try {
    if (action.kind === 'type') {
      const dir = mkdtempSync(join(tmpdir(), 'fxz-input-'));
      textFile = join(dir, 'text.txt');
      writeFileSync(textFile, action.text ?? '', 'utf8');
    }
    const before = psRun(FOREGROUND, 6000);
    const out = psRun(buildScript(action, textFile), 20000);
    const after = psRun(FOREGROUND, 6000);
    return { ok: true, action: label, detail: (out || 'ok') + '；前台 ' + (before || '未识别') + ' → ' + (after || '未识别'), foreground: after };
  } catch (err) {
    return { ok: false, action: label, detail: err instanceof Error ? err.message : String(err), error: 'input_failed' };
  }
}

function psRun(script: string, timeoutMs: number): string {
  return execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { timeout: timeoutMs, encoding: 'utf8', windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
  ).trim();
}