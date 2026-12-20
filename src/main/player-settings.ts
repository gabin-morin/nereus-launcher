import path from 'path'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'fs'
import { cp } from 'fs/promises'
import extractZip from 'extract-zip'

const SETTINGS_FILES = ['options.txt', 'optionsof.txt', 'optionsshaders.txt']
const PLAYER_DIRS = ['saves', 'screenshots']

function listFiles(root: string, dir: string): string[] {
    const fullDir = path.join(root, dir)
    if (!existsSync(fullDir)) return []
    return readdirSync(fullDir, { withFileTypes: true }).flatMap((entry) => {
        const relative = path.join(dir, entry.name)
        if (entry.isDirectory()) return listFiles(root, relative)
        return entry.isFile() ? [relative] : []
    })
}

function listSettings(gameDir: string): string[] {
    return [
        ...SETTINGS_FILES.filter((file) => existsSync(path.join(gameDir, file))),
        ...listFiles(gameDir, 'config'),
        // Réglages propres à chaque shader (Iris, OptiFine)
        ...listFiles(gameDir, 'shaderpacks').filter((file) => file.endsWith('.txt'))
    ]
}

function sameContent(a: string, b: string): boolean {
    return existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b))
}

// Reporte dans la nouvelle version les réglages modifiés par le joueur. Un fichier resté
// identique à celui de l'ancienne archive suit la nouvelle version de l'instance.
export async function keepPlayerSettings(
    currentDir: string,
    newDir: string,
    previousZip: string,
    tempDir: string
): Promise<void> {
    const changed = listSettings(currentDir)
        .filter((file) => !sameContent(path.join(currentDir, file), path.join(newDir, file)))
    if (!changed.length) return

    try {
        if (existsSync(previousZip)) {
            mkdirSync(tempDir, { recursive: true })
            try {
                await extractZip(previousZip, { dir: tempDir })
            } catch (error) {
                // Sans référence fiable, on garde les réglages du joueur
                console.warn('[Instance] Ancienne archive illisible:', error)
            }
        }

        for (const file of changed) {
            const current = path.join(currentDir, file)
            if (sameContent(current, path.join(tempDir, file))) continue

            const dest = path.join(newDir, file)
            mkdirSync(path.dirname(dest), { recursive: true })
            copyFileSync(current, dest)
        }
    } finally {
        rmSync(tempDir, { recursive: true, force: true })
    }
}

// Copie les mondes et les captures du joueur dans la nouvelle version. Chaque monde est
// repris en entier, sans mélange de fichiers avec un monde du même nom livré dans l'archive.
// On copie plutôt que de déplacer, pour pouvoir restaurer l'ancienne version en cas d'échec.
export async function keepPlayerData(currentDir: string, newDir: string): Promise<void> {
    for (const dir of PLAYER_DIRS) {
        const source = path.join(currentDir, dir)
        if (!existsSync(source)) continue

        for (const entry of readdirSync(source)) {
            const dest = path.join(newDir, dir, entry)
            rmSync(dest, { recursive: true, force: true })
            await cp(path.join(source, entry), dest, { recursive: true, preserveTimestamps: true })
        }
    }
}
