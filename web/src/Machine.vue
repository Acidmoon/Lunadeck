<script setup lang="ts">
defineProps<{kind:string}>()
</script>
<template>
  <svg viewBox="0 0 72 64" width="62" height="56" fill="none" aria-hidden="true">
    <template v-if="kind==='laptop'||kind==='desktop'">
      <g :transform="kind==='desktop'?'translate(-7 -3)':''">
        <path d="M14 2l42 15v33L14 35Z" fill="#91b9f5"/>
        <path d="M17 6l36 13v26L17 32Z" fill="#30558f"/>
        <path d="M19 8l32 12v22L19 31Z" fill="#b0d0ff"/>
        <path d="M23 24l8-4 6 7 5-2 6 7" stroke="#426cb1" stroke-width="2.5"/>
        <path v-if="kind==='desktop'" d="M26 40l12 4v6l8 3-9 4-22-8 11-4Z" fill="#80a8e3"/>
      </g>
      <g v-if="kind==='desktop'">
        <path d="M44 30l9-4 15 6-9 5Z" fill="#c0dbff"/>
        <path d="M44 30l15 6v25l-15-6Z" fill="#729bde"/>
        <path d="M59 36l9-4v25l-9 4Z" fill="#4169a8"/>
        <circle cx="54" cy="42" r="2" fill="#9effdc"/>
      </g>
      <g v-else>
        <path d="M14 35l42 15-16 12L1 47v-3Z" fill="#a6c7fa"/>
        <path d="M14 38l35 13-9 7L7 45Z" fill="#4169a8"/>
        <path d="M1 47l39 15v-3L1 44Z" fill="#759cde"/>
      </g>
    </template>
    <template v-else>
      <g v-for="y in kind==='cloud'?[15]:[15,0]" :key="y" :transform="'translate(0 '+y+')'">
        <path d="M5 18L36 4l31 14-31 15Z" fill="#bed8ff"/>
        <path d="M5 18l31 15v12L5 30Z" fill="#618bd7"/>
        <path d="M36 33l31-15v12L36 45Z" fill="#355d9c"/>
        <path d="M11 25l11 5" stroke="#dbeaff" stroke-width="3"/>
        <path d="M48 31v4m5-6v4m5-7v4" stroke="#91fae1" stroke-width="2.5"/>
      </g>
      <g v-if="kind==='cloud'">
        <path d="M19 33a9 9 0 0 1-2-18A15 15 0 0 1 46 12a11 11 0 0 1 9 7 7 7 0 0 1-1 14Z" fill="#b6e4ff"/>
        <path d="M35 10l11 11h-7v7h-8v-7h-7Z" fill="#56cdb8"/>
      </g>
    </template>
  </svg>
</template>
