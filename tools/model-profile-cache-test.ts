/** 回归：保存偏好后，主模型「是否已生效」必须立刻反映新 base URL，不能等重启。 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaults, savePrefs } from '../services/api/src/routes/settings-prefs.ts';
import { savedProfileApplied } from '../services/api/src/model-profile.ts';

const root = mkdtempSync(join(tmpdir(), 'superedu-profile-cache-'));
try {
  const activeBaseUrl = 'https://model-a.example/v1';
  const env = { SUPEREDU_MODEL_BASE_URL: activeBaseUrl, SUPEREDU_MODEL_NAME: 'demo-model' };
  const prefsA = defaults('teacher');
  prefsA.model = { ...prefsA.model, baseUrl: activeBaseUrl, model: 'demo-model' };
  savePrefs(root, 'teacher', prefsA);

  assert.equal(savedProfileApplied(root, env), true, '启动 base URL 与保存偏好一致时应为已生效');

  const prefsB = {
    ...prefsA,
    model: { ...prefsA.model, baseUrl: 'https://model-b.example/v1' },
    updatedAt: new Date().toISOString(),
  };
  savePrefs(root, 'teacher', prefsB);

  assert.equal(savedProfileApplied(root, env), false, '保存偏好改 base URL 后应立刻反映未生效');
  console.log('model-profile cache 回归通过：保存偏好后 applied 立即刷新');
} finally {
  rmSync(root, { recursive: true, force: true });
}
