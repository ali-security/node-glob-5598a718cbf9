import * as fs from 'fs'
import { basename, resolve } from 'path'
import t from 'tap'
import { fileURLToPath } from 'url'
import {
  glob,
  globIterate,
  globStream,
  globStreamSync,
  globSync,
} from '../dist/esm/index.js'

const mocks = (ac: AbortController) => ({
  fs: {
    ...fs,
    readdirSync: (path: string, options: any) => {
      ac.abort(yeet)
      return fs.readdirSync(path, options)
    },
  },
})

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const cwd = resolve(__dirname, 'fixtures/a')

const yeet = new Error('yeet')

t.test('pre abort walk', async t => {
  const ac = new AbortController()
  ac.abort(yeet)
  await t.rejects(glob('./**', { cwd, signal: ac.signal }), yeet)
})

t.test('mid-abort walk', async t => {
  const ac = new AbortController()
  const res = glob('./**', { cwd, signal: ac.signal })
  ac.abort(yeet)
  await t.rejects(res, yeet)
})

t.test('pre abort sync walk', t => {
  const ac = new AbortController()
  ac.abort(yeet)
  t.throws(() => globSync('./**', { cwd, signal: ac.signal }))
  t.end()
})

t.test('mid-abort sync walk', async t => {
  const ac = new AbortController()
  const { globSync } = await t.mockImport(
    '../dist/esm/index.js',
    mocks(ac),
  )
  t.throws(() => globSync('./**', { cwd, signal: ac.signal }))
})

t.test('pre abort stream', t => {
  const ac = new AbortController()
  ac.abort(yeet)
  const s = globStream('./**', { cwd, signal: ac.signal })
  s.on('error', er => {
    t.equal(er, yeet)
    t.end()
  })
})

t.test('mid-abort stream', t => {
  const ac = new AbortController()
  const s = globStream('./**', { cwd, signal: ac.signal })
  s.on('error', er => {
    t.equal(er, yeet)
    t.end()
  })
  s.once('data', () => ac.abort(yeet))
})

t.test('pre abort sync stream', t => {
  const ac = new AbortController()
  ac.abort(yeet)
  const s = globStreamSync('./**', { cwd, signal: ac.signal })
  s.on('error', er => {
    t.equal(er, yeet)
    t.end()
  })
})

t.test('mid-abort sync stream', t => {
  const ac = new AbortController()
  const s = globStreamSync('./**', { cwd, signal: ac.signal })
  s.on('error', er => {
    t.equal(er, yeet)
    t.end()
  })
  s.on('data', () => ac.abort(yeet))
})

t.test('no more reads after abort', async t => {
  const mk = (n: number): Record<string, any> =>
    n ? { a: mk(n - 1), b: mk(n - 1), f: '' } : { f: '' }
  const cwd = t.testdir(mk(5))
  const counted = (ac: AbortController) => {
    const c = { calls: 0 }
    const abortFirst = () => {
      if (++c.calls === 1) ac.abort(yeet)
    }
    const cfs = {
      ...fs,
      readdir: (...args: any[]) => {
        abortFirst()
        return (fs.readdir as any)(...args)
      },
      readdirSync: (...args: any[]) => {
        abortFirst()
        return (fs.readdirSync as any)(...args)
      },
    }
    return { c, cfs }
  }

  t.test('async', async t => {
    const ac = new AbortController()
    const { c, cfs } = counted(ac)
    await t.rejects(glob('**', { cwd, signal: ac.signal, fs: cfs }), yeet)
    const atReject = c.calls
    await new Promise(r => setTimeout(r, 100))
    t.equal(c.calls, atReject)
  })

  t.test('sync stream', t => {
    const ac = new AbortController()
    const { c, cfs } = counted(ac)
    const s = globStreamSync('**', { cwd, signal: ac.signal, fs: cfs })
    s.on('error', er => {
      t.equal(er, yeet)
      t.equal(c.calls, 1)
      t.end()
    })
    s.resume()
  })
})

// an async call that comes back after the abort does no work for its
// result
t.test('no more work when a call comes back after abort', async t => {
  const cwd = t.testdir({ a: '', b: '', c: '', d: { e: '' } })
  const fixtures = resolve(__dirname, 'fixtures/a')
  const counted = (
    ac: AbortController,
    abortAfter: 'readdir' | 'lstat' | 'realpath',
  ) => {
    const c = { lstat: 0, realpath: 0, ignored: 0 }
    const after = (n: keyof typeof c) => {
      if (ac.signal.aborted) c[n]++
    }
    const cfs = {
      ...fs,
      readdir: (path: any, options: any, cb: any) =>
        (fs.readdir as any)(path, options, (...res: any[]) => {
          if (abortAfter === 'readdir') ac.abort(yeet)
          cb(...res)
        }),
      promises: {
        ...fs.promises,
        lstat: async (...args: any[]) => {
          after('lstat')
          const res = await (fs.promises.lstat as any)(...args)
          // not the lstat of the cwd, at the start of the walk
          if (
            abortAfter === 'lstat' &&
            basename(String(args[0])) === 'a'
          ) {
            ac.abort(yeet)
          }
          return res
        },
        realpath: async (...args: any[]) => {
          after('realpath')
          const res = await (fs.promises.realpath as any)(...args)
          if (abortAfter === 'realpath') ac.abort(yeet)
          return res
        },
      },
    }
    const ignore = {
      ignored: () => {
        after('ignored')
        return false
      },
    }
    return { c, cfs, ignore }
  }

  for (const o of [{ stat: true }, { realpath: true }]) {
    t.test(`readdir, ${Object.keys(o)[0]}`, async t => {
      const ac = new AbortController()
      const { c, cfs, ignore } = counted(ac, 'readdir')
      await t.rejects(
        glob('**', { cwd, signal: ac.signal, fs: cfs, ignore, ...o }),
        yeet,
      )
      await new Promise(r => setTimeout(r, 100))
      t.strictSame(c, { lstat: 0, realpath: 0, ignored: 0 })
    })
  }

  t.test('realpath of a match', async t => {
    const ac = new AbortController()
    const { c, cfs, ignore } = counted(ac, 'realpath')
    const s = globIterate('**', {
      cwd,
      signal: ac.signal,
      fs: cfs,
      ignore,
      realpath: true,
      stat: true,
    })
    await t.rejects(
      (async () => {
        for await (const _ of s);
      })(),
      yeet,
    )
    await new Promise(r => setTimeout(r, 100))
    t.equal(c.lstat, 0)
    t.equal(c.ignored, 0)
  })

  t.test('lstat of a match', async t => {
    const ac = new AbortController()
    const { c, cfs, ignore } = counted(ac, 'lstat')
    await t.rejects(
      glob('a', { cwd, signal: ac.signal, fs: cfs, ignore, stat: true }),
      yeet,
    )
    t.equal(c.ignored, 0)
  })

  t.test(
    'realpath of a symlink match',
    { skip: process.platform === 'win32' && 'no symlink fixture' },
    async t => {
      const ac = new AbortController()
      const { c, cfs } = counted(ac, 'realpath')
      await t.rejects(
        glob('symlink/a/b/c', {
          cwd: fixtures,
          signal: ac.signal,
          fs: cfs,
          follow: true,
          nodir: true,
        }),
        yeet,
      )
      t.equal(c.lstat, 0)
    },
  )
})
