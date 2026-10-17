import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import App from './App.vue';
import Home from './pages/Home.vue';
import './index.css';
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Home },
    { path: '/about', component: () => import('./pages/About.vue') },
    { path: '/gallery', component: () => import('./pages/Gallery.vue') },
    { path: '/:rest(.*)*', component: { template: '<p id="nf">页面不存在</p>', render() { return null; } } },
  ],
});
createApp(App).use(router).mount('#app');
