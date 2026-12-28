'use strict'
// Read-only evidence. Never import an extension, run a build, or return manifest values.
const fs = require('node:fs')
const path = require('node:path')

const skip = new Set(['.git', '.venv', 'node_modules', '__pycache__'])
const archive = /\.(?:zip|7z|rar|tar(?:\.(?:gz|xz|bz2|zst))?|gz|tgz|vsix|nupkg|msix)$/i
const auxiliary = /(?:^|[-_. ])(?:setup|install(?:er)?|unins(?:tall(?:er)?)?\d*|updat(?:e|er)|bootstrapper|squirrel|crashpad_handler)(?:[-_. \d]|$)|(?:installer|uninstaller|setup|updater)\.(?:exe|jar)$|安装包|卸载|更新器/i
const runtime = /^(?:javaw?|node|pythonw?\d*|electron|wscript|cscript|pwsh|powershell|cmd|mshta|rundll32)\.exe$/i
const helper = /(?:helper|launcher)\.(?:exe|jar)$|(?:^|[-_. ])(?:helper|launcher)(?:[-_. \d]|$)/i
const metadata = new Set(['package.json','mod.json','managed.json','.mcp.json','mcp.json','manifest.json'])
const sourceManifests = new Map([
  ['pyproject.toml','python-project'], ['cargo.toml','rust-project'], ['go.mod','go-project'],
  ['pom.xml','java-project'], ['build.gradle','java-project'], ['build.gradle.kts','java-project']
])
const usageId = /^(?:(?:github\.com\/)?jiayang-buaa\/)?codex-desktop-usage-monitor-windows$|^codex-usage-monitor$/i
const identifiesUsage = value => typeof value === 'string' &&
  usageId.test(value.trim().replace(/^(?:git\+)?https?:\/\//i,'').replace(/\/$/,'').replace(/\.git$/i,''))

function detect(source) {
  if (typeof source !== 'string' || !source.trim() || /^(?:[\\/]{2}|[a-z]+:\/\/)/i.test(source))
    throw Error('请指定本地文件或目录。')
  const base = path.resolve(source)
  let cursor = path.parse(base).root
  if (cursor.startsWith('\\\\') || base.slice(cursor.length).includes(':')) throw Error('仅支持本地普通路径。')
  for (const part of base.slice(cursor.length).split(path.sep)) {
    cursor = path.join(cursor,part)
    if (fs.lstatSync(cursor).isSymbolicLink()) throw Error('请指定不含链接的本地路径。')
  }
  const evidence = new Set(), warnings = new Set(), files = new Set()
  const entries = [], auxiliaryEntries = []
  let count = 0, incomplete = false, selected
  function limit(reason, unsafe = false) {
    incomplete = true
    if (unsafe) evidence.add('unsafe-input')
    warnings.add(reason)
  }
  function manifest(file,name,key,stat) {
    if (stat.size > 65536) return limit('已跳过超过 64 KiB 的清单。',true)
    let data
    try { data = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')) }
    catch { return limit('清单不可读或 JSON 格式有误。',true) }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return limit('清单必须是 JSON 对象。',true)
    if (name === '.mcp.json' || name === 'mcp.json') {
      for (const server of Object.values(data.mcpServers || data.servers || {})) {
        if (server?.command || server?.type === 'stdio') evidence.add('mcp-stdio')
        if (server?.url || ['http','sse','streamable-http','streamableHttp'].includes(server?.type)) evidence.add('mcp-remote')
      }
      return
    }
    if ([data.pluginId,data.id,data.source,data.repository?.url,data.repository,
      name === 'package.json' && data.name].some(identifiesUsage)) evidence.add('usage-id')
    if (data.engines?.vscode || data.manifest_version || data.content_scripts) evidence.add('host-extension')
    if (name === 'package.json') {
      evidence.add('node-project')
      if (data.scripts?.build || Object.keys(data.scripts || {}).some(k=>k.startsWith('build:'))) evidence.add('build-script')
      if (data.bin || data.scripts?.worker || data.scripts?.start) evidence.add('command-candidate')
    }
    if (key === 'mod.json' && Object.hasOwn(data,'entry')) {
      if (typeof data.entry !== 'string' || !/\.(exe|jar)$/i.test(data.entry) ||
          data.entry.length > 1024 || data.entry.split(/[\\/]/).some(s=>!s || /[<>:"|?*\x00-\x1f]|[. ]$/.test(s)))
        return limit('入口必须是目录内的相对程序路径。',true)
      selected = data.entry.replaceAll('\\','/').toLowerCase()
    }
  }
  function visit(file,relative,depth) {
    const item = fs.lstatSync(file)
    if (item.isSymbolicLink()) return limit('已跳过链接。',true)
    const name = path.basename(file).toLowerCase()
    if (name === '.codex-plugin') evidence.add('codex-plugin')
    if (item.isDirectory()) {
      if (depth && skip.has(name)) {
        if (name === '.git') evidence.add('repository')
        return
      }
      // Avoid reading the mutable WebView profile from a Closure install.
      if (depth === 1 && name === 'runtime' &&
          fs.lstatSync(path.join(base,'closure.exe'),{throwIfNoEntry:false})?.isFile() &&
          fs.lstatSync(path.join(base,'theme'),{throwIfNoEntry:false})?.isDirectory()) {
        evidence.add('closure-runtime')
        return
      }
      if (depth >= 5) return limit('目录过深，请改查具体的发布目录。')
      const dir = fs.opendirSync(file)
      try {
        let child
        while (count <= 2000 && (child = dir.readSync())) {
          if (++count > 2000) return limit('目录项超过 2000，请改查具体的发布目录。')
          visit(path.join(file,child.name), relative ? relative+'/'+child.name : child.name, depth+1)
        }
      } finally { dir.closeSync() }
      return
    }
    if (!item.isFile() || item.nlink !== 1) return limit('已跳过非常规文件或硬链接。',true)
    if (/^(?:\.env(?:\..*)?|auth\.json|credentials\.json|id_rsa|id_ed25519)$/.test(name)) {
      evidence.add('sensitive-file')
      warnings.add('发现可能的凭据文件，不要随发行包复制。')
      return
    }
    const key = relative.toLowerCase()
    files.add(key)
    if (name === 'skill.md') evidence.add('skill')
    if (name === '.mcp.json' || name === 'mcp.json') evidence.add('mcp')
    if (name === 'managed.json') evidence.add('managed-manifest')
    if (name === 'codlet.json' || name === 'codexpp.json') evidence.add(name)
    if (name === 'closure.exe') evidence.add('closure.exe')
    else if (/\.(exe|jar)$/.test(name)) {
      if (auxiliary.test(name) || runtime.test(name)) evidence.add('auxiliary')
      else if (entries.length + auxiliaryEntries.length >= 32) limit('候选程序超过 32 个，请改查具体的发布目录。')
      else if (helper.test(name)) {
        evidence.add('auxiliary')
        auxiliaryEntries.push(relative)
      } else entries.push(relative)
    } else if (archive.test(name)) evidence.add('archive')
    else if (sourceManifests.has(name)) {
      evidence.add('source')
      evidence.add(sourceManifests.get(name))
    } else if (/\.(?:[cm]?[jt]sx?|py|ps1|cmd|bat|sh|go|rs|java|kt|cs|csproj|cpp|c|cc|vcxproj)$/.test(name)) {
      evidence.add('source')
      if (/^(?:worker|server|daemon)\./.test(name)) evidence.add('worker-candidate')
      if (/^(?:attach|injector|renderer-payload)\.|\.user\.js$/.test(name)) evidence.add('host-script')
    }
    if (metadata.has(name)) manifest(file,name,key,item)
  }
  try { visit(base,fs.lstatSync(base).isDirectory()?'':path.basename(base),0) }
  catch (err) {
    if (!err.code) throw err
    limit('部分文件无法访问或扫描期间发生变化，请复核目录。',true)
  }
  for (const file of files) {
    if (!/(^|\/)scripts\/injector\.mjs$/.test(file)) continue
    const root = file.slice(0,-'scripts/injector.mjs'.length)
    if (files.has(root+'scripts/usage-client.mjs') || files.has(root+'assets/usage-inject.js')) evidence.add('usage-files')
  }
  entries.sort()
  auxiliaryEntries.sort()
  const has = (...keys) => keys.some(k=>evidence.has(k))
  const routes = []
  if (has('usage-id','usage-files')) routes.push('usage')
  if (has('closure.exe')) routes.push('closure')
  if (has('mcp','codex-plugin','skill')) routes.push('native')
  if (has('codlet.json','codexpp.json','host-extension') || (has('host-script') && !routes.length)) routes.push('adapter')
  const explicit = [...entries,...auxiliaryEntries].find(e=>e.toLowerCase()===selected)
  if (explicit) evidence.add('declared-entry')
  if (auxiliaryEntries.length) warnings.add('核实辅助程序是否为可持续跟踪的前台工作进程。')
  let route='review'
  if (routes.length>1) warnings.add('包中有多个宿主标记，请按组件分别核对。')
  else if (routes.length) route=routes[0]
  else if (has('managed-manifest')) warnings.add('发现既有管理记录，请核实原宿主及登记。')
  else if (selected!==undefined && !explicit) warnings.add('清单入口与候选程序不符。')
  else if (explicit || entries.length===1) route='standalone'
  else if (entries.length>1) warnings.add('候选程序有多个，请核对实际工作入口。')
  else if (has('node-project','source')) route='build'
  else if (has('archive')) route='archive'
  if (routes.length && (entries.length || auxiliaryEntries.length)) warnings.add('先核对宿主所需组件，只拆出能独立启停的程序。')
  return {route:incomplete?'review':route,evidence:[...evidence].sort(),entries,
    ...(auxiliaryEntries.length?{auxiliaryEntries}:{}), ...(explicit?{declaredEntry:explicit}:{}),
    warnings:[...warnings],incomplete}
}

module.exports = {detect}
