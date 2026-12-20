// Découpe une ligne d'arguments en respectant les guillemets simples et doubles.
// Les antislashs sont conservés tels quels (chemins Windows).
export function splitJavaArgs(input: string): string[] {
  const args: string[] = []
  let current = ''
  let inArg = false
  let quote: string | null = null

  for (const char of input) {
    if (quote) {
      if (char === quote) quote = null
      else current += char
    } else if (char === '"' || char === "'") {
      quote = char
      inArg = true
    } else if (/\s/.test(char)) {
      if (inArg) args.push(current)
      current = ''
      inArg = false
    } else {
      current += char
      inArg = true
    }
  }

  if (inArg) args.push(current)
  return args
}

const UNITS: Record<string, number> = { '': 1, k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 }

function heapSize(arg: string): number | null {
  const match = /^-Xm[sx](\d+)([kmgt]?)$/i.exec(arg)
  return match ? Number(match[1]) * UNITS[match[2].toLowerCase()] : null
}

function exceeds(xms: string, xmx: string): boolean {
  const min = heapSize(xms)
  const max = heapSize(xmx)
  return min !== null && max !== null && min > max
}

// Combine la mémoire du launcher et les paramètres Java de l'instance.
// Le -Xmx de l'instance l'emporte, sauf si le joueur a modifié le champ Ram.
export function resolveJavaArgs(
  javaArgs: string,
  ram: number,
  ramModified: boolean
): { memoryArgs: string[]; instanceArgs: string[] } {
  let instanceArgs = splitJavaArgs(javaArgs)
  if (ramModified && ram > 0) {
    instanceArgs = instanceArgs.filter((arg) => !arg.startsWith('-Xmx'))
  }

  // Java retient la dernière occurrence
  const instanceXmx = instanceArgs.filter((arg) => arg.startsWith('-Xmx')).pop()
  const instanceXms = instanceArgs.filter((arg) => arg.startsWith('-Xms')).pop()
  const xmx = instanceXmx ?? `-Xmx${ram}G`
  const cappedXms = xmx.replace('-Xmx', '-Xms')
  const memoryArgs: string[] = []

  if (!instanceXmx) {
    memoryArgs.push(xmx)
    // La limite vient du launcher : le -Xms de l'instance ne doit pas la dépasser
    instanceArgs = instanceArgs.map((arg) => arg.startsWith('-Xms') && exceeds(arg, xmx) ? cappedXms : arg)
  }
  if (!instanceXms) {
    memoryArgs.push(instanceXmx && exceeds('-Xms512M', xmx) ? cappedXms : '-Xms512M')
  }

  return { memoryArgs, instanceArgs }
}
