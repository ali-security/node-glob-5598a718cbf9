// CVE-2026-162270
// braces that are escaped in an ignore pattern are literal characters,
// and must not be expanded when the pattern is parsed a second time.

import { PathScurryPosix } from 'path-scurry'
import t from 'tap'
import { Ignore } from '../src/index.js'

t.test('escaped braces in an ignore pattern are literal', t => {
  const cwd = new PathScurryPosix('/a/b').cwd
  const ign = new Ignore(['x\\{a,b\\}', 'y\\{1,2\\}/**'], {
    platform: 'linux',
  })
  const ignored = (p: string) => ign.ignored(cwd.resolve(p))
  t.equal(ignored('x{a,b}'), true)
  t.equal(ignored('xa'), false)
  t.equal(ignored('xb'), false)
  t.equal(ignored('y{1,2}/z'), true)
  t.equal(ign.childrenIgnored(cwd.resolve('y{1,2}')), true)
  t.equal(ignored('y1/z'), false)
  // unescaped braces still expand
  const expanded = new Ignore(['x{a,b}'], { platform: 'linux' })
  t.equal(expanded.ignored(cwd.resolve('xa')), true)
  t.equal(expanded.ignored(cwd.resolve('xb')), true)
  t.equal(expanded.ignored(cwd.resolve('x{a,b}')), false)
  t.end()
})
