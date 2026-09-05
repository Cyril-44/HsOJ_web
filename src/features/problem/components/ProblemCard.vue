<script setup lang="ts">
import type { Problem } from '../types'
defineProps<{ problem: Problem }>()
</script>
<template><article class="card"><h3>{{ problem.title }}</h3><small>{{ problem.difficulty }}</small></article></template>
