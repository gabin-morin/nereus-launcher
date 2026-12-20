import React, { useEffect, useState } from 'react'
import BGImage from "./assets/images/background.jpg"
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'
import { Loader2 } from 'lucide-react'
import { Progress } from './components/ui/progress'
import { OfflineProfile } from '../../types'
import Minimize from "./assets/icons/minimize.svg"
import Fullscreen from "./assets/icons/fullscreen.svg"
import Close from "./assets/icons/close.svg"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './components/ui/dialog'

const API_ORIGIN = 'https://nereus.gabin-morin.com'

type LauncherServer = {
  id: string
  ip: string
  port: number
}

type ApiInstance = {
  id: string
  name: string
  minecraftVersion: string
  loader: string
  loaderVersion: string | null
  javaArgs?: string
  thumbnailUrl: string | null
  servers: LauncherServer[]
}

type LauncherInstance = {
  id: string
  label: string
  version: string
  modloader: string
  modloaderVersion: string | null
  javaArgs: string
  thumbnailUrl: string | null
  servers: LauncherServer[]
}


export default function App() {
  const [username, setUsername] = useState('')
  const [ram, setRam] = useState(4)
  const [ramModified, setRamModified] = useState(false)
  const [status, setStatus] = useState('')
  const [percent, setPercent] = useState(0)
  const [loading, setLoading] = useState(false)
  const [instanceLaunched, setInstanceLaunched] = useState(false)
  const [relaunchDialogOpen, setRelaunchDialogOpen] = useState(false)
  const [loadingProfile, setLoadingProfile] = useState(false)

  const [updateStatus, setUpdateStatus] = useState<'idle' | 'available' | 'downloading' | 'downloaded'>('idle')
  const [updatePercent, setUpdatePercent] = useState(0)
  const [updateVersion, setUpdateVersion] = useState('')

  const [selectedInstance, setSelectedInstance] = useState<LauncherInstance>()

  const [page, setPage] = useState("load")
  const [profile, setProfile] = useState<OfflineProfile | null>(null)
  const [instances, setInstances] = useState<LauncherInstance[]>([])

  const fetchInstances = async () => {
    try {
      const res = await fetch(`${API_ORIGIN}/api/instances`, {
        cache: "no-store",
      });

      if (!res.ok) {
        throw new Error("Impossible de récupérer les instances")
      }

      const data = await res.json() as { instances: ApiInstance[] }

      if (!Array.isArray(data.instances)) {
        throw new Error("Réponse invalide de l’API des instances")
      }

      const formattedInstances: LauncherInstance[] = data.instances.map((instance) => ({
        id: instance.id,
        label: instance.name,
        version: instance.minecraftVersion,
        modloader: instance.loader.toLowerCase(),
        modloaderVersion: instance.loaderVersion,
        javaArgs: instance.javaArgs ?? "",
        thumbnailUrl: instance.thumbnailUrl
          ? new URL(instance.thumbnailUrl, API_ORIGIN).toString()
          : null,
        servers: instance.servers ?? [],
      }))

      setInstances(formattedInstances)
      setSelectedInstance(formattedInstances[0])
    } catch (error) {
      console.error("Erreur de récupération des instances :", error)
      setInstances([])
      setSelectedInstance(undefined)
    }
  }

  useEffect(() => {
    fetchInstances();
    window.launcher.autoLogin().then(profile => {
      if (profile) {
        console.log("Auto-login réussi :", profile)
        setProfile(profile)
        setPage("home")
      }
      else setPage("login")
    })
    window.launcher.loadOfflineAuth().then(username => {
      if (username) {
        console.log("Pseudo hors ligne trouvé :", username)
        setUsername(username.username)
        setPage("home")
      }
    })

    window.launcher.onUpdateAvailable((info: any) => {
      setUpdateVersion(info.version)
      setUpdateStatus('available')
    })
    window.launcher.onUpdateProgress((p: any) => {
      setUpdateStatus('downloading')
      setUpdatePercent(Math.round(p.percent))
    })
    window.launcher.onUpdateDownloaded(() => {
      setUpdateStatus('downloaded')
    })

    return window.launcher.onProgress(({ step, percent }) => {
      setStatus(step)
      setPercent(percent)
    })
  }, [])

  useEffect(() => {
    window.launcher.onGameStatus((running) => {
      setInstanceLaunched(running)
      if (!running) setRelaunchDialogOpen(false)
    })
  }, [])

  // javaArgs n'est pas versionné avec l'archive : on relit l'API à chaque lancement
  const refreshJavaArgs = async (instance: LauncherInstance): Promise<string> => {
    try {
      const res = await fetch(`${API_ORIGIN}/api/instances`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) throw new Error(`Réponse ${res.status}`)

      const data = await res.json() as { instances: ApiInstance[] }
      const latest = data.instances.find(i => i.id === instance.id)
      if (!latest) return instance.javaArgs

      const javaArgs = latest.javaArgs ?? ""
      setInstances(current => current.map(i => i.id === instance.id ? { ...i, javaArgs } : i))
      setSelectedInstance(current => current?.id === instance.id ? { ...current, javaArgs } : current)
      return javaArgs
    } catch (error) {
      console.error("Paramètres Java non actualisés, dernière valeur connue utilisée :", error)
      return instance.javaArgs
    }
  }

  const checkUsername = () => {
    if (!username || username.trim().length < 2 || username.includes(' ')) return alert('Entre un pseudo valide !')
    window.launcher.saveOfflineAuth(username.trim())
    setPage("home")
  }

  async function play() {
    if (!selectedInstance || !selectedInstance.id) {
      return alert("Sélectionne une instance !")
    }

    if (!selectedInstance.servers.length) {
      return alert("Aucun serveur n'est configuré pour cette instance !")
    }

    setLoading(true)

    const server = selectedInstance.servers[0]

    try {
      const result = await window.launcher.launch({
        username: username.trim(),
        version: selectedInstance.version,
        ram,
        ramModified,
        serveur: {
          ip: server.ip,
          port: server.port
        },
        profile,
        id: selectedInstance.id,
        modloader: selectedInstance.modloader,
        modloaderVersion: selectedInstance.modloaderVersion ?? "",
        javaArgs: await refreshJavaArgs(selectedInstance)
      })

      if (!result.success) {
        alert("Erreur : " + result.error)
      }
    } catch (error) {
      console.error("Erreur de lancement de Minecraft :", error)
      alert("Erreur : " + (error instanceof Error ? error.message : String(error)))
    } finally {
      setLoading(false)
    }
  }

  const handlePlayClick = () => {
    if (loading) return

    if (instanceLaunched) {
      setRelaunchDialogOpen(true)
      return
    }

    void play()
  }

  const changeValue = (val: string) => {
    console.log(val)
    setSelectedInstance(instances.find(i => i.id === val))
  }

  const microsoftLogin = async () => {
    setLoadingProfile(true)
    try {
      const profile = await window.launcher.loginMicrosoft()
      console.log(profile)
      setProfile(profile)
      setPage("home");
      setLoadingProfile(false)
    } catch (err) {
      setLoadingProfile(false)
      console.error(err)
    }
  }

  const logout = async () => {
    await window.launcher.logout()
    setProfile(null)
    setPage("login")
  }

  return (
    <main className='bg-background/70 w-screen h-screen flex flex-col overflow-hidden relative'>
      <img className='w-full h-full object-cover absolute blur-lg -z-10 scale-125' src={BGImage} alt="Background" />
      <div style={{ WebkitAppRegion: 'drag' } as React.CSSProperties} className='bg-primary z-50 w-screen h-8 flex items-center justify-end px-5 gap-2'>
        <button style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={() => window.launcher.minimize()}><img src={Minimize} alt="Logo" className="h-4 w-4 pointer-events-none" /></button>
        <button style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={() => window.launcher.toggleFullscreen()}><img src={Fullscreen} alt="Logo" className="h-4 w-4 pointer-events-none" /></button>
        <button style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties} onClick={() => window.launcher.close()}><img src={Close} alt="Logo" className="h-4 w-4 pointer-events-none" /></button>
      </div>
      {updateStatus !== 'idle' && (
        <div className='absolute inset-0 z-50 flex flex-col items-center justify-center gap-6'
          style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)' }}>

          <div className='flex flex-col items-center gap-4 text-white'>

            {updateStatus === 'available' && (
              <>
                <Loader2 className='animate-spin w-10 h-10' />
                <p className='text-xl font-bold'>Mise à jour {updateVersion} disponible</p>
                <p className='text-white/60'>Téléchargement en cours...</p>
              </>
            )}

            {updateStatus === 'downloading' && (
              <>
                <Loader2 className='animate-spin w-10 h-10' />
                <p className='text-xl font-bold'>Mise à jour en cours...</p>
                <div className='flex flex-col items-center gap-2 w-72'>
                  <Progress className='h-2 bg-white/20 w-full' value={updatePercent} />
                  <p className='text-white/60 text-sm'>{updatePercent}%</p>
                </div>
              </>
            )}

            {updateStatus === 'downloaded' && (
              <>
                <div className='w-10 h-10 rounded-full bg-green-500 flex items-center justify-center text-white text-xl'>✓</div>
                <p className='text-xl font-bold'>Mise à jour prête !</p>
                <p className='text-white/60'>Redémarrage en cours...</p>
              </>
            )}

          </div>
        </div>
      )}
      {page === "load" && <div className='flex items-center justify-center h-full'>
        <Loader2 className='animate-spin text-white' />
      </div>}
      {page === "login" && <div className='flex items-center justify-center h-full'>
        <Tabs defaultValue="offline" className="w-100 flex flex-col bg-primary text-white p-6 rounded-xl items-center h-[50%]">
          <TabsList className='bg-background p-1.25'>
            <TabsTrigger value="offline">Hors ligne</TabsTrigger>
            <TabsTrigger value="online">Connexion</TabsTrigger>
          </TabsList>
          <TabsContent className='flex flex-col justify-center gap-6 items-center w-full' value="offline">
            <input value={username} onChange={e => setUsername(e.target.value)} className='bg-background text-white placeholder:text-white/45 rounded-lg px-3.5 py-2.5 w-2/3' placeholder='Pseudo' />
            <button onClick={checkUsername} className='bg-[#BD3D3D] text-white hover:opacity-80 transition-all duration-150 cursor-pointer rounded-xl py-2.5 px-6'>Jouer</button>
          </TabsContent>
          <TabsContent className='flex flex-col justify-center gap-6 items-center w-full' value="online">
            <button disabled={loadingProfile} onClick={microsoftLogin} className='bg-[#BD3D3D] disabled:bg-[#b66969] text-white hover:opacity-80 transition-all duration-150 cursor-pointer rounded-xl py-2.5 px-6'>{loadingProfile ? <Loader2 className='animate-spin' /> : 'Connexion avec Microsoft'}</button>
          </TabsContent>
        </Tabs>
      </div>}
      {page === "home" && (
        <div className='flex w-full h-screen'>
          <div className='border-r min-w-1/4 border-white/20 p-6 flex flex-col gap-3.5'>
            <button onClick={() => logout()} className='flex cursor-pointer hover:opacity-60 transition-all duration-150 w-full justify-center gap-2 px-3.5 border-b border-white/20 pb-6'>
              <img className='h-14' src={`https://mc-heads.net/avatar/${profile ? profile.username : username}`} />
              <div>
                <p className='text-white text-xl'>{profile ? profile.username : username}</p>
                <p className='text-white/60 text-nowrap'>{profile ? "Connecté" : "Hors ligne"}</p>
              </div>
            </button>
            <p className='text-white'>Instance</p>
            {instances && instances.length > 0 && < Select defaultValue={instances[0].id} onValueChange={(val) => changeValue(val)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Instances" />
              </SelectTrigger>
              <SelectContent>
                {instances.map((instance) => (
                  <SelectItem key={instance.id} value={instance.id}>
                    {instance.thumbnailUrl && (
                      <img
                        className='h-6 w-6 mr-2 rounded object-cover'
                        src={instance.thumbnailUrl}
                        alt={instance.label}
                      />
                    )}
                    <p>{instance.label}</p>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>}
            <p className='text-white'>Ram</p>
            <input className='text-white bg-primary rounded-lg px-2 py-1.25' value={ram} type="number" onChange={e => { setRam(+e.target.value); setRamModified(true) }} placeholder="RAM (MB)" />
          </div>

          <div className='px-12 w-full flex text-white flex-col justify-center gap-5'>
            <h1 className='text-7xl font-bold '>{selectedInstance?.label}</h1>
            {percent > 0 && (
              <div className='flex gap-2 items-center w-full'>
                <Progress className='h-2 bg-white/40 w-2/3' value={percent} max={100} />
                <p className='w-full'>{status}</p>
              </div>
            )}
            <button className='bg-[#BD3D3D] text-white hover:opacity-80 transition-all duration-150 cursor-pointer rounded-xl py-2.5 px-6 w-fit' onClick={handlePlayClick} disabled={loading}>{loading ? <Loader2 className='animate-spin' /> : instanceLaunched ? "RELANCER" : "JOUER"}</button>
          </div>
          <div className='absolute bottom-0'>
          </div>
        </div>
      )}

      <Dialog open={relaunchDialogOpen} onOpenChange={setRelaunchDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Relancer l’instance</DialogTitle>
            <DialogDescription>Une instance est déjà en cours, voulez-vous relancer ?</DialogDescription>
          </DialogHeader>
          <DialogFooter className='mt-6'>
            <button
              className='rounded-xl cursor-pointer border border-white/15 px-4 py-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white'
              onClick={() => setRelaunchDialogOpen(false)}
              type='button'
            >
              Annuler
            </button>
            <button
              className='rounded-xl cursor-pointer bg-[#BD3D3D] px-4 py-2 text-white transition-opacity hover:opacity-80'
              onClick={() => {
                setRelaunchDialogOpen(false)
                void play()
              }}
              type='button'
            >
              Relancer
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
