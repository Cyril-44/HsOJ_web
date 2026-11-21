<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { fileApi } from './api'
import {
  createResourceUrl,
  releaseResourceUrl,
  resourceGeneration,
} from '../../shared/files/resources'
import { isHttpImageUrl, uploadedAvatarId } from './avatar-source'

const props = withDefaults(
  defineProps<{ source?: string | null; label?: string }>(),
  { source: '', label: '' },
)
defineOptions({ inheritAttrs: false })
const imageUrl = ref('')
const failed = ref(false)
let requestSequence = 0
let ownedUrl = ''
const displayable = computed(() => Boolean(imageUrl.value) && !failed.value)

function handleImageError() {
  failed.value = true
  releaseCurrent()
}

function releaseCurrent() {
  if (ownedUrl) releaseResourceUrl(ownedUrl)
  ownedUrl = ''
  imageUrl.value = ''
}

async function rasterizeSvg(blob: Blob) {
  const bitmapUrl = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = bitmapUrl
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) return null
    const canvas = document.createElement('canvas')
    const scale = Math.min(
      1,
      512 / Math.max(image.naturalWidth, image.naturalHeight),
    )
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    )
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(bitmapUrl)
  }
}

async function load(source: string) {
  const sequence = ++requestSequence
  const generation = resourceGeneration.value
  releaseCurrent()
  failed.value = false
  if (!source) return
  const fileId = uploadedAvatarId(source)
  if (!fileId) {
    if (source.startsWith('/assets/')) return
    if (isHttpImageUrl(source)) imageUrl.value = source
    return
  }
  try {
    const blob = await fileApi.blob(fileId, 'assets')
    if (sequence !== requestSequence || generation !== resourceGeneration.value)
      return
    const mime = blob.type.toLowerCase().split(';', 1)[0].trim()
    let safeBlob = blob
    if (mime === 'image/svg+xml') {
      const raster = await rasterizeSvg(blob)
      if (
        !raster ||
        sequence !== requestSequence ||
        generation !== resourceGeneration.value
      )
        return
      safeBlob = raster
    } else if (!mime.startsWith('image/')) return
    const url = createResourceUrl(safeBlob)
    if (
      sequence !== requestSequence ||
      generation !== resourceGeneration.value
    ) {
      releaseResourceUrl(url)
      return
    }
    ownedUrl = url
    imageUrl.value = url
  } catch {
    if (sequence === requestSequence) failed.value = true
  }
}

watch(
  () => props.source,
  (source) => {
    void load(source ?? '')
  },
  { immediate: true },
)
watch(resourceGeneration, () => {
  void load(props.source ?? '')
})
onBeforeUnmount(() => {
  requestSequence++
  releaseCurrent()
})
</script>

<template>
  <img
    v-if="displayable"
    v-bind="$attrs"
    :src="imageUrl"
    :alt="label"
    referrerpolicy="no-referrer"
    @error="handleImageError"
  />
  <slot v-else />
</template>
