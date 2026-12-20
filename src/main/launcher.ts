import { spawn } from 'child_process'
import path from 'path'
import fs from 'fs'
import os from 'os'
import log from 'electron-log'
import { getOfflineProfile } from './auth'
import { findJavaExec, MC_DIR } from './downloader'
import { resolveJavaArgs } from './java-args'
import type { LaunchOptions, VersionJson } from '../../types'

// Un arrêt de Java dans ce délai est considéré comme un échec de démarrage
const STARTUP_WINDOW_MS = 5000
const MAX_STARTUP_OUTPUT = 4000

export async function launchMinecraft(
  opts: LaunchOptions,
  onRunningChange: (running: boolean) => void
): Promise<void> {
  const { username, version, ram, profile, id, serveur } = opts
  const currentProfile = profile ?? getOfflineProfile(username)

  const versionJsonPath = path.join(MC_DIR, 'versions', version, `${version}.json`)
  const versionJson: VersionJson = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'))

  // Classpath : toutes les libs + JAR client
  const libPaths = versionJson.libraries
    .filter((l) => l.downloads?.artifact)
    .map((l) => path.join(MC_DIR, 'libraries', l.downloads!.artifact!.path))

  let mainClass = versionJson.mainClass

  if (opts.modloader === 'fabric') {
    const fabricJsonPath = path.join(MC_DIR, 'versions', `fabric-${version}-${opts.modloaderVersion}`, 'fabric.json')
    const fabricProfile = JSON.parse(fs.readFileSync(fabricJsonPath, 'utf8'))
    mainClass = fabricProfile.mainClass

    const fabricLibs = fabricProfile.libraries
      .map((l: { name: string }) => {
        const [group, artifact, ver] = l.name.split(':')
        const groupPath = group.replace(/\./g, '/')
        return path.join(MC_DIR, 'libraries', `${groupPath}/${artifact}/${ver}/${artifact}-${ver}.jar`)
      })

    libPaths.unshift(...fabricLibs)
  }

  const jarPath = path.join(MC_DIR, 'versions', version, `${version}.jar`)
  const sep = os.platform() === 'win32' ? ';' : ':'
  const classpath = [...libPaths, jarPath].join(sep)

  const gameDir = path.join(MC_DIR, 'instances', id, 'game')
  const nativesDir = path.join(MC_DIR, 'versions', version, 'natives')
  fs.mkdirSync(gameDir, { recursive: true })
  fs.mkdirSync(nativesDir, { recursive: true })

  const { memoryArgs, instanceArgs } = resolveJavaArgs(opts.javaArgs ?? '', ram, opts.ramModified ?? false)

  const args: string[] = [
    ...(process.platform === 'darwin' ? ['-XstartOnFirstThread'] : []),
    ...memoryArgs,
    `-Djava.library.path=${nativesDir}`,
    '-cp', classpath,
    ...instanceArgs,
    mainClass,
    '--username', currentProfile.username,
    '--uuid', currentProfile.uuid,
    '--accessToken', currentProfile.accessToken,
    '--userType', currentProfile.userType,
    '--version', version,
    '--gameDir', gameDir,
    '--assetsDir', path.join(MC_DIR, 'assets'),
    '--assetIndex', versionJson.assetIndex.id,
    ...(serveur ? ['--server', serveur.ip, '--port', serveur.port.toString()] : []),
  ]

  generateServersDat(gameDir, { name: "Minecraft server", ip: serveur?.ip ?? "" })

  const javaDir = path.join(MC_DIR, 'java', '25')
  const javaExec = findJavaExec(javaDir)

  console.log('[launcher] java path:', javaExec)
  console.log('[launcher] java exists:', fs.existsSync(javaExec))



  // Ressources packs
  const resourcepacksDir = path.join(gameDir, 'resourcepacks')
  fs.mkdirSync(resourcepacksDir, { recursive: true })

  const packs = fs.existsSync(resourcepacksDir)
    ? fs.readdirSync(resourcepacksDir)
      .filter(f => {
        if (f.startsWith('.')) return false

        const fullPath = path.join(resourcepacksDir, f)
        return fs.statSync(fullPath).isDirectory() || f.endsWith('.zip') || f.endsWith('.jar')
      })
      .map(f => `"file/${f}"`)
    : []

  const modsDir = path.join(gameDir, 'mods')
  const mods = fs.existsSync(modsDir) ? fs.readdirSync(modsDir) : []

  const builtinPacks: string[] = []
  if (mods.some(m => m.includes('continuity'))) builtinPacks.push('"continuity:default"', '"continuity:connected_glass"', '"continuity:glass_pane_culling_fix"')
  if (mods.some(m => m.includes('sodium'))) builtinPacks.push('"sodium:default"')

  const allPacks = [...builtinPacks, ...packs]

  const optionsPath = path.join(gameDir, 'options.txt')
  let options = fs.existsSync(optionsPath) ? fs.readFileSync(optionsPath, 'utf8') : ''

  const existingMatch = options.match(/resourcePacks:\[([^\]]*)\]/)
  const existingPacks: string[] = existingMatch
    ? existingMatch[1].split(',').map(s => s.trim()).filter(Boolean)
    : []

  const mergedPacks = [...new Set([...existingPacks, ...allPacks])]
  const packsStr = `resourcePacks:[${mergedPacks.join(',')}]`

  if (options.includes('resourcePacks:')) {
    options = options.replace(/resourcePacks:\[([^\]]*)\]/, packsStr)
  } else {
    options += `\n${packsStr}`
  }

  fs.writeFileSync(optionsPath, options)

  const java = spawn(javaExec, args, { detached: true, stdio: 'pipe' })

  java.stdout?.on('data', (d: Buffer) => console.log('[MC]', d.toString().trim()))
  java.stderr?.on('data', (d: Buffer) => console.error('[MC]', d.toString().trim()))

  let startupOutput = ''
  const collectOutput = (d: Buffer) => {
    if (startupOutput.length < MAX_STARTUP_OUTPUT) startupOutput += d.toString()
  }
  java.stdout?.on('data', collectOutput)
  java.stderr?.on('data', collectOutput)

  let started = false
  java.once('spawn', () => {
    started = true
    onRunningChange(true)
  })
  java.once('close', (code: number | null) => {
    console.log(`[MC] exited (code ${code})`)
    if (started) onRunningChange(false)
  })

  await new Promise<void>((resolve, reject) => {
    java.once('spawn', resolve)
    java.once('error', reject)
  })

  await new Promise<void>((resolve, reject) => {
    const onEarlyClose = (code: number | null) => {
      clearTimeout(timer)
      const output = startupOutput.split(currentProfile.accessToken).join('***').trim()
      const message = `Java s'est arrêté au démarrage (code ${code})\n${output}`
      log.error('[MC]', message)
      reject(new Error(message))
    }

    const timer = setTimeout(() => {
      java.off('close', onEarlyClose)
      java.stdout?.off('data', collectOutput)
      java.stderr?.off('data', collectOutput)
      resolve()
    }, STARTUP_WINDOW_MS)

    java.once('close', onEarlyClose)
  })
}

function generateServersDat(gameDir: string, server: { name: string, ip: string }): void {
  function writeString(str: string): Buffer {
    const strBuf = Buffer.from(str, 'utf8')
    const len = Buffer.alloc(2)
    len.writeUInt16BE(strBuf.length)
    return Buffer.concat([len, strBuf])
  }

  function writeEntry(name: string, ip: string): Buffer {
    const parts: Buffer[] = []
    // hidden: byte tag (1) named "hidden" = 0
    parts.push(Buffer.from([0x01])) // TAG_Byte
    parts.push(writeString('hidden'))
    parts.push(Buffer.from([0x00]))
    // ip
    parts.push(Buffer.from([0x08])) // TAG_String
    parts.push(writeString('ip'))
    parts.push(writeString(ip))
    // name
    parts.push(Buffer.from([0x08])) // TAG_String
    parts.push(writeString('name'))
    parts.push(writeString(name))
    // end tag
    parts.push(Buffer.from([0x00]))
    return Buffer.concat(parts)
  }

  const entry = writeEntry(server.name, server.ip)

  // TAG_Compound root ""
  // TAG_List "servers" of TAG_Compound, count=1
  const parts: Buffer[] = []
  parts.push(Buffer.from([0x0a])) // TAG_Compound root
  parts.push(writeString(''))     // root name ""
  parts.push(Buffer.from([0x09])) // TAG_List
  parts.push(writeString('servers'))
  parts.push(Buffer.from([0x0a])) // list type: TAG_Compound
  const count = Buffer.alloc(4)
  count.writeInt32BE(1)
  parts.push(count)
  parts.push(entry)
  parts.push(Buffer.from([0x00])) // end root compound

  fs.writeFileSync(path.join(gameDir, 'servers.dat'), Buffer.concat(parts))
}