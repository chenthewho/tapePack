<script setup>
import { ref, computed, onMounted } from 'vue';
import logo from '../assets/logo.svg';
const items = ref([]); const n = ref(0);
const done = computed(() => items.value.filter((x) => x.done).length);
onMounted(async () => { items.value = (await (await fetch('/data.json')).json()).items; });
</script>
<template>
  <main class="home">
    <img :src="logo" alt="logo" width="48" id="logo" />
    <h1>链上待办</h1>
    <button id="inc" @click="n++">点击 {{ n }}</button>
    <p id="count">共 {{ items.length }} 项，已完成 {{ done }} 项</p>
    <ul><li v-for="x in items.slice(0, 5)" :key="x.id">{{ x.done ? '✓ ' : '' }}{{ x.title }}</li></ul>
  </main>
</template>
<style scoped>
.home { padding: 20px; }
h1 { color: rgb(1, 2, 3); }
</style>
