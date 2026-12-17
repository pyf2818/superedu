<!-- 广场列表卡片的配图缩略条：最多显示 3 张，其余给 +n -->
<template>
  <span v-if="images && images.length" class="pz__thumbs">
    <img v-for="img in images.slice(0, 3)" :key="img.id" class="pz__thumbimg" :src="img.url" :alt="img.name" />
    <span v-if="images.length > 3" class="pz__morepics">+{{ images.length - 3 }}</span>
  </span>
</template>

<script setup lang="ts">
import type { PlazaImage } from '@superedu/sdk';

defineProps<{ images?: PlazaImage[] }>();
</script>