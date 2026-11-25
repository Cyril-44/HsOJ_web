<script setup lang="ts">
import { computed } from 'vue'
import { pageTransition } from './page-transition'

const visible = computed(() => pageTransition.visible.value)
const dimmed = computed(() => pageTransition.dimmed.value)
const finishing = computed(() => pageTransition.finishing.value)
</script>

<template>
  <div
    class="page-transition-scrim"
    :class="{ 'is-active': dimmed }"
    aria-hidden="true"
  />
  <div
    class="page-transition-bar"
    :class="{
      'is-visible': visible,
      'is-loading': visible && !finishing,
      'is-finishing': finishing,
    }"
    role="progressbar"
    :aria-hidden="!visible"
    :aria-busy="visible && !finishing"
  >
    <span v-if="finishing" class="page-transition-bar__complete" />
    <template v-else-if="visible">
      <span class="page-transition-bar__primary" />
      <span class="page-transition-bar__secondary" />
    </template>
  </div>
</template>

<style scoped>
.page-transition-scrim {
  position: fixed;
  inset: 0;
  z-index: 9990;
  pointer-events: none;
  opacity: 0;
  background: rgba(15, 23, 42, 0.08);
  transition: opacity 100ms ease-out;
}
:root[data-theme='dark'] .page-transition-scrim {
  background: rgba(6, 9, 16, 0.52);
}
:root[data-theme='dark'] .page-transition-scrim.is-active {
  backdrop-filter: grayscale(0.55) brightness(0.82);
  -webkit-backdrop-filter: grayscale(0.55) brightness(0.82);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .page-transition-scrim {
    background: rgba(6, 9, 16, 0.52);
  }
  :root:not([data-theme='light']) .page-transition-scrim.is-active {
    backdrop-filter: grayscale(0.55) brightness(0.82);
    -webkit-backdrop-filter: grayscale(0.55) brightness(0.82);
  }
}
.page-transition-scrim.is-active {
  opacity: 1;
  transition: opacity 140ms ease;
}

.page-transition-bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 3.5px;
  z-index: 99995;
  pointer-events: none;
  overflow: hidden;
  opacity: 0;
  background: color-mix(in srgb, var(--primary) 22%, transparent);
  transition: opacity 140ms ease;
}
.page-transition-bar.is-visible {
  opacity: 1;
}
.page-transition-bar.is-finishing {
  opacity: 0;
  transition: opacity 140ms ease 160ms;
}

.page-transition-bar__primary,
.page-transition-bar__secondary,
.page-transition-bar__complete {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  background: var(--primary);
  box-shadow: 0 0 8px color-mix(in srgb, var(--primary) 55%, transparent);
  will-change: transform, left, right;
}

.page-transition-bar__primary {
  width: auto;
  animation: page-bar-indeterminate-1 2.1s
    cubic-bezier(0.65, 0.815, 0.735, 0.395) -0.35s infinite;
}

.page-transition-bar__secondary {
  width: auto;
  animation: page-bar-indeterminate-2 2.1s
    cubic-bezier(0.165, 0.84, 0.44, 1) 0.8s infinite;
}

.page-transition-bar__complete {
  width: 100%;
  transform-origin: left center;
  animation: page-bar-complete 180ms cubic-bezier(0.2, 0.8, 0.2, 1) forwards;
}

@keyframes page-bar-indeterminate-1 {
  0% {
    left: -35%;
    right: 100%;
  }
  60% {
    left: 100%;
    right: -90%;
  }
  100% {
    left: 100%;
    right: -90%;
  }
}

@keyframes page-bar-indeterminate-2 {
  0% {
    left: -200%;
    right: 100%;
  }
  60% {
    left: 107%;
    right: -8%;
  }
  100% {
    left: 107%;
    right: -8%;
  }
}

@keyframes page-bar-complete {
  from {
    transform: scaleX(0.72);
  }
  to {
    transform: scaleX(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .page-transition-scrim,
  .page-transition-bar {
    transition: none;
  }
  .page-transition-bar__primary {
    left: 0;
    right: 0;
    animation: none;
    opacity: 0.75;
  }
  .page-transition-bar__secondary {
    display: none;
  }
  .page-transition-bar__complete {
    animation: none;
    transform: scaleX(1);
  }
}
</style>
