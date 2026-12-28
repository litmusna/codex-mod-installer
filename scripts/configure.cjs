'use strict'
// A change to mod.json is scoped to one existing directory. All switch changes
// stay with the installed manager. Preview output never contains argument values.
const fs = require('node:fs')
const path = require('node:path')
const {createHash,randomUUID} = require('node:crypto')
const {parseArgs,isDeepStrictEqual:equal} = require('node:util')
const {detect} = require('./detect.cjs')
const own = Object.hasOwn
const check = (ok,msg) => {if (!ok) throw Error(msg)}
const stat = file => fs.lstatSync(file,{throwIfNoEntry:false})
const real = fs.realpathSync.native

function options(argv) {
  const edits = ['entry','description','args-json','args-file']
  const fields = ['id',...edits,'review']
  const spec = Object.fromEntries(fields.map(k=>[k,{type:'string'}]))
  let values,tokens
  try {
    ({values,tokens}=parseArgs({args:argv,options:{...spec,apply:{type:'boolean'}},tokens:true,strict:true}))
  } catch {throw Error('configure 参数有误。使用 --id 及 --entry、--args-json、--args-file 或 --description。')}
  const names=tokens.filter(t=>t.kind==='option').map(t=>t.name)
  check(new Set(names).size===names.length,'请勿重复传入同一个选项')
  check(/^[a-z0-9-]+$/i.test(values.id||'') && !values.id.startsWith('invalid-'),'请按清单指定唯一 --id')
  check(edits.some(k=>own(values,k)),'未指定配置字段')
  check(!own(values,'args-json') || !own(values,'args-file'),'参数数组只能选一种输入方式')
  if (own(values,'review')) check(/^[0-9a-f]{64}$/.test(values.review),'预览校验值格式错误')
  return values
}
function readBytes(file,regular) {
  const s=regular(file)
  check(s.nlink===1 && s.size<=65536,'拒绝硬链接或超过 64 KiB 的清单/参数文件')
  return fs.readFileSync(file)
}
function parse(raw) {
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))}
  catch {throw Error('请检查 mod.json 或参数数组是否为有效的 UTF-8 JSON')}
}
function manifest(file,regular) {
  return stat(file) ? readBytes(file,regular) : null
}
function selected(info,id) {
  const rows=info.mods.filter(m=>m.id===id)
  check(rows.length===1,'插件不存在或 ID 不唯一，请刷新清单')
  const row=rows[0]
  check(!row.detached && ['exe','jar','unknown'].includes(row.kind),'只能配置未移出目录的普通插件')
  check(!['loading','running','stopping'].includes(row.state),'请先用管理器停用并确认进程已退出')
  return row
}
function backupDir(home,regular) {
  const root=path.join(home,'backup')
  if (!stat(root)) fs.mkdirSync(root)
  regular(root,true)
  check(path.dirname(real(root))===real(home),'备份路径已变化')
  return fs.mkdtempSync(path.join(root,'plugin-config-'))
}
function configure(h,argv,utils) {
  const {safePart,regular,resolveEntry,digest,entryCheck,unsafeEvidence,duplicates}=utils
  const o=options(argv)
  const before=h.list()
  const row=selected(before,o.id)
  const cat=h.catalog()
  check(typeof cat.save==='function','当前管理器缺少清单保存接口')
  check(safePart(row.folderName) && !row.folderName.startsWith('.'),'无效的插件目录名称')
  const dir=path.join(h.root,row.folderName)
  const file=path.join(dir,'mod.json')
  function assertOwner() {
    regular(h.root,true)
    regular(dir,true)
    check(path.relative(real(h.root),real(dir))===row.folderName && cat.key(dir)===row.id,
      '目标必须是原 ID 对应的独立目录，不能配置散放文件或已替换目录')
  }
  assertOwner()
  const probe=detect(dir)
  check(!unsafeEvidence(probe),'检测到专用组件、宿主声明或不可核验的输入，请复核插件类型')
  const original=manifest(file,regular)
  const previous=original===null ? {} : parse(original)
  check(previous && typeof previous==='object' && !Array.isArray(previous),'mod.json 必须是对象')
  const next={...previous}
  for (const key of ['entry','description']) if (own(o,key)) next[key]=o[key]
  if (own(o,'args-json')) next.args=parse(Buffer.from(o['args-json'],'utf8'))
  if (own(o,'args-file')) {
    const input=path.resolve(o['args-file'])
    const root=path.parse(input).root
    check(!root.startsWith('\\\\') && !input.slice(root.length).includes(':'),'参数文件必须是本机普通文件')
    for (let parent=path.dirname(input); parent!==root; parent=path.dirname(parent)) regular(parent,true)
    next.args=parse(readBytes(input,regular))
  }
  const changes=['entry','args','description'].filter(k=>!equal(next[k],previous[k]))
  let entry=next.entry
  if (entry===undefined) {
    const files=fs.readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile() && /\.(exe|jar)$/i.test(f.name))
    check(files.length===1,'请用 --entry 指定唯一的工作入口')
    entry=files[0].name
  }
  const program=resolveEntry(dir,entry)
  const candidates=[...probe.entries,...(probe.auxiliaryEntries||[])]
  check(candidates.some(name=>name.toLowerCase()===entry.replaceAll('\\','/').toLowerCase()),
    '探测器未确认该入口，不能将安装器、运行库或更新器作为工作程序')
  const args=next.args===undefined?[]:next.args
  const reviewType=entryCheck(program,args)
  check(!reviewType,'请先复核入口或参数，禁止凭据、自启、服务或安装器参数')
  check(regular(program).nlink===1,'请核对入口文件的硬链接')
  const body=Buffer.from(JSON.stringify(next,null,2)+'\n')
  check(body.length<=65536,'mod.json 超过 64 KiB')
  const affectsLaunch=entry!==row.entry || !equal(args,previous.args===undefined?[]:previous.args)
  // An invalid or replaced entry may mask a previously saved ON choice.
  // Do not let fixing its manifest silently restore that choice.
  function savedOn(current) {
    if (current.enabled || (current.ready && !current.error)) return !!current.enabled
    const settings=path.join(h.home,'state','settings.json')
    regular(path.dirname(settings),true)
    regular(settings)
    return !!cat.read(settings).mods?.[current.id]?.enabled
  }
  const wasOn=savedOn(row)
  const kind=path.extname(program).slice(1).toLowerCase()
  const key=digest(program)
  const review=createHash('sha256').update(JSON.stringify([row.id,row.folderName,row.enabled,wasOn,
    entry,key,original?.toString('base64')??null,body.toString('base64')])).digest('hex')
  // A new entry may already be controlled under a different plugin ID.
  // Do not reclassify existing duplicates for a description-only edit.
  const checkEntry=info=>entry===row.entry ? [] : duplicates(
    {...info,mods:info.mods.filter(m=>m.id!==row.id)},dir,{entrySha256:key})
  const plan={conflicts:checkEntry(before),action:'configure',applied:false,id:row.id,target:dir,entry,kind,changes,argCount:args.length,
    requiresDisable:wasOn && (affectsLaunch || !row.enabled),review}
  check(!own(o,'review') || o.review===review,'预览后配置、入口、目标或开关已改变，请重新核对')
  if (!o.apply || !changes.length) return plan
  check(!plan.conflicts.length,'新入口与已有插件冲突，请先核对预览中的 conflicts')
  check(!plan.requiresDisable,'更改启动方式前请先通过管理器停用并重新预览')
  const ensureUnchanged=()=>{
    const live=h.list()
    const current=selected(live,o.id)
    check(!checkEntry(live).length,'复查发现新的入口冲突')
    assertOwner()
    check(current.folderName===row.folderName && current.kind===row.kind && current.entry===row.entry &&
      current.enabled===row.enabled && savedOn(current)===wasOn &&
      equal(manifest(file,regular),original) && digest(resolveEntry(dir,entry))===key,
      '目标、入口、开关或清单已变化，已取消写入')
  }
  ensureUnchanged()
  let backup=null
  if (original!==null) {
    backup=path.join(backupDir(h.home,regular),'mod.json')
    fs.writeFileSync(backup,original,{flag:'wx'})
    check(readBytes(backup,regular).equals(original),'未能核验备份，已取消写入')
  }
  ensureUnchanged()
  cat.save(file,next)
  try {
    const mod=selected(h.list(),o.id)
    assertOwner()
    check(mod.ready && !mod.error && mod.kind===kind && mod.folderName===row.folderName &&
      mod.entry===entry && mod.enabled===row.enabled && digest(resolveEntry(dir,entry))===key &&
      equal(parse(readBytes(file,regular)),next),'复扫或回读不符合计划')
    return {...plan,applied:true,backup,mod}
  } catch (error) {
    // Restore only the exact output of this write. Keep concurrent edits intact.
    let restored=false
    try {
      assertOwner()
      if (original===null) {
        const failed=path.join(backupDir(h.home,regular),'failed-mod.json')
        if (readBytes(file,regular).equals(body)) {
          fs.renameSync(file,failed)
          restored=!stat(file)
        }
      } else {
        const tmp=path.join(dir,'.restore-'+randomUUID()+'.tmp')
        fs.writeFileSync(tmp,original,{flag:'wx'})
        try {
          assertOwner()
          if (readBytes(file,regular).equals(body)) {
            fs.renameSync(tmp,file)
            restored=readBytes(file,regular).equals(original)
          }
        } finally {if (stat(tmp) && readBytes(tmp,regular).equals(original)) fs.unlinkSync(tmp)}
      }
    } catch { /* Preserve the original validation error and backup location. */ }
    throw Error(error.message+'。'+(restored?'已还原原配置':'文件另有变化或无法安全回退，请人工复核')+
      (backup?'。备份 '+backup:''))
  }
}
module.exports={configure}
