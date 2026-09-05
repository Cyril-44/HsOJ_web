<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
const router = useRouter(); const auth = useAuthStore(); const username = ref('demo'); const password = ref('demo')
function login() { if (username.value && password.value) { auth.user = { id: 'u1', username: username.value, displayName: username.value }; router.push('/home') } }
</script>
<template><section class="login-card"><h1>{{ $t('auth.loginTitle') }}</h1><label>{{ $t('auth.username') }}<input v-model="username" /></label><label>{{ $t('auth.password') }}<input v-model="password" type="password" /></label><button class="primary" @click="login">{{ $t('common.login') }}</button></section></template>
