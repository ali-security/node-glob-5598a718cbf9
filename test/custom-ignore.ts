import { basename } from 'path'
import { Path } from 'path-scurry'
import t from 'tap'
import { fileURLToPath } from 'url'
import { glob, globSync, IgnoreLike } from '../dist/esm/index.js'

const cwd = fileURLToPath(new URL('./fixtures', import.meta.url))

const j = (a: string[]) =>
  a
    .map(s => s.replace(/\\/g, '/'))
    .sort((a, b) => a.localeCompare(b, 'en'))

t.test('ignore files with long names', async t => {
  const ignore: IgnoreLike = {
    ignored: (p: Path) => p.name.length > 1,
  }
  const syncRes = globSync('**', { cwd, ignore })
  const asyncRes = await glob('**', { cwd, ignore })
  const expect = j(
    globSync('**', { cwd }).filter(p => {
      return basename(p).length === 1 && basename(p) !== '.'
    }),
  )
  t.same(j(syncRes), expect)
  t.same(j(asyncRes), expect)
  for (const r of syncRes) {
    if (basename(r).length > 1) t.fail(r)
  }
})

t.test('ignore symlink and abcdef directories', async t => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => {
      return p.isNamed('symlink') || p.isNamed('abcdef')
    },
  }
  const syncRes = globSync('**', { cwd, ignore, nodir: true })
  const asyncRes = await glob('**', { cwd, ignore, nodir: true })
  const expect = j(
    globSync('**', { nodir: true, cwd }).filter(p => {
      return !/\bsymlink\b|\babcdef\b/.test(p)
    }),
  )
  t.same(j(syncRes), expect)
  t.same(j(asyncRes), expect)
  for (const r of syncRes) {
    if (r === 'symlink' || r === 'basename') t.fail(r)
  }
})

// GHSA-w4g8-mp59-hhc3: a pattern can go into a directory by a root
// or a literal portion, with no walk
t.test('childrenIgnored stops literal portions of a pattern', async t => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => p.isNamed('abcdef'),
  }
  for (const [pattern, opts] of [
    ['a/abcdef/*', {}],
    ['a/abcdef/g', {}],
    ['a/abcdef/g/h', {}],
    ['a/abcdef/g/*', {}],
    ['a/abcdef/**/h', {}],
    ['a/abcdef/**', { nodir: true }],
    ['a/b/../abcdef/*', {}],
    ['a/{abcdef,nope}/*', {}],
    ['/a/abcdef/*', { root: cwd }],
    ['a/b/**/../../abcdef/*', {}],
  ] as const) {
    const o = { cwd, ignore, ...opts }
    t.strictSame(globSync(pattern, o), [], pattern)
    t.strictSame(await glob(pattern, o), [], pattern)
  }
})

t.test('childrenIgnored does not ignore the directory itself', async t => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => p.isNamed('abcdef'),
  }
  const cases: [pattern: string, expect: string[]][] = [
    ['a/abcdef', ['a/abcdef']],
    ['a/abcdef/', ['a/abcdef']],
    ['a/abcdef/.', ['a/abcdef']],
    ['a/abcdef/**', ['a/abcdef']],
    ['a/abcdef/../b', ['a/b']],
    ['a/abcdef/../b/*', ['a/b/c']],
    ['a/abcdef/**/../b', ['a/b']],
    ['a/abcfed/*', ['a/abcfed/g']],
  ]
  for (const [pattern, expect] of cases) {
    const o = { cwd, ignore, posix: true }
    t.strictSame(globSync(pattern, o), expect, pattern)
    t.strictSame(await glob(pattern, o), expect, pattern)
  }
})

t.test('childrenIgnored stops a walk of the parent from **/..', async t => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => p.isNamed('a'),
  }
  const o = { cwd: cwd + '/a/b', ignore }
  t.strictSame(globSync('**/../../abcdef/g', o), [])
  t.strictSame(await glob('**/../../abcdef/g', o), [])
})
