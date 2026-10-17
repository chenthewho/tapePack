<script setup>
import hero from '../assets/hero.png';
</script>
<template>
  <main class="gallery"><h1 id="gallery">图库</h1><img id="hero" :src="hero" alt="hero" /></main>
</template>
<style scoped>
.gallery img { max-width: 360px; border-radius: 12px; display: block; }
</style>
