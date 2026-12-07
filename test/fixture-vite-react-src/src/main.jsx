import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import './index.css';
import Home from './pages/Home.jsx';
const About = lazy(() => import('./pages/About.jsx'));
const Gallery = lazy(() => import('./pages/Gallery.jsx'));

function App() {
  return (
    <BrowserRouter>
      <nav className="nav"><Link to="/">首页</Link><Link to="/about">关于</Link><Link to="/gallery">图库</Link></nav>
      <Suspense fallback={<p>加载中…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/about" element={<About />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="*" element={<p id="nf">页面不存在</p>} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
