# Vite + React 兼容性夹具源码

`test/fixture-vite-react/` 是本目录的构建产物（固定入库，作为基准 `vite-react` 站点）。覆盖真实框架应用的常见写法：
React Router（BrowserRouter）懒加载路由（代码分割 + `import()` + Vite 预加载助手 `import.meta.resolve`）、
懒加载页面自带 CSS（运行时插入 `<link rel=stylesheet>`）、打包的图片资源（运行时 `<img src>`）、
CSS `url()` 背景、`public/` 下的 `data.json`（`fetch`）与 favicon。

重建：`npm i && npx vite build`（react 19.3.0、react-router-dom 7.18.4、vite 8.3.2、@vitejs/plugin-react 6.1.1），
再把 `dist/` 覆盖到 `test/fixture-vite-react/`。
