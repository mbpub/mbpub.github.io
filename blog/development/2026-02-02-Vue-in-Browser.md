<!-- tags: vue, javascript, spa -->
# Vue SPA in the Browser Without Node.js

A [Vue.js](https://vuejs.org/) single-page application (SPA) can run directly in the browser without a [Node.js](https://nodejs.org/) build step when the application is organized as [ES modules](https://developer.mozilla.org/docs/Web/JavaScript/Guide/Modules), templates are loaded as static files, and routing uses the browser history or hash state. This pattern keeps deployment close to a static site while still allowing component-based UI structure.

The structure below shows the main pieces:

```text
index.html
code/
  main.js
  router.js
  utils.js
  store/
    store.js
    storeState.js
  api/
    api.js
    cache.js
  pages/
    records/
      detail.js
      detail.html
```

## Application bootstrap

Vue.js without Node.js.

### Loading Vue modules in `index.html`

The application shell can load Vue and related libraries from local files or fixed URLs by using an [import map](https://developer.mozilla.org/docs/Web/HTML/Element/script/type/importmap). The page then starts the application by loading one module entry point.

```html
<div id="main"></div>

<script type="importmap">
{
  "imports": {
    "vue": "./code/libs/vue.esm-browser.prod.js",
    "vue-router": "./code/libs/vue-router.esm-browser.prod.js",
    "vuex": "./code/libs/vuex.esm-browser.prod.js"
  }
}
</script>
<script type="module" src="./code/main.js"></script>
```

The `<div id="main"></div>` element is the root mount target used later by `app.mount('#main')`.

This does three things:

1. it tells the browser where [`vue`](https://vuejs.org/), [`vue-router`](https://router.vuejs.org/), and [`vuex`](https://vuex.vuejs.org/) are located
2. it keeps import statements inside application files short and stable
3. it removes the need for bundling to resolve package names

With that mapping in place, application modules can use normal imports:

```javascript
import { createApp } from 'vue'
import router from './router.js'
import store from './store/store.js'
```

The browser resolves those names through the import map and loads each module on demand through the standard [JavaScript modules](https://developer.mozilla.org/docs/Web/JavaScript/Guide/Modules) mechanism.

### Bootstrapping the app in `main.js`

The entry module creates the Vue app, installs shared services, and mounts the root component. The application instance pattern is described in the [Vue application guide](https://vuejs.org/guide/essentials/application.html).

A simplified version of the setup looks like this:

```javascript
import { createApp } from 'vue'
import App from './app.js'
import router from './router.js'
import store from './store/store.js'
import utils from './utils.js'

const app = createApp(App)

utils
  .setStore(store)
  .setRouter(router)

app
  .use(store)
  .use(router)
  .use(utils)

app.config.globalProperties.$utils = utils
app.config.errorHandler = (error, _instance, info) => {
  console.error('Vue application error:', info, error)
}

app.mount('#main')
```

In this pattern, `utils.js` is more than a helper file. It acts as a shared integration point:

- it receives the store and router references
- it exposes the API layer through `utils.api`
- it can be installed as a plugin so components can access shared behavior consistently
- it provides common formatting, clipboard, date, and template-loading helpers

Page modules stay smaller because they do not need to wire those dependencies repeatedly.

### Using `utils.js` as a shared plugin and helper layer

The utility layer connects the router, store, API client, and template loader.

A reduced version of the relevant parts looks like this:

```javascript
import api from './api/api.js'

class Utils {
  constructor() {
    this.api = api
  }

  install(app) {
    app.config.globalProperties.$utils = this
  }

  setStore(store) {
    this.store = store
    this.api.setStore(store)
    return this
  }

  setRouter(router) {
    this.router = router
    this.api.setRouter(router)
    return this
  }

  async templatePage(component) {
    return this.getComponentPartByUrl(`code/pages/${component}.html`)
  }

  async getComponentPartByUrl(partUrl) {
    const response = await fetch(`${partUrl}?${Date.now()}`, {
      method: 'GET',
      headers: { Accept: 'text/plain' }
    })
    return response.text()
  }
}

export default new Utils()
```

The `Date.now()` query string forces a fresh template fetch during development. Without that, the browser may reuse an older cached HTML fragment.

## Routing and state

This section explains how client-side routing works with authentication. 

### Routing with lazy-loaded page modules

The router can keep the initial page small by loading page modules only when a route is visited. Routing behavior is documented in the [Vue Router](https://router.vuejs.org/) guide.

A simplified route definition looks like this:

```javascript
import { createRouter, createWebHashHistory } from 'vue-router'
import store from './store/store.js'

const routes = [
  {
    path: '/records/detail/:id',
    name: 'RecordDetail',
    component: () => import('./pages/records/detail.js'),
    meta: { title: 'Record Details', requiresLogin: true }
  },
  {
    path: '/records/summary/:id',
    name: 'RecordSummary',
    component: () => import('./pages/records/summary.js'),
    meta: { title: 'Record Summary', requiresLogin: true }
  },
  {
    path: '/records/files/:id',
    name: 'RecordFiles',
    component: () => import('./pages/records/files.js'),
    meta: { title: 'Record Files', requiresLogin: true }
  },
  {
    path: '/login',
    name: 'Login',
    component: () => import('./pages/login.js')
  }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior() {
    return { top: 0 }
  }
})

router.beforeEach((to) => {
  document.title = to.meta?.title || 'Application'

  if (to.meta?.requiresLogin && !store.getters[store._keys.isLoggedIn]) {
    return {
      name: 'Login',
      query: { redirect: to.fullPath }
    }
  }
})

export default router
```

This routing model has several characteristics:

- `createWebHashHistory()` keeps deployment simple for static hosting because the server only needs to return `index.html`
- each page is loaded with dynamic `import(...)`
- route metadata can hold page title and access rules
- the login guard reads the shared store through `store._keys.isLoggedIn`

The route names above match the links used later in the `records/detail.html` template, so the page module and router sample describe the same application shape.

The original router also clears previous error state before navigation and updates the page title from route metadata.

### Login state and shared session data in the store

The store is initialized asynchronously and persists session data outside the component tree. In the referenced implementation, the state layer is split into two parts:

- `store.js` defines the Vuex store, getters, mutations, and actions
- `storeState.js` handles persistence and cross-tab synchronization

A reduced store shape looks like this:

```javascript
import { createStore } from 'vuex'
import storeState from './storeState.js'

const persisted = await storeState.load()

const keys = Object.freeze({
  isLoggedIn: 'isLoggedIn',
  allowMutationApis: 'allowMutationApis'
})

const store = createStore({
  state() {
    return {
      loginData: persisted.loginData || null,
      lastError: null
    }
  },
  getters: {
    [keys.isLoggedIn]: (state) => !!state.loginData?.token,
    [keys.allowMutationApis]: (state) => state.loginData?.tokenData?.allowMutationApis === true,
    apiUserCtx: (state) => ({
      user: state.loginData?.tokenData?.user || null
    })
  },
  mutations: {
    setLoginData(state, value) {
      state.loginData = value
    },
    setLastError(state, value) {
      state.lastError = value
    }
  }
})

store.subscribe((_mutation, state) => {
  storeState.save(state)
})

store._keys = keys
export default store
```

The `_keys` object avoids repeating raw getter names across the application. The router and pages can reference `store._keys.isLoggedIn` instead of duplicating string literals.

### Sharing token and state between tabs

The session helper uses [`sessionStorage`](https://developer.mozilla.org/docs/Web/API/Window/sessionStorage) and [`BroadcastChannel`](https://developer.mozilla.org/docs/Web/API/BroadcastChannel) together.

A reduced version of the pattern looks like this:

```javascript
const channel = new BroadcastChannel('app-session')
const storageKey = 'app-state'

function encodeToken(token) {
  return token ? `jwt:${btoa(token)}` : null
}

function decodeToken(token) {
  return token?.startsWith('jwt:') ? atob(token.slice(4)) : null
}

function serializeState(state) {
  const copy = structuredClone(state)

  if (copy.loginData?.token) {
    copy.loginData.token = encodeToken(copy.loginData.token)
  }

  return copy
}

function deserializeState(raw) {
  const state = JSON.parse(raw)

  if (state.loginData?.token) {
    state.loginData.token = decodeToken(state.loginData.token)
  }

  return state
}

async function save(state) {
  sessionStorage.setItem(storageKey, JSON.stringify(serializeState(state)))
  channel.postMessage({
    type: 'session_data',
    state: serializeState(state)
  })
}

async function load() {
  const raw = sessionStorage.getItem(storageKey)

  if (!raw) {
    channel.postMessage({ type: 'new_tab' })
    return {}
  }

  return deserializeState(raw)
}

channel.onmessage = (event) => {
  const message = event.data

  if (message?.type === 'new_tab') {
    const raw = sessionStorage.getItem(storageKey)
    if (raw) {
      channel.postMessage({
        type: 'session_data',
        state: JSON.parse(raw)
      })
    }
  }

  if (message?.type === 'session_data' && message.state) {
    sessionStorage.setItem(storageKey, JSON.stringify(message.state))
  }

  if (message?.type === 'logout') {
    sessionStorage.removeItem(storageKey)
  }
}
```

This arrangement supports two separate goals:

1. state survives reloads in the current tab through `sessionStorage`
2. tabs can notify each other about login, logout, or session refresh through `BroadcastChannel`

In this pattern, `sessionStorage` remains tab-local, while `BroadcastChannel` is the cross-tab path that can request or send a serialized copy of the current session state. The store layer can then react to those messages by reloading persisted state or committing the updated login data into Vuex.

## Pages and API access

Modeling pages in Vue.js.

### Loading page templates from separate HTML files

A page module can keep logic in JavaScript and keep markup in a separate HTML file. The example below uses a generic record-details page instead of domain-specific names.

The page module looks like this:

```javascript
import { ref } from 'vue'
import utils from '../../utils.js'
import sharedComponents from '../../components/common.js'
import ConfirmDialog from '../../components/confirmDialog.js'

async function loadRecord(id) {
  const apiData = await utils.api.invoke('/api/records/detail', {
    id,
    includeVersion: true,
    includeStats: true,
    includeSize: true
  })

  return apiData.data || {}
}

export default {
  setup() {
    const data = ref({})
    const loaded = ref(false)

    return { data, loaded }
  },
  async mounted() {
    await this.fetchData(this.$route.params?.id)
  },
  async beforeRouteUpdate(to) {
    await this.fetchData(to.params?.id)
  },
  methods: {
    async fetchData(id) {
      this.loaded = false
      this.data = await loadRecord(id)
      this.loaded = true
    }
  },
  components: {
    ...sharedComponents,
    ConfirmDialog
  },
  template: await utils.templatePage('records/detail')
}
```

The matching HTML fragment is fetched at runtime:

```html
<div>
  <Title pageTitle="Record Details" />

  <div v-if="!loaded">Loading...</div>

  <div v-else>
    <nav>
      <RouterLink :to="`/records/summary/${$route.params?.id}`">Summary</RouterLink>
      <RouterLink :to="{ name: 'RecordFiles', params: { id: $route.params?.id } }">Files</RouterLink>
    </nav>

    <table class="table">
      <tr v-if="data.recordId">
        <td>Record</td>
        <td>
          <code>{{ data.url }}</code>
          <code>{{ data.version || 'N/A' }}</code>
        </td>
      </tr>
    </table>
  </div>
</div>
```

This pattern keeps each page in two files:

- one JavaScript module for state, lifecycle hooks, computed values, and methods
- one HTML fragment for the template

That is close to server-rendered partials, but the component still runs fully inside Vue.

### API access through a shared client

The API layer centralizes request construction, authentication headers, error handling, and optional caching. The requests use the standard [Fetch API](https://developer.mozilla.org/docs/Web/API/Fetch_API).

A reduced version of the client looks like this:

```javascript
import cache from './cache.js'

class Api {
  setStore(store) {
    this.store = store
    return this
  }

  setRouter(router) {
    this.router = router
    return this
  }

  getUrl(apiUrl) {
    const baseUrl = this.store.state.loginData.url
    const base = new URL(baseUrl)
    const prefix = base.pathname.replace(/\/+$/, '')
    return new URL(prefix + apiUrl, base.origin).toString()
  }

  async invoke(relativeUrl, request = {}, binary = false, isMutation = false) {
    const token = this.store.state.loginData.token
    const requestBody = {
      ...request,
      cfApiRequestCtx: this.store.getters.apiUserCtx
    }
    const url = this.getUrl(relativeUrl)
    const body = JSON.stringify(requestBody)
    const cacheKey = `${url} ${body}`

    if (!binary && !isMutation) {
      const cached = cache.get(cacheKey)
      if (cached !== undefined) {
        return cached
      }
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        apiKey: token
      },
      body
    })

    const content = await response.json()

    if (!binary && !isMutation) {
      cache.set(cacheKey, content)
    }

    return content
  }

  async invokeMutation(relativeUrl, request = {}) {
    cache.clear()
    return this.invoke(relativeUrl, request, false, true)
  }
}
```

The important parts are:

- the base API URL comes from login state
- the token is sent in a custom `apiKey` header
- a shared request context is attached automatically
- mutation calls clear cached read results first
- binary downloads use `XMLHttpRequest` in the original code so blobs and download flows can be handled separately

### In-memory caching for repeated reads

The cache layer is a small in-memory LRU-style map with expiration.

```javascript
class Cache {
  constructor(max = 64, maxMinutes = 5) {
    this.max = max
    this.maxMinutes = maxMinutes
    this.cache = new Map()
  }

  clone(value) {
    return JSON.parse(JSON.stringify(value))
  }

  get(key) {
    const item = this.cache.get(key)
    if (item === undefined) {
      return undefined
    }

    const ageSeconds = (Date.now() - item.date.getTime()) / 1000
    if (ageSeconds > this.maxMinutes * 60) {
      this.cache.delete(key)
      return undefined
    }

    this.cache.delete(key)
    this.cache.set(key, item)
    return this.clone(item.value)
  }

  set(key, value) {
    if (this.cache.has(key)) {
      this.cache.delete(key)
    } else if (this.cache.size === this.max) {
      this.cache.delete(this.cache.keys().next().value)
    }

    this.cache.set(key, {
      value: this.clone(value),
      date: new Date()
    })
  }

  clear() {
    this.cache.clear()
  }
}
```

This cache is intentionally small and local to the browser tab. It reduces repeated reads for stable endpoints without introducing service workers or a larger client-side data layer.

## Summary

A browser-only Vue SPA can stay modular without a Node.js toolchain when it uses:

- import maps for library resolution
- ES modules for application code
- hash routing for static hosting compatibility
- a shared store for login and UI state
- `sessionStorage` and `BroadcastChannel` for tab coordination
- runtime-loaded HTML templates for page markup
- a central API client and a small in-memory cache

Deployment stays simple because the application can be served as static files, while still supporting route-based navigation, authenticated API calls, lazy-loaded pages, and shared session behavior across tabs.
