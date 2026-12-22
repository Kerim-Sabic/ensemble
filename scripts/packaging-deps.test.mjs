// Exercise the APIs behind the build-only glob adapters and dependency
// overrides. The install and update paths use the real pinned packages.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'

const local=createRequire(import.meta.url)
const builder=createRequire(local.resolve('app-builder-lib'))
const asar=builder('@electron/asar')
const fixture=t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ensemble-pack-test-'))
  t.after(()=>{
    if (path.dirname(dir)===path.resolve(os.tmpdir()) && path.basename(dir).startsWith('ensemble-pack-test-'))
      fs.rmSync(dir,{force:true,recursive:true,maxRetries:3})
  })
  return dir
}

test('updater and builder agree on upgrade order and ranges',()=>{
  const updater=createRequire(local.resolve('electron-updater'))
  for (const load of [updater,builder]){
    const semver=load('semver')
    assert.ok(semver.gte(semver.SEMVER_SPEC_VERSION,'2.0.0'))
    assert.ok(semver.gte(load('semver/package.json').version,'7.8.6'))
    assert.ok(semver.gt('8.0.0','7.0.8'))
    assert.equal(semver.satisfies('8.0.0','^7.0.0'),false)
  }
})

test('hidden files and nested assets survive a real ASAR round trip',{timeout:15000},async t=>{
  const root=fixture(t)
  const source=path.join(root,'source')
  fs.mkdirSync(path.join(source,'pages'),{recursive:true})
  for(const name of ['.metadata','main.js','pages/[proposed].md'])fs.writeFileSync(path.join(source,name),name)
  const file=path.join(root,'sample.asar')
  assert.equal(typeof asar.createPackageFromStreams,'function')
  await asar.createPackage(source,file)
  try {
    for(const name of ['.metadata','main.js','pages/[proposed].md']) {
      assert.equal(asar.extractFile(file,path.normalize(name)).toString(),name)
    }
  } finally {asar.uncache(file)}
})

test('the installer archive utility packs and unpacks a file',{timeout:15000},async t=>{
  const dir=fixture(t)
  const tar=builder('tar')
  fs.mkdirSync(path.join(dir,'input'))
  fs.writeFileSync(path.join(dir,'input','payload.txt'),'sample\n')
  const file=path.join(dir,'out.tar.gz')
  await tar.create({file,cwd:dir,gzip:true},['input'])
  const output=path.join(dir,'output')
  fs.mkdirSync(output)
  await tar.extract({file,cwd:output,strip:1})
  assert.equal(fs.readFileSync(path.join(output,'payload.txt'),'utf8'),'sample\n')
})

test('both installer matchers support the patterns used by the builder',()=>{
  const universal=createRequire(builder.resolve('@electron/universal'))
  for(const load of [universal,builder]){
    const {Minimatch,minimatch}=load('minimatch')
    const m=new Minimatch('**/*.{dll,exe}')
    // Recent releases can combine two alternatives into a single matcher.
    const {hasMagic}=builder('./util/filter')
    assert.equal(hasMagic(m),true)
    assert.equal(hasMagic(new Minimatch('package.json')),false)
    assert.equal(m.match('resources/program.dll'),true)
    assert.equal(m.match('resources/program.dll.old'),false)
    assert.ok(m.match('resources/program.exe'))
    assert.ok(!minimatch('resources/program.ts','**/*.exe'))
  }
})

test('legacy temp cleanup handles sync and callback cases in an isolated folder',{timeout:15000},async t=>{
  const root=fixture(t)
  const remove=createRequire(local.resolve('temp'))('rimraf')
  const name=path.join(root,'keep.txt')
  fs.writeFileSync(name,'untouched')
  const opts={glob:{cwd:root,absolute:true}}
  for(const file of ['a.one','b.one','c.two'])fs.writeFileSync(path.join(root,file),'check')
  // Absolute patterns here can select only generated files in this test.
  const pattern=ext=>path.join(root,'*.'+ext).split(path.sep).join('/')
  assert.equal(fs.realpathSync(root),fs.realpathSync(path.dirname(name)))
  assert.doesNotMatch(root,/[?*[\]{}!()]/)
  await promisify(remove)(pattern('one'),opts)
  assert.deepEqual(fs.readdirSync(root).sort(),['c.two','keep.txt'])
  remove.sync(pattern('two'),opts)
  assert.deepEqual(fs.readdirSync(root),['keep.txt'])
  assert.equal(fs.readFileSync(name,'utf8'),'untouched')
})
