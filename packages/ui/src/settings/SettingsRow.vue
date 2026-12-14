<!-- 设置行：左标题+说明，右控件；所有分区共用，保证行距与层级一致 -->
<template>
  <div class="set-row" :class="{ 'set-row--stack': stack }">
    <div class="set-row__main">
      <p class="set-row__t">{{ title }}</p>
      <p v-if="desc" class="set-row__d">{{ desc }}</p>
    </div>
    <div class="set-row__c"><slot /></div>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ title: string; desc?: string; stack?: boolean }>(), { desc: '', stack: false });
</script>