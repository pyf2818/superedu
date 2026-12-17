import { createApp } from 'vue';
import { initTheme, installScrollbarAutoHide } from '@superedu/ui';
import '@superedu/design-tokens/tokens.css';
import '@superedu/ui/styles/base.css';
import App from './App.vue';
import { router } from './app/router.ts';

initTheme();
installScrollbarAutoHide();
createApp(App).use(router).mount('#app');
