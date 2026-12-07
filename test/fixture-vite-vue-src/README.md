# Vite + Vue 兼容性夹具源码

`test/fixture-vite-vue/` 是本目录的构建产物（固定入库，作为基准 `vite-vue` 站点）。覆盖 Vue 应用的常见写法：
Vue Router（Web History）懒加载路由、`<script setup>` + `<style scoped>`、打包的图片（`:src` 绑定）、
`public/` 下的 `data.json`（`fetch`），以及 **Vue 编译器把大段静态模板字符串化后用 `innerHTML`（TrustedHTML）插入**——
其中的 `<img src>` 不经过 `setAttribute`（「关于」页 `#static-img`）。

重建：`npm i && npx vite build`（vue 3.5.43、vue-router 5.3.1、vite 8.3.2、@vitejs/plugin-vue 6.0.9），
再把 `dist/` 覆盖到 `test/fixture-vite-vue/`。
