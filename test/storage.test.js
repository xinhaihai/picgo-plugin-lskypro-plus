const assert = require('node:assert/strict')
const { test } = require('node:test')
const createPlugin = require('..')

const key = 'picBed.lskypro-plus'
const namedKey = 'uploader.lskypro-plus'
const token = '42|fake-storage-token'
const settings = { server: 'https://image.example.test/path/api/v2/', token: `Bearer ${token}`, albumId: '9' }
const storages = [{ id: 1, name: '本地储存', provider: 'local' }, { id: '7', name: '对象储存', provider: 's3' }]
const group = (items, isGuest = false) => ({ status: 'success', data: { group: { is_guest: isGuest }, storages: items } })
const manual = { name: '手动输入储存 ID', value: 'manual' }
const first = { name: '本地储存（ID: 1，local）', value: '1' }
const second = { name: '对象储存（ID: 7，s3）', value: '7' }

function setup ({ saved = settings, store, guiVersion = '3.0.4', request = () => group(storages) } = {}) {
  const calls = []
  const notifications = []
  const config = { [key]: saved, [namedKey]: store, 'picBed.current': 'another-uploader' }
  let uploader
  const ctx = {
    GUI_VERSION: guiVersion,
    Request: { async request (options) { calls.push(options); return request(options) } },
    helper: { uploader: { register (_, entry) { uploader = entry } } },
    getConfig: key => config[key],
    saveConfig () { assert.fail('refresh must not save PicGo configuration') },
    emit (event, payload) { assert.equal(event, 'notification'); notifications.push(payload) }
  }
  const plugin = createPlugin(ctx)
  plugin.register()
  const [menu] = plugin.guiMenu()
  assert.equal(menu.label, '刷新储存列表')
  return {
    calls, notifications, config,
    fields: () => uploader.config(ctx),
    choices: (values = settings) => uploader.config(ctx).find(field => field.name === 'storageId').choices(values),
    refresh: () => menu.handle(ctx)
  }
}

test('provides a native optional desktop dropdown but never fetches while rendering it', () => {
  const app = setup({ saved: { ...settings, storageId: 7 } })
  const fields = app.fields()
  const field = fields.find(field => field.name === 'storageId')
  assert.equal(field.type, 'list')
  assert.equal(field.default, '')
  assert.equal(field.required, false)
  assert.deepEqual(field.dependsOn, ['server', 'token'])
  assert.equal(fields.find(field => field.name === 'manualStorageId').type, 'input')
  assert.equal(fields.find(field => field.name === 'server').default, '')
  assert.equal(fields.find(field => field.name === 'token').default, '')
  assert.deepEqual(app.choices({}), [manual])
  assert.deepEqual(app.choices({ ...settings, storageId: 7 }), [{ name: '已保存的 ID：7（不在本次列表）', value: 7 }, manual])
  assert.equal(app.calls.length, 0)
})

test('refreshes valid choices via the paid group API without selecting or overwriting a storage', async () => {
  const app = setup({ saved: { ...settings, storageId: 7 }, request: () => JSON.stringify(group([...storages, { id: '07' }, { id: -1 }, null])) })
  await app.refresh()
  const [call] = app.calls
  assert.equal(call.url, 'https://image.example.test/path/api/v2/group')
  assert.equal(call.method, 'GET')
  assert.equal(call.headers.Authorization, `Bearer ${token}`)
  assert.equal(call.headers.Accept, 'application/json')
  assert.equal(call.maxRedirects, 0)
  assert.equal(call.followRedirect, false)
  assert.equal(call.formData, undefined)
  assert.deepEqual(app.choices(settings), [first, second, manual])
  assert.deepEqual(app.choices({ ...settings, storageId: 7 }), [first, { ...second, value: 7 }, manual])
  assert.deepEqual(app.choices({ ...settings, storageId: '19' }), [{ name: '已保存的 ID：19（不在本次列表）', value: '19' }, first, second, manual])
  assert.equal(app.config[key].storageId, 7)
  assert.equal(app.config['picBed.current'], 'another-uploader')
  assert.equal(app.notifications[0].title, '储存列表已刷新')
})

test('uses the default named profile for refresh and only its matching form credentials get the choices', async () => {
  const other = { ...settings, _id: 'other', token: 'different' }
  const active = { ...settings, _id: 'active' }
  const app = setup({ saved: other, store: { configList: [other, active], defaultId: active._id } })
  await app.refresh()
  assert.equal(app.calls[0].headers.Authorization, `Bearer ${token}`)
  assert.deepEqual(app.choices({ server: 'https://image.example.test/path', token }), [first, second, manual])
  for (const values of [other, { ...active, server: 'https://other.example.test' }, { ...active, token: '' }, { ...active, server: '' }, {}]) {
    assert.deepEqual(app.choices(values), [manual])
  }
})

test('keeps a plain storage input on CLI and older desktop; resolves the saved manual option', () => {
  for (const guiVersion of ['', '2.4.0']) {
    const fields = setup({ guiVersion, saved: { ...settings, storageId: 'manual', manualStorageId: '31' } }).fields()
    const field = fields.find(field => field.name === 'storageId')
    assert.equal(field.type, 'input')
    assert.equal(field.default, '31')
    assert.ok(!fields.some(field => field.name === 'manualStorageId'))
  }
})

test('requires saved credentials and rejects guest, empty, and malformed lists', async () => {
  const missing = setup({ saved: { server: settings.server } })
  await missing.refresh()
  assert.equal(missing.calls.length, 0)
  assert.match(missing.notifications[0].body, /先在图床设置/)
  for (const [response, message] of [
    [group(storages, true), /游客/],
    [group([{ id: -1 }]), /没有可用储存/],
    [{ status: 'success', data: { storages } }, /无法确认/],
    ['<html>', /有效的储存列表/]
  ]) {
    const app = setup({ request: () => response })
    await app.refresh()
    assert.deepEqual(app.choices(), [manual])
    assert.match(app.notifications[0].body, message)
  }
})

test('discards results if active named profile or credentials change before the request resolves', async () => {
  for (const change of [
    config => { config[key] = { ...settings, token: 'different' } },
    config => { config[namedKey] = { defaultId: 'second', configList: [{ ...settings, _id: 'second' }] } }
  ]) {
    let app
    app = setup({ request: () => { change(app.config); return group(storages) } })
    await app.refresh()
    assert.deepEqual(app.choices(), [manual])
    assert.match(app.notifications[0].body, /配置已更改/)
  }
})

test('redacts tokens in labels and errors and drops stale choices after a failed refresh', async () => {
  let result = group([{ id: 1, name: token, provider: encodeURIComponent(token) }])
  const app = setup({ request: () => result })
  await app.refresh()
  assert.match(app.choices()[0].name, /已隐藏/)
  assert.ok(!JSON.stringify([app.choices(), app.notifications]).includes(token))
  result = { status: 'error', message: `拒绝 ${token}` }
  await app.refresh()
  assert.deepEqual(app.choices(), [manual])
  assert.match(app.notifications[1].body, /拒绝 \[已隐藏\]/)
  const denied = setup({ request: () => { throw { response: { status: 403 }, message: token } } })
  await denied.refresh()
  assert.match(denied.notifications[0].body, /读取当前角色组/)
  assert.ok(!JSON.stringify([app.notifications, denied.notifications]).includes(token))
})

test('deduplicates clicks during an in-flight refresh', async () => {
  let finish
  const app = setup({ request: () => new Promise(resolve => { finish = resolve }) })
  const pending = app.refresh()
  assert.equal(app.refresh(), pending)
  assert.equal(app.calls.length, 1)
  finish(group(storages))
  await pending
  assert.deepEqual(app.choices(), [first, second, manual])
})
