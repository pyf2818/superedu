/** 能力目录装载：每个 Agent 拿到的都是同一份服务端事实（工具、通道、分级），页面只负责显示。
 *  换了 Agent 要重新取——不同 Agent 的工具集不同，不能拿上一份接着用。 */
import { ref } from 'vue';
import type { CapabilityCatalog } from '@superedu/sdk';

export function useCapabilityCatalog(loader: () => Promise<CapabilityCatalog>) {
  const catalog = ref<CapabilityCatalog | null>(null);
  const error = ref('');
  const loading = ref(true);

  function load(): void {
    loading.value = true;
    error.value = '';
    void loader()
      .then((value) => { catalog.value = value; })
      .catch((err: unknown) => {
        error.value = '能力目录读取失败：' + (err instanceof Error ? err.message : String(err));
      })
      .finally(() => { loading.value = false; });
  }

  load();

  return { catalog, error, loading, reload: load };
}