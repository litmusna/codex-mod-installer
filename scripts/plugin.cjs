'use strict'
// Node 22+. Only publish and configure --apply write. Never load candidate modules.
const {detect} = require('./detect.cjs')
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const check = (ok, message) => { if (!ok) throw Error(message) }
const stat = p => fs.lstatSync(p,{throwIfNoEntry:false})
const has = p => !!stat(p)
const real = p => fs.realpathSync.native(p)
const inDir = (base,p) => {
  const relative=path.relative(base,p)
  return relative==='' || (!path.isAbsolute(relative) && relative!=='..' && !relative.startsWith('..'+path.sep))
}
const regular = (p,dir=false) => {
  const s=stat(p)
  check(s && !s.isSymbolicLink() && (dir?s.isDirectory():s.isFile()),'路径缺失、链接或类型不符 '+p)
  return s
}
const safePart = s => s && !/[<>:"\/\\|?*\x00-\x1f]|[. ]$/.test(s) &&
  !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)
const denyExe = name => /(?:^|[-_. ])(?:unins(?:tall)?\d*|installer|setup|updater?|bootstrapper|squirrel|crashpad_handler|javaw?|cmd|pwsh|powershell|mshta|wscript|cscript|rundll32|node|pythonw?\d*)(?:[-_. ]|$)/i.test(name)
function json(file) {
  check(regular(file).size<=65536,'清单超过 64 KiB')
  try { return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')) }
  catch {throw Error('清单无法解析 '+path.basename(file))}
}
function digest(file) {
  regular(file)
  const fd=fs.openSync(file,'r'), block=Buffer.allocUnsafe(128*1024), h=createHash('sha256')
  try {
    let n
    while ((n=fs.readSync(fd,block,0,block.length,null))) h.update(block.subarray(0,n))
    return h.digest('hex')
  } finally {fs.closeSync(fd)}
}
function resolveEntry(dir,entry) {
  check(typeof entry==='string' && /\.(exe|jar)$/i.test(entry) && entry.length<=1024,'入口须为包内 EXE/JAR')
  const parts=entry.split(/[\\/]/)
  let current=dir
  for (const [i,part] of parts.entries()) {
    check(safePart(part),'入口包含非法路径段')
    current=path.join(current,part)
    regular(current,i!==parts.length-1)
  }
  check(inDir(real(dir),real(current)),'入口超出目录')
  return current
}
function markers(dir) {
  const hit=name=>has(path.join(dir,name))
  const tags=[]
  if (hit('.codex-plugin')) tags.push('native-plugin')
  if (hit('SKILL.md')) tags.push('standalone-skill')
  if (hit('.mcp.json') || hit('mcp.json')) tags.push('mcp')
  if (hit('codlet.json') || hit('codexpp.json')) tags.push('other-host')
  if (hit('closure.exe')) tags.push('closure-review')
  if (hit('managed.json')) tags.push('registered-package-review')
  if (hit('scripts') && stat(path.join(dir,'scripts')).isDirectory() && hit('scripts/injector.mjs')) tags.push('adapter-review')
  if (hit('package.json') || hit('pyproject.toml') || hit('Cargo.toml') || hit('.git')) tags.push('source-review')
  return tags
}
function entryCheck(exe,args) {
  check(Array.isArray(args) && args.length<=64 && args.every(a=>typeof a==='string' && a.length<=2048 && !/[\0\r\n]/.test(a)),'args 不符合管理器格式')
  if (args.some(a=>/(?:api[-_]?key|secret|passwd|password|bearer(?:\s|$)|(?:access[-_]?|auth[-_]?)?token(?:[=:\s]|$))/i.test(a)))
    return 'secret-review'
  if (denyExe(path.basename(exe)) || args.some(a=>/^--(?:remote-debugging-|install|startup|autostart|daemon|register|service)/i.test(a)))
    return 'lifecycle-review'
}
function classify(input) {
  const dir=path.resolve(input)
  if (stat(dir)?.isFile()) {
    regular(dir)
    const name=path.basename(dir)
    const route=/^SKILL\.md$/i.test(name)?'standalone-skill':/^\.?mcp\.json$/i.test(name)?'mcp':
      /\.(zip|rar|7z|tar|gz|tgz|msix|vsix)$/i.test(name)?'archive-review':
      /\.(exe|jar)$/i.test(name) && !denyExe(name)?'prepare-directory':'manual-review'
    return {route,name}
  }
  regular(dir,true)
  const tags=markers(dir)
  if (tags.length) return {route:tags[0],tags}
  const files=fs.readdirSync(dir,{withFileTypes:true})
  const candidates=files.filter(x=>x.isFile() && /\.(exe|jar)$/i.test(x.name)).map(x=>x.name)
  const nested=[]
  for (const item of files.filter(f=>f.isDirectory() && !f.name.startsWith('.')).slice(0,64)) {
    const sub=path.join(dir,item.name)
    const hints=markers(sub)
    if (hints.length) nested.push({folder:item.name,tags:hints})
  }
  if (nested.length) return {route:'multi-component-review',nested}
  const manifest=path.join(dir,'mod.json')
  const spec=has(manifest)?json(manifest):{}
  check(spec && typeof spec==='object' && !Array.isArray(spec),'mod.json 应为对象')
  if (Object.keys(spec).some(k=>!['entry','args','description'].includes(k))) return {route:'manifest-review'}
  const entry=spec.entry===undefined && candidates.length===1?candidates[0]:spec.entry
  if (!entry) return {route:'entry-review',candidates,folders:files.filter(x=>x.isDirectory()).slice(0,32).map(x=>x.name)}
  const exe=resolveEntry(dir,entry)
  const args=spec.args===undefined?[]:spec.args
  const decision=entryCheck(exe,args)
  if (decision) return decision==='secret-review'?{route:decision}:{route:decision,entry}
  return {route:'external-candidate',entry,argCount:args.length,entrySha256:digest(exe)}
}
// Keep the original installation routes and report the deeper host analysis
// separately. Package structure and executable identity answer different questions.
const hostEvidence=new Set(['unsafe-input','usage-files','usage-id','closure.exe','codex-plugin',
  'mcp','skill','host-extension','codlet.json','codexpp.json','host-script','managed-manifest'])
function unsafeEvidence(probe) {
  return probe.incomplete || probe.evidence.some(e=>hostEvidence.has(e))
}
function inspect(input) {
  const {route:probeRoute,...findings}=detect(input)
  const result={probeRoute,...findings}
  if (findings.incomplete) return {...result,route:'review'}
  const flags=new Set(findings.evidence)
  if (flags.has('sensitive-file')) return {...result,route:'secret-review'}
  if (probeRoute==='usage') return {...result,route:'usage-review'}
  if (probeRoute==='closure') return {...result,route:'closure-review'}
  if (probeRoute==='adapter') return {...result,route:flags.has('codlet.json') || flags.has('codexpp.json')?'other-host':'adapter-review'}
  if (unsafeEvidence(findings) && probeRoute==='review') return {...result,route:'multi-component-review'}
  let item
  try {item=classify(input)}
  catch (err) {
    // Keep the probe evidence when a promised entry is absent or invalid.
    // Loader errors must not expose arbitrary JSON, arguments or file contents.
    const warning=err.code?'部分文件无法核实，请复核目录。':'请核对 mod.json 的入口、参数以及实际文件。'
    return {...result,route:'review',warnings:[...findings.warnings,warning]}
  }
  if (probeRoute==='native' && !['native-plugin','standalone-skill','mcp','multi-component-review'].includes(item.route))
    return {...result,route:'multi-component-review'}
  if (probeRoute==='build' && ['entry-review','manual-review'].includes(item.route))
    return {...result,route:'source-review'}
  if (probeRoute==='archive') return {...result,route:'archive-review'}
  if (['external-candidate','prepare-directory'].includes(item.route)) {
    const chosen=findings.declaredEntry || (findings.entries.length===1 && findings.entries[0])
    const target=(item.entry || item.name).replaceAll('\\','/').toLowerCase()
    if (probeRoute!=='standalone' || !chosen || chosen.toLowerCase()!==target)
      return {...result,route:'entry-review'}
  }
  return {...result,...item}
}
function host() {
  check(process.platform==='win32' && +process.versions.node.split('.')[0]>=22,'需要 Windows 和 Node.js 22+')
  const base=path.join(process.env.LOCALAPPDATA,'Codex'), home=path.join(base,'ModManager')
  const root=path.join(base,'Mods'), mgr=path.join(home,'manager.cjs')
  for (const dir of [base,home,root]) regular(dir,true)
  regular(mgr)
  function list() {
    let info
    try {
      const out=execFileSync(process.execPath,[mgr,'list'],{cwd:home,windowsHide:true,encoding:'utf8',
        stdio:['ignore','pipe','pipe'],timeout:90000,maxBuffer:8*1024*1024})
      info=JSON.parse(out.replace(/^\uFEFF/,''))
    } catch {throw Error('管理器 list 失败，请检查已安装版本、Node 和管理器日志。')}
    check(Array.isArray(info.mods) && path.relative(real(root),real(info.root))==='','管理器目录或返回结构不符合预期')
    const {managed,connected,standaloneOnly,realtime,version}=info
    return {root,managed,connected,standaloneOnly,realtime:realtime===true,desktopVersion:version,
      mods:info.mods.map(({id,kind,name,folderName,entry,ready,enabled,state,statusText,detached,error})=>
        ({id,kind,name,folderName,entry,ready,enabled,state,statusText,detached:!!detached,error}))}
  }
  function catalog() {
    const lib=path.join(home,'lib')
    regular(lib,true)
    for (const name of ['catalog','runtime','control','usage-identity']) regular(path.join(lib,name+'.cjs'))
    const api=require(path.join(lib,'catalog.cjs'))
    check(['scan','key','treeHash'].every(k=>typeof api[k]==='function'),'管理器的目录接口已变化，请按实际版本复核')
    return api
  }
  return {root,home,list,catalog}
}
function validateTree(dir,depth=0) {
  check(depth<50,'目录嵌套过深')
  for (const child of fs.readdirSync(dir,{withFileTypes:true})) {
    check(safePart(child.name) && !child.isSymbolicLink(),'不接受链接或非法文件名')
    const file=path.join(dir,child.name)
    check(!/^(?:\.git|\.env(?:\..+)?|id_rsa|id_ed25519|auth\.json|credentials\.json|SKILL\.md|\.codex-plugin|\.?mcp\.json|closure\.exe|codlet\.json|codexpp\.json|managed\.json)$/i.test(child.name),
      '含其他宿主组件、开发文件或可能的凭据，先分离和复核 '+child.name)
    const s=regular(file,child.isDirectory())
    if (child.isDirectory()) validateTree(file,depth+1)
    else check(s.nlink===1,'请准备独立文件副本')
  }
}
function duplicates(info,dir,output) {
  const name=path.basename(dir)
  const matches=[]
  for (const m of info.mods) {
    const reasons=[]
    if ([m.name,m.folderName].some(x=>x?.toLowerCase()===name.toLowerCase())) reasons.push('same-name')
    if (!m.detached && ['exe','jar'].includes(m.kind) && m.entry && safePart(m.folderName)) {
      const parent=path.join(info.root,m.folderName)
      try {
        const folder=stat(parent)?.isDirectory()?parent:info.root
        if (digest(resolveEntry(folder,m.entry))===output.entrySha256) reasons.push('same-binary')
      } catch {reasons.push('existing-entry-unchecked')}
    }
    if (reasons.length) matches.push({id:m.id,name:m.name,reasons})
  }
  return matches
}
function plan(h,source) {
  const dir=path.resolve(source)
  regular(dir,true)
  const target=path.basename(dir)
  check(safePart(target) && !target.startsWith('.'),'请使用普通顶层目录名')
  check(!inDir(real(path.dirname(h.root)),real(dir)) && !inDir(real(dir),real(h.root)),'请在管理器数据目录之外准备独立副本')
  const output=inspect(dir)
  check(output.route==='external-candidate' && output.probeRoute==='standalone' && !unsafeEvidence(output),'先按 inspect 结果处理类型 '+output.route)
  const parent=path.dirname(dir)
  regular(parent,true)
  check(fs.readdirSync(parent).length===1,'请把一个待发布插件目录单独放在空的临时父目录中')
  validateTree(dir)
  const cat=h.catalog()
  const [entry]=cat.scan(parent,{version:1,mods:{}})
  check(entry?.ready && ['exe','jar'].includes(entry.kind) && entry.entry===output.entry,'本机 catalog 未认可该普通入口')
  const info=h.list()
  const conflicts=duplicates(info,dir,output)
  const destination=path.join(h.root,target)
  const tree=cat.treeHash(dir)
  const review=createHash('sha256').update(JSON.stringify([target,tree,entry.digest])).digest('hex')
  return {...output,kind:entry.kind,destination,conflicts,review,canPublish:!has(destination) && !conflicts.length}
}
// Keep Unicode directory names intact on Windows Node 22 and never merge a tree.
function copyNewDirectory(from,to,depth=0) {
  check(depth<50,'目录嵌套过深')
  regular(from,true)
  fs.mkdirSync(to)
  for (const child of fs.readdirSync(from,{withFileTypes:true})) {
    check(safePart(child.name) && !child.isSymbolicLink(),'源目录包含链接或非法路径')
    const src=path.join(from,child.name), dest=path.join(to,child.name)
    if (child.isDirectory()) copyNewDirectory(src,dest,depth+1)
    else {
      check(regular(src).nlink===1,'源文件有硬链接')
      fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL)
    }
  }
}
function publish(h,source,token) {
  const dir=path.resolve(source)
  const checked=plan(h,dir)
  check(checked.canPublish && token===checked.review,'存在冲突或目录已变化，请重新生成计划')
  const cat=h.catalog()
  const root=real(h.root), dest=checked.destination
  const hidden=fs.mkdtempSync(path.join(root,'.prepare-plugin-'))
  const copy=path.join(hidden,path.basename(dest))
  let moved=false
  try {
    copyNewDirectory(dir,copy)
    regular(copy,true)
    validateTree(copy)
    const [row]=cat.scan(hidden,{version:1,mods:{}})
    check(row?.ready && row.kind===checked.kind,'暂存副本入口未通过检查')
    const fingerprint=createHash('sha256').update(JSON.stringify([path.basename(dest),cat.treeHash(copy),row.digest])).digest('hex')
    check(fingerprint===token,'暂存内容已改变')
    const id=cat.key(copy)
    const fresh=h.list()
    check(!has(dest) && !fresh.mods.some(m=>m.id===id) && !duplicates(fresh,dir,checked).length,'发现并发变更，暂停发布')
    check(path.relative(real(hidden),real(copy))===path.basename(dest) &&
      path.relative(root,real(path.dirname(dest)))==='' && inDir(root,real(hidden)),'目标边界已变化')
    fs.renameSync(copy,dest)
    moved=true
    const result=h.list().mods.find(m=>m.id===id)
    check(result?.ready && result.kind===checked.kind && !result.enabled && result.entry===row.entry &&
      result.state==='disabled' && !result.error,'发布后状态异常，请复核管理器列表，勿重复安装')
    return {installed:true,destination:dest,mod:result}
  } catch (err) {
    const hint=moved?'已写入，请检查 '+dest:'保留待检查的隐藏暂存目录 '+hidden
    throw Error(err.message+'。'+hint)
  } finally {if (moved) {try {fs.rmdirSync(hidden)} catch {}}}
}
function main([cmd,...args]) {
  if (cmd==='configure') return require('./configure.cjs').configure(host(),args,{
    safePart,regular,resolveEntry,digest,entryCheck,unsafeEvidence,duplicates
  })
  const [input,token,...extra]=args
  if (!extra.length && cmd==='status' && !input) return host().list()
  if (!extra.length && cmd==='inspect' && input && !token) return inspect(input)
  if (!extra.length && cmd==='plan' && input && !token) return plan(host(),input)
  if (!extra.length && cmd==='publish' && input && /^[a-f0-9]{64}$/.test(token)) return publish(host(),input,token)
  throw Error('用法：node plugin.cjs status | inspect <路径> | plan <暂存插件目录> | publish <暂存插件目录> <review> | configure --id <ID> [--entry 相对路径] [--args-json 数组|--args-file 文件] [--description 说明] [--review 摘要] [--apply]')
}
if (require.main===module) {
  try {console.log(JSON.stringify(main(process.argv.slice(2)),null,2))}
  catch(e) {console.error(e.message);process.exitCode=1}
}
module.exports={inspect,host,plan,publish}
