// Each canvas is an A4 panel. A sheet normally contains one panel.
const bytes = s => new Uint8Array(Array.from(s, c => c.charCodeAt(0)))
function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  parts.forEach(p => { out.set(p, offset); offset += p.length })
  return out
}
function encodeImages(images, sheetNumbers) {
  if (!images.length) throw new Error('报告没有可导出的页面')
  const sheets = []
  images.forEach((image, i) => {
    if (!(image.width > 0 && image.height > 0 && image.data.length)) throw new Error('报告图片无效')
    const sheet = sheetNumbers ? sheetNumbers[i] : i
    if (!Number.isInteger(sheet) || sheet < 0 || sheet > sheets.length || sheet < sheets.length - 1) throw new Error('报告分页无效')
    if (sheet === sheets.length) sheets.push([])
    sheets[sheet].push(image)
  })
  const objects = []
  const obj = (id, content) => objects.push(join([bytes(id + ' 0 obj\n'), typeof content === 'string' ? bytes(content) : content, bytes('\nendobj\n')]))
  const pageIds = []
  let nextId = 3
  for (const panels of sheets) {
    pageIds.push(nextId)
    nextId += 2 + panels.length
  }
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + sheets.length + ' >>')
  sheets.forEach((panels, index) => {
    const id = pageIds[index]
    const tileWidth = 595.28, tileHeight = 841.89
    const cols = Math.ceil(Math.sqrt(panels.length)), rows = Math.ceil(panels.length / cols)
    const resources = [], paint = []
    panels.forEach((im, i) => {
      const ratio = Math.min(tileWidth / im.width, tileHeight / im.height)
      const w = im.width * ratio, h = im.height * ratio
      const x = (i % cols) * tileWidth + (tileWidth - w) / 2
      const y = (rows - 1 - Math.floor(i / cols)) * tileHeight + (tileHeight - h) / 2
      resources.push('/Im' + i + ' ' + (id + 2 + i) + ' 0 R')
      paint.push('q ' + w.toFixed(4) + ' 0 0 ' + h.toFixed(4) + ' ' + x.toFixed(4) + ' ' + y.toFixed(4) + ' cm /Im' + i + ' Do Q\n')
    })
    const stream = bytes(paint.join(''))
    obj(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + (cols * tileWidth).toFixed(2) + ' ' + (rows * tileHeight).toFixed(2) +
      '] /Resources << /XObject << ' + resources.join(' ') + ' >> >> /Contents ' + (id + 1) + ' 0 R >>')
    obj(id + 1, join([bytes('<< /Length ' + stream.length + ' >>\nstream\n'), stream, bytes('endstream')]))
    panels.forEach((im, i) => {
      obj(id + 2 + i, join([bytes('<< /Type /XObject /Subtype /Image /Width ' + im.width + ' /Height ' + im.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.data.length + ' >>\nstream\n'), im.data, bytes('\nendstream')]))
    })
  })
  const header = bytes('%PDF-1.4\n'), offsets = [0]
  let offset = header.length
  objects.forEach(o => { offsets.push(offset); offset += o.length })
  const xref = 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n' + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
  return join([header, ...objects, bytes(xref + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + offset + '\n%%EOF\n')])
}
async function generate(imagePaths, sheetNumbers) {
  const fs = wx.getFileSystemManager(), images = []
  for (const path of Array.isArray(imagePaths) ? imagePaths : [imagePaths]) {
    const info = await new Promise((resolve, reject) => wx.getImageInfo({src: path, success: resolve, fail: reject}))
    const result = await new Promise((resolve, reject) => fs.readFile({filePath: path, success: resolve, fail: reject}))
    images.push({width: info.width, height: info.height, data: new Uint8Array(result.data)})
  }
  const body = encodeImages(images, sheetNumbers)
  const path = wx.env.USER_DATA_PATH + '/购房评估报告_' + Date.now() + '.pdf'
  await new Promise((resolve, reject) => fs.writeFile({filePath: path, data: body.buffer, success: resolve, fail: reject}))
  return {ok: true, path}
}
module.exports = {generate, encodeImages}
