'use strict'

const { createHash } = require('crypto')

const UPLOADER = 'lskypro-plus'
const NAME = '兰空图床 Pro+（付费版 API v2）'
const CONFIG_KEY = `picBed.${UPLOADER}`
const NAMED_CONFIG_KEY = `uploader.${UPLOADER}`
const STORAGE_MENU = '刷新储存列表'
const MANUAL_STORAGE = 'manual'

function apiBase (server) {
  const value = typeof server === 'string' ? server.trim() : ''
  let url
  try {
    if (!/^https?:\/\//i.test(value) || /[?#\\]/.test(value)) throw new Error()
    url = new URL(value)
  } catch (_) {
    throw new Error('请填写图床根地址或 /api/v2 基础地址，例如 https://img.example.com/api/v2')
  }
  if (url.username || url.password) {
    throw new Error('图床地址不能包含用户名或密码')
  }
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if (url.protocol !== 'https:' && !loopback) {
    throw new Error('请使用 HTTPS 图床地址，避免明文发送 Token')
  }
  const path = url.pathname.replace(/\/+$/, '')
  if (/\/upload$/i.test(path) || (/\/api(?:\/v[^/]+)?(?:\/.*)?$/i.test(path) && !path.endsWith('/api/v2'))) {
    throw new Error('只支持付费版 /api/v2 基础地址，请不要填到 /upload 或使用旧版接口')
  }
  return `${url.origin}${path}${path.endsWith('/api/v2') ? '' : '/api/v2'}`
}

function readToken (value) {
  const token = typeof value === 'string' ? value.trim().replace(/^Bearer(?:\s+|$)/i, '').trim() : ''
  if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('请填写完整的兰空付费版访问令牌（Token）')
  return token
}

function readId (value, label, optional = false) {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : ''
  if (optional && (value == null || (typeof value === 'string' && !text))) return undefined
  const id = Number(text)
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(id) || id < 1) {
    throw new Error(`${label}必须是正整数${optional ? '，或留空' : '；请填写当前账号可用的储存 ID'}`)
  }
  return String(id)
}

function readVisibility (value) {
  return value && typeof value === 'object' ? value.value : value
}

function storageKey ({ server, token }) {
  return createHash('sha256').update(`${apiBase(server)}\n${readToken(token)}`).digest('hex')
}

function storageChoices (cache, values) {
  let options = []
  try { options = cache.get(storageKey(values)) || [] } catch (_) {}
  const choices = options.map(({ id, label }) => ({ name: label, value: id }))
  const { storageId } = values
  try {
    const id = readId(storageId, '储存 ID', true)
    if (id) {
      const matched = choices.find(choice => choice.value === id)
      if (matched) matched.value = storageId
      else choices.unshift({ name: `已保存的 ID：${id}（不在本次列表）`, value: storageId })
    }
  } catch (_) {}
  choices.push({ name: '手动输入储存 ID', value: MANUAL_STORAGE })
  return choices
}

function hasStorageDropdown (ctx) {
  return Number.parseInt(ctx.GUI_VERSION, 10) >= 3
}

function config (ctx, cache) {
  const saved = ctx.getConfig(CONFIG_KEY) || {}
  const desktop = hasStorageDropdown(ctx)
  const visibility = readVisibility(saved.visibility)
  const storageFields = desktop ? [
    {
      name: 'storageId', type: 'list', alias: '储存 ID', message: '选择储存', default: '', required: false,
      tips: '如果没有看到图床储存，请先保存 API 地址和 Token，再点「插件 → lskypro-plus ⚙ → 刷新储存列表」。',
      dependsOn: ['server', 'token'], choices: values => storageChoices(cache, values)
    },
    { name: 'manualStorageId', type: 'input', alias: '手动储存 ID', message: '仅在上方选择「手动输入储存 ID」时使用', default: '', required: false }
  ] : [
    { name: 'storageId', type: 'input', alias: '储存 ID', message: '可先留空，再从插件菜单「刷新储存列表」；也可手填', default: desktop ? '' : saved.storageId === MANUAL_STORAGE ? saved.manualStorageId || '' : saved.storageId || '', required: false }
  ]
  return [
    { name: 'server', type: 'input', alias: 'API 地址', message: 'API 地址（图床根地址或 /api/v2 地址）', default: desktop ? '' : saved.server || '', required: true },
    { name: 'token', type: 'password', alias: 'Token', message: '访问令牌（可带 Bearer 前缀）', default: desktop ? '' : saved.token || '', required: true },
    ...storageFields,
    { name: 'albumId', type: 'input', alias: '相册 ID', message: '相册 ID（选填）', default: desktop ? '' : saved.albumId || '', required: false },
    {
      name: 'visibility',
      type: 'list',
      alias: '可见性',
      message: '图片可见性',
      choices: [{ name: '不公开', value: '0' }, { name: '公开', value: '1' }],
      default: visibility === '1' || visibility === 1 ? '1' : '0',
      required: true
    }
  ]
}

function filePart (item) {
  const fileName = typeof item.fileName === 'string' ? item.fileName.split(/[\\/]/).pop() : ''
  if (!fileName || fileName === '.' || fileName === '..' || /["\x00-\x1f\x7f]/.test(fileName)) {
    throw new Error('PicGo 没有提供可用的图片文件名')
  }
  let image = item.buffer
  if (!Buffer.isBuffer(image) || image.length === 0) {
    const base64 = typeof item.base64Image === 'string' ? item.base64Image.replace(/\s/g, '') : ''
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.replace(/=+$/, '').length % 4 === 1 ||
        (base64.includes('=') && base64.length % 4 !== 0)) {
      throw new Error('PicGo 提供的 Base64 图片数据无效')
    }
    image = Buffer.from(base64, 'base64')
  }
  if (image.length === 0) throw new Error('PicGo 没有提供可上传的图片数据')
  return { value: image, options: { filename: fileName } }
}

function parseBody (raw) {
  if (Buffer.isBuffer(raw)) raw = raw.toString('utf8')
  if (typeof raw !== 'string') return raw
  try { return JSON.parse(raw) } catch (_) { return undefined }
}

function serviceMessage (body, token) {
  if (!body || typeof body.message !== 'string') return ''
  return [...new Set([token, encodeURIComponent(token)])].reduce((text, secret) => text.split(secret).join('[已隐藏]'), body.message)
    .replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 240)
}

function requestError (error, token, method) {
  const response = error && error.response
  const status = Number((error && error.statusCode) || (response && (response.status || response.statusCode)))
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    if (error && (['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ECONNABORTED'].includes(error.code) ||
        (typeof error.message === 'string' && /^timeout of \d+ms exceeded$/i.test(error.message)))) {
      return new Error('连接图床超时，请检查网络和图床服务')
    }
    return new Error('无法连接图床，请检查 API 地址、网络、PicGo 代理和 TLS 证书')
  }
  if (status >= 300 && status < 400) return new Error(`图床返回重定向（HTTP ${status}），请填写最终的 HTTPS API 地址`)
  if (status === 401 || status === 403) {
    const hint = method === 'GET' ? '请检查 Token 是否有效且有权读取当前角色组' : '请检查 Token 是否有效且拥有 upload:write 权限'
    return new Error(`图床拒绝授权（HTTP ${status}），${hint}`)
  }
  if (status === 404) return new Error('图床接口不存在（HTTP 404），请确认站点启用了付费版 API v2')
  if (status === 413) return new Error('图片超出图床或反向代理的上传大小限制（HTTP 413）')
  const message = serviceMessage(parseBody(response ? response.data || response.body : error.error), token)
  return new Error(message ? `图床请求失败（HTTP ${status}）：${message}` : `图床请求失败（HTTP ${status}）`)
}

async function request (ctx, method, url, token, options) {
  try {
    return parseBody(await ctx.Request.request({
      method,
      url,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, 'User-Agent': 'PicGo' },
      timeout: method === 'GET' ? 15000 : 60000,
      // PicGo Core has used both the request and Axios adapters.
      followRedirect: false,
      maxRedirects: 0,
      ...options
    }))
  } catch (error) {
    throw requestError(error, token, method)
  }
}

function readStorageConfig (ctx) {
  const store = ctx.getConfig(NAMED_CONFIG_KEY)
  const list = store && store.configList
  if (Array.isArray(list) && list.length) {
    return { store, saved: list.find(item => item._id === store.defaultId) || list[0] }
  }
  return { saved: ctx.getConfig(CONFIG_KEY) || {} }
}

async function fetchStorages (ctx, saved) {
  const url = `${apiBase(saved.server)}/group`
  const token = readToken(saved.token)
  const body = await request(ctx, 'GET', url, token)
  if (!body || body.status !== 'success') {
    throw new Error(serviceMessage(body, token) || '图床没有返回有效的储存列表，请检查 API 地址和 Token')
  }
  const data = body.data
  if (data && data.group && data.group.is_guest === true) {
    throw new Error('图床把当前请求识别为游客，请检查 Token 是否有效后重试')
  }
  if (!data || !data.group || data.group.is_guest !== false || !Array.isArray(data.storages)) {
    throw new Error('无法确认当前账号的储存列表，请在图床上传页核对后手动填写储存 ID')
  }

  const storages = new Map()
  for (const item of data.storages) {
    if (!item || typeof item !== 'object') continue
    let id
    try { id = readId(item.id, '储存 ID') } catch (_) { continue }
    if (storages.has(id)) continue
    const name = serviceMessage({ message: item.name }, token).replace(/&/g, '＆').slice(0, 50) || '未命名储存'
    const provider = serviceMessage({ message: item.provider }, token).replace(/&/g, '＆').slice(0, 24)
    storages.set(id, { id, label: `${name}（ID: ${id}${provider ? `，${provider}` : ''}）` })
  }
  if (!storages.size) throw new Error('当前账号没有可用储存，请在图床检查角色组配置')
  return [...storages.values()]
}

async function refreshStorages (ctx, cache) {
  const notify = (title, body) => ctx.emit('notification', { title, body })
  let key
  try {
    const { saved } = readStorageConfig(ctx)
    const { _id: id, server, token } = saved
    if (!server || !token) {
      notify('无法刷新储存', '请先在图床设置填写并保存 API 地址和 Token')
      return
    }
    key = storageKey({ server, token })
    const storages = await fetchStorages(ctx, { server, token })
    const current = readStorageConfig(ctx).saved
    if (current._id !== id || current.server !== server || current.token !== token) {
      notify('储存列表未更新', '查询期间兰空图床配置已更改，请重新刷新储存列表')
      return
    }
    cache.delete(key)
    cache.set(key, storages)
    if (cache.size > 16) cache.delete(cache.keys().next().value)
    notify('储存列表已刷新', `找到 ${storages.length} 个储存。返回「图床列表 → 兰空图床 Pro+」，打开「储存 ID」下拉框选择。`)
  } catch (error) {
    if (key) cache.delete(key)
    notify('刷新储存失败', error.message)
  }
}

function imageUrl (body, token) {
  if (!body || body.status !== 'success') {
    throw new Error(serviceMessage(body, token) || '图床没有返回付费版 API v2 的上传成功响应')
  }
  const value = body.data && typeof body.data.public_url === 'string' ? body.data.public_url.trim() : ''
  try {
    if (!/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) throw new Error()
    const url = new URL(value)
    if (url.username || url.password) throw new Error()
  } catch (_) {
    throw new Error('图床上传响应缺少有效的图片链接（data.public_url）')
  }
  return value
}

async function handle (ctx) {
  try {
    const saved = ctx.getConfig(CONFIG_KEY) || {}
    const url = `${apiBase(saved.server)}/upload`
    const token = readToken(saved.token)
    const manual = saved.storageId === MANUAL_STORAGE
    const storageId = readId(manual ? saved.manualStorageId : saved.storageId, '储存 ID', true)
    if (!storageId) throw new Error(manual ? '请填写手动储存 ID' : '请在图床设置选择储存或手动填写储存 ID；可从插件菜单刷新列表')
    const albumId = readId(saved.albumId, '相册 ID', true)
    const visibility = readVisibility(saved.visibility)
    if (visibility != null && !['0', '1', 0, 1].includes(visibility)) {
      throw new Error('可见性必须是「不公开」或「公开」')
    }

    for (const item of ctx.output) {
      const formData = { file: filePart(item), storage_id: storageId, is_public: visibility == null ? '0' : String(visibility) }
      if (albumId !== undefined) formData.album_id = albumId
      const link = imageUrl(await request(ctx, 'POST', url, token, { formData }), token)
      item.imgUrl = link
      item.url = link
      delete item.buffer
      delete item.base64Image
    }
    return ctx
  } catch (error) {
    ctx.emit('notification', { title: '兰空图床 Pro+ 上传失败', body: error.message })
    throw error
  }
}

module.exports = ctx => {
  const cache = new Map()
  let pendingRefresh
  return {
    uploader: UPLOADER,
    guiMenu () {
      return [{
        label: STORAGE_MENU,
        handle (picgo) {
          if (!pendingRefresh) {
            pendingRefresh = refreshStorages(picgo, cache).finally(() => { pendingRefresh = undefined })
          }
          return pendingRefresh
        }
      }]
    },
    register () {
      ctx.helper.uploader.register(UPLOADER, { name: NAME, config: picgo => config(picgo, cache), handle })
    }
  }
}
