import hero from '../assets/hero.png';
import './gallery.css';
export default function Gallery() {
  return <main className="gallery"><h1 id="gallery">图库</h1><img id="hero" src={hero} alt="hero" /></main>;
}
