import { useEffect, useState } from 'react';
import logo from '../assets/logo.svg';
export default function Home() {
  const [items, setItems] = useState([]);
  const [n, setN] = useState(0);
  useEffect(() => { fetch('/data.json').then((r) => r.json()).then((d) => setItems(d.items)); }, []);
  return (
    <main className="home">
      <img src={logo} alt="logo" width="48" id="logo" />
      <h1>链上待办</h1>
      <button id="inc" onClick={() => setN(n + 1)}>点击 {n}</button>
      <p id="count">共 {items.length} 项，已完成 {items.filter((x) => x.done).length} 项</p>
      <ul>{items.slice(0, 5).map((x) => <li key={x.id}>{x.done ? '✓ ' : ''}{x.title}</li>)}</ul>
    </main>
  );
}
