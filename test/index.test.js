import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeText, pathFromSrc, rejectReason } from '../lib/index.js'

const win = process.platform === 'win32'

test('normalizeText 去掉引号、尖括号和行号后缀', () => {
  assert.equal(normalizeText('`C:\\a\\b.js`'), 'C:\\a\\b.js')
  assert.equal(normalizeText('<C:\\a\\b.js>'), 'C:\\a\\b.js')
  assert.equal(normalizeText('C:\\a\\b.js#L12-L30'), 'C:\\a\\b.js')
  assert.equal(normalizeText('C:\\a\\b.js:24'), 'C:\\a\\b.js')
  assert.equal(normalizeText('C:\\a\\b.js:24–30'), 'C:\\a\\b.js')
})

test('normalizeText 保留盘符冒号、空格和中文', () => {
  assert.equal(normalizeText('C:\\'), 'C:\\')
  assert.equal(normalizeText('D:\\我的 文件\\报告 v2.docx'), 'D:\\我的 文件\\报告 v2.docx')
})

test('normalizeText 处理 /D:/ 形式与正斜杠', { skip: !win }, () => {
  assert.equal(normalizeText('/D:/x/y.png'), 'D:\\x\\y.png')
})

test('pathFromSrc 只接受已知格式', () => {
  assert.equal(pathFromSrc(''), '')
  assert.equal(pathFromSrc('https://example.com/a.png'), '')
  assert.equal(pathFromSrc('javascript:alert(1)?path=C:\\x'), '')
  assert.equal(pathFromSrc('data:image/png;base64,AAAA'), '')
  assert.equal(pathFromSrc('api/file?path=C%3A%5Ca%5Cb.png'), 'C:\\a\\b.png')
  assert.equal(pathFromSrc('http://127.0.0.1:1234/api/file?path=C%3A%5Ca%5Cb.png&x=1'), 'C:\\a\\b.png')
})

test('pathFromSrc 解析 file URL', { skip: !win }, () => {
  assert.equal(pathFromSrc('file:///C:/a/b.png'), 'C:\\a\\b.png')
})

test('rejectReason 拦截设备路径和非法字符', () => {
  assert.notEqual(rejectReason('\\\\.\\PhysicalDrive0'), '')
  assert.notEqual(rejectReason('\\\\?\\C:\\x'), '')
  assert.notEqual(rejectReason('C:\\a" & calc'), '')
  assert.notEqual(rejectReason('C:\\a\nb'), '')
  assert.equal(rejectReason('C:\\a\\b.txt'), '')
  assert.equal(rejectReason('\\\\server\\share\\x'), '')
})
