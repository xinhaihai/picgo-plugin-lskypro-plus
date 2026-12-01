const assert = require('node:assert/strict')
const { test } = require('node:test')
const createPlugin = require('..')

const server = 'https://image.example.test'
const token = '9|test-only-token'
const link = 'https://cdn.example.test/picture.png'
const settings = { server, token, storageId: '5' }
const success = { status: 'success', data: { public_url: link } }
const image = () => ({ fileName: '测试.png', buffer: Buffer.from([1, 2, 3]) })

function setup (saved = settings, request = async () => success, output = [image()]) {
  let uploader
  const calls = []
  const notifications = []
  const ctx = {
    getConfig (key) { assert.equal(key, 'picBed.lskypro-plus'); return saved },
    helper: { uploader: { register (id, entry) { assert.equal(id, 'lskypro-plus'); uploader = entry } } },
    emit (event, payload) { assert.equal(event, 'notification'); notifications.push(payload) },
    Request: { async request (options) { calls.push(options); return request(options) } },
    output
  }
  const plugin = createPlugin(ctx)
  assert.equal(plugin.uploader, 'lskypro-plus')
  plugin.register()
  return { ctx, calls, notifications, upload: () => uploader.handle(ctx), fields: () => uploader.config(ctx) }
}

test('provides author metadata for the PicGo desktop plugin list', () => {
  const pkg = require('../package.json')
  // PicGo 3.0.4 reads author.name without checking whether author exists.
  const author = pkg.author.name || pkg.author
  assert.equal(typeof author, 'string')
  assert.ok(author.trim())
})

test('registers only paid settings with a masked Token and non-public default', () => {
  const fields = setup().fields()
  assert.deepEqual(fields.map(field => field.name), ['server', 'token', 'storageId', 'albumId', 'visibility'])
  assert.equal(fields[1].type, 'password')
  assert.equal(fields[2].required, false)
  assert.equal(fields[3].required, false)
  assert.equal(fields[4].default, '0')
  assert.equal(setup({ ...settings, visibility: { value: 1 } }).fields()[4].default, '1')
})

test('uploads pictures in order and uses the paid multipart fields and returned link', async () => {
  const first = image()
  const second = { fileName: 'C:\\local\\other.png', base64Image: 'AQID' }
  const app = setup({ ...settings, server: `${server}/images/api/v2///`, token: ` bearer  ${token} `, albumId: 12, visibility: { value: 1 } },
    async () => JSON.stringify(success), [first, second])
  assert.equal(await app.upload(), app.ctx)
  assert.deepEqual(app.calls.map(call => call.formData.file.options.filename), ['测试.png', 'other.png'])
  const [call] = app.calls
  assert.equal(call.url, `${server}/images/api/v2/upload`)
  assert.equal(call.method, 'POST')
  assert.equal(call.headers.Authorization, `Bearer ${token}`)
  assert.equal(call.headers.Accept, 'application/json')
  assert.equal(call.headers['Content-Type'], undefined)
  assert.equal(call.followRedirect, false)
  assert.equal(call.maxRedirects, 0)
  assert.deepEqual(call.formData, { file: { value: Buffer.from([1, 2, 3]), options: { filename: '测试.png' } }, storage_id: '5', album_id: '12', is_public: '1' })
  assert.deepEqual(app.calls[1].formData.file.value, Buffer.from([1, 2, 3]))
  assert.deepEqual(first, { fileName: '测试.png', imgUrl: link, url: link })
  assert.deepEqual(second, { fileName: 'C:\\local\\other.png', imgUrl: link, url: link })
})

test('accepts a root URL, omits empty albums and preserves explicit numeric zero', async () => {
  const app = setup({ ...settings, server: `${server}/`, albumId: ' ', visibility: 0 })
  await app.upload()
  assert.equal(app.calls[0].url, `${server}/api/v2/upload`)
  assert.deepEqual(Object.keys(app.calls[0].formData), ['file', 'storage_id', 'is_public'])
  assert.equal(app.calls[0].formData.is_public, '0')
})

test('uses the manually entered ID only when the desktop manual option is selected', async () => {
  const manual = setup({ ...settings, storageId: 'manual', manualStorageId: '31' })
  await manual.upload()
  assert.equal(manual.calls[0].formData.storage_id, '31')
  const selected = setup({ ...settings, storageId: '7', manualStorageId: '31' })
  await selected.upload()
  assert.equal(selected.calls[0].formData.storage_id, '7')
  const missing = setup({ ...settings, storageId: 'manual' })
  await assert.rejects(missing.upload(), /填写手动储存 ID/)
  assert.equal(missing.calls.length, 0)
})

test('rejects invalid configuration without a request', async () => {
  for (const [extra, message] of [
    [{ server: 'http://image.example.test' }, /HTTPS/],
    [{ server: `${server}/api/v1` }, /付费版/],
    [{ server: `${server}/api/v2/upload` }, /付费版/],
    [{ server: `${server}/upload` }, /付费版/],
    [{ server: `${server}?x=1` }, /图床根地址/],
    [{ server: 'https://user:secret@image.example.test' }, /用户名/],
    [{ token: 'Bearer' }, /访问令牌/],
    [{ token: 'x\nInjected: x' }, /访问令牌/],
    [{ storageId: '' }, /储存 ID/],
    [{ storageId: '1e2' }, /储存 ID/],
    [{ albumId: 0 }, /相册 ID/],
    [{ visibility: 'public' }, /可见性/]
  ]) {
    const app = setup({ ...settings, ...extra })
    await assert.rejects(app.upload(), message)
    assert.equal(app.calls.length, 0)
    assert.equal(app.notifications.length, 1)
  }
})

test('rejects unavailable or malformed image data before submitting that item', async () => {
  for (const item of [{ fileName: 'x.png' }, { fileName: 'x.png', base64Image: 'AQI!' }, { ...image(), fileName: 'x".png' }]) {
    const app = setup(settings, undefined, [item])
    await assert.rejects(app.upload(), /PicGo/)
    assert.equal(app.calls.length, 0)
  }
})

test('redacts tokens in HTTP 200 business errors and stops a batch without clearing the failed item', async () => {
  const items = [image(), image(), image()]
  let count = 0
  const app = setup(settings, async () => ++count === 1 ? success : {
    status: 'error', message: `储存空间不足\n${token} ${encodeURIComponent(token)}`
  }, items)
  await assert.rejects(app.upload(), error => error.message === '储存空间不足 [已隐藏] [已隐藏]')
  assert.equal(app.calls.length, 2)
  assert.equal(items[0].imgUrl, link)
  assert.equal(items[1].imgUrl, undefined)
  assert.ok(items[1].buffer)
  assert.ok(!JSON.stringify(app.notifications).includes(token))
})

test('rejects non-v2 and malformed success payloads', async () => {
  for (const body of ['<html>', { status: true, data: { public_url: link } }, { ...success, data: {} },
    { ...success, data: { public_url: 'javascript:alert(1)' } }, { ...success, data: { public_url: 'https://a:password@cdn.example.test/a.png' } }]) {
    const app = setup(settings, async () => body)
    await assert.rejects(app.upload(), /上传成功响应|图片链接/)
    assert.ok(app.ctx.output[0].buffer)
  }
})

test('reports HTTP and transport failures without dumping request metadata', async () => {
  for (const [failure, expected] of [
    [{ response: { status: 307 }, message: token }, /重定向/],
    [{ statusCode: 401, message: token }, /upload:write/],
    [{ statusCode: 413, message: token }, /上传大小限制/],
    [{ response: { status: 422, body: JSON.stringify({ message: `相册不存在 ${token}` }) } }, /HTTP 422.*相册不存在 \[已隐藏\]/],
    [{ message: 'timeout of 60000ms exceeded' }, /超时/],
    [new Error(`network error ${token}`), /无法连接/]
  ]) {
    const app = setup(settings, async () => { throw failure })
    await assert.rejects(app.upload(), error => expected.test(error.message) && !error.message.includes(token))
    assert.ok(!JSON.stringify(app.notifications).includes(token))
  }
})
